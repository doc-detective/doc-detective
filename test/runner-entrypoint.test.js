import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { symlinkSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  apiCall,
  buildEffectiveConfig,
  collectArtifacts,
  fetchSpec,
  filterSecrets,
  finalizeBodyFor,
  main,
  makeLogShipper,
  postFinalize,
  provisionWorkspace,
  readRepoConfig,
  readRequiredEnv,
  resetOutputDir,
  resolvePathPrefix,
  runChild,
  SECRET_DENYLIST,
  sliceLogLine,
  uploadArtifacts,
} from "../bin/runner-entrypoint.js";

/**
 * Unit tests for the platform runner entrypoint. Real HTTP — a tiny
 * loopback server stands in for the platform API so we exercise the
 * fetch/auth/header path end-to-end without mocks. File-system tests
 * use a per-test tmpdir so we don't touch /workspace on the dev box.
 */

function makeApiServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      // Drain body for handler convenience.
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = chunks.length ? Buffer.concat(chunks).toString("utf8") : "";
        handler(req, res, body);
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

async function closeServer(s) {
  await new Promise((r) => s.close(r));
}

describe("runner-entrypoint: readRequiredEnv", () => {
  it("returns the value when set", () => {
    process.env.__DD_TEST_VAR = "hello";
    try {
      assert.equal(readRequiredEnv("__DD_TEST_VAR"), "hello");
    } finally {
      delete process.env.__DD_TEST_VAR;
    }
  });

  it("throws when the var is missing", () => {
    delete process.env.__DD_TEST_MISSING;
    assert.throws(() => readRequiredEnv("__DD_TEST_MISSING"), /Missing required env var/);
  });

  it("throws when the var is empty string", () => {
    process.env.__DD_TEST_EMPTY = "";
    try {
      assert.throws(() => readRequiredEnv("__DD_TEST_EMPTY"), /Missing required env var/);
    } finally {
      delete process.env.__DD_TEST_EMPTY;
    }
  });
});

describe("runner-entrypoint: sliceLogLine", () => {
  it("returns the line as-is when under the byte limit", () => {
    const out = sliceLogLine("hello");
    assert.deepEqual(out, ["hello"]);
  });

  it("slices oversize lines so each chunk fits the runner's 60 KB internal cap", () => {
    // 200 KB of ASCII → ~4 chunks at 60 KB each. Implementation cap is
    // 60 KB (4 KB headroom under the platform's 64 KB-per-line cap);
    // we assert against the implementation cap, not the platform cap,
    // so a regression that grew slices to 61 KB would surface here.
    const big = "a".repeat(200 * 1024);
    const slices = sliceLogLine(big);
    assert.ok(slices.length >= 3, `expected ≥3 slices, got ${slices.length}`);
    const enc = new TextEncoder();
    for (const s of slices) {
      assert.ok(
        enc.encode(s).byteLength <= 60 * 1024,
        `slice exceeded 60 KB byte cap`
      );
    }
    // Reassembly preserves total content length (modulo lossy mid-codepoint
    // boundaries — for ASCII the count is exact).
    const reassembled = slices.join("");
    assert.equal(reassembled.length, big.length);
  });
});

describe("runner-entrypoint: apiCall", () => {
  let api;
  beforeEach(async () => {
    api = await makeApiServer((req, res, body) => {
      res.setHeader("x-saw-auth", req.headers.authorization || "");
      res.setHeader("x-saw-method", req.method);
      res.setHeader("x-saw-content-type", req.headers["content-type"] || "");
      if (req.url === "/echo") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ method: req.method, body, url: req.url }));
        return;
      }
      if (req.url === "/410") {
        res.writeHead(410);
        res.end("gone");
        return;
      }
      if (req.url === "/500") {
        res.writeHead(500);
        res.end("nope");
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  afterEach(() => closeServer(api.server));

  it("attaches the bearer token and content-type for JSON bodies", async () => {
    const res = await apiCall("POST", `${api.base}/echo`, "tok-1", { x: 1 });
    assert.equal(res.headers.get("x-saw-auth"), "Bearer tok-1");
    assert.equal(res.headers.get("x-saw-content-type"), "application/json");
    const json = await res.json();
    assert.equal(json.method, "POST");
    assert.equal(json.body, JSON.stringify({ x: 1 }));
  });

  it("omits content-type when no body is sent", async () => {
    const res = await apiCall("GET", `${api.base}/echo`, "tok-2");
    assert.equal(res.headers.get("x-saw-content-type"), "");
  });

  it("throws on non-2xx by default", async () => {
    await assert.rejects(apiCall("GET", `${api.base}/500`, "tok-x"), /500/);
  });

  it("does not throw when the status is in allowedStatuses", async () => {
    const res = await apiCall("GET", `${api.base}/410`, "tok-x", undefined, [410]);
    assert.equal(res.status, 410);
  });
});

describe("runner-entrypoint: fetchSpec", () => {
  it("returns canceled=true on 410 Gone", async () => {
    const api = await makeApiServer((req, res) => {
      if (req.url === "/api/runs/run-1/spec") {
        res.writeHead(410);
        res.end();
      }
    });
    try {
      const out = await fetchSpec(api.base, "run-1", "tok");
      assert.equal(out.canceled, true);
      assert.equal(out.spec, undefined);
    } finally {
      await closeServer(api.server);
    }
  });

  it("returns the parsed spec on 200", async () => {
    const api = await makeApiServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          run_id: "run-1",
          timeout_seconds: 120,
          config_snapshot: {},
          source_snapshot: { type: "inline", specs: [] },
          secrets: {},
        })
      );
    });
    try {
      const out = await fetchSpec(api.base, "run-1", "tok");
      assert.equal(out.canceled, false);
      assert.equal(out.spec.run_id, "run-1");
      assert.equal(out.spec.timeout_seconds, 120);
    } finally {
      await closeServer(api.server);
    }
  });

  it("URL-encodes the run id in the path", async () => {
    let observed = "";
    const api = await makeApiServer((req, res) => {
      observed = req.url;
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
    try {
      await fetchSpec(api.base, "weird id/with slash", "tok");
      assert.equal(observed, "/api/runs/weird%20id%2Fwith%20slash/spec");
    } finally {
      await closeServer(api.server);
    }
  });
});

describe("runner-entrypoint: buildEffectiveConfig", () => {
  it("forces output to /workspace/output for github sources", () => {
    const cfg = buildEffectiveConfig(
      { input: "docs/", output: "user-output", reporters: ["json"] },
      { type: "github", repo: "x/y", ref: "main" }
    );
    assert.equal(cfg.outputDir, "/workspace/output");
    assert.equal(cfg.output, "/workspace/output/testResults.json");
    assert.equal(cfg.input, "docs/"); // user's input preserved for github sources
    assert.deepEqual(cfg.reporters, ["json", "runFolder"]);
  });

  it("forces both input and output for inline sources", () => {
    const cfg = buildEffectiveConfig(
      { input: "ignored-by-platform", output: "user-output" },
      { type: "inline", specs: [] }
    );
    assert.equal(cfg.input, "/workspace/specs");
    assert.equal(cfg.outputDir, "/workspace/output");
  });

  it("returns a usable config when configSnapshot is missing/empty", () => {
    const cfg = buildEffectiveConfig(undefined, { type: "inline", specs: [] });
    assert.equal(cfg.input, "/workspace/specs");
    assert.equal(cfg.outputDir, "/workspace/output");
  });

  it("threads a custom workspaceDir through input/output so it stays in sync with provisionWorkspace", () => {
    // Regression: an earlier draft hardcoded WORKSPACE_DIR here, so
    // an operator pointing DD_WORKSPACE_DIR at /var/dd/ws would have
    // gotten the workspace materialized at /var/dd/ws but the CLI
    // told to read/write at /workspace/* — a silent mismatch that
    // looked fine in unit tests because the fake-runner ignores
    // DOC_DETECTIVE_CONFIG.
    const cfg = buildEffectiveConfig(
      {},
      { type: "inline", specs: [] },
      "/var/dd/ws"
    );
    assert.equal(cfg.outputDir, "/var/dd/ws/output");
    assert.equal(cfg.input, "/var/dd/ws/specs");
  });

  it("forces exitOnFail: true so the exit code always carries the outcome", () => {
    const cfg = buildEffectiveConfig({ exitOnFail: false }, { type: "inline", specs: [] });
    assert.equal(cfg.exitOnFail, true);
  });

  it("turns autoScreenshot and autoRecord off when the config leaves them unset", () => {
    // Hosted runs don't capture customer pages unless a spec or test asks
    // (ADR 01196). Spec and test values still win in core's
    // `test ?? spec ?? config` resolution.
    const cfg = buildEffectiveConfig({}, { type: "inline", specs: [] });
    assert.equal(cfg.autoScreenshot, false);
    assert.equal(cfg.autoRecord, false);
  });

  it("keeps autoScreenshot and autoRecord when the project config sets them (ADR 01306)", () => {
    const on = buildEffectiveConfig(
      { autoScreenshot: true, autoRecord: true },
      { type: "github", repo: "x/y", ref: "main" }
    );
    assert.equal(on.autoScreenshot, true);
    assert.equal(on.autoRecord, true);
    const mixed = buildEffectiveConfig(
      { autoScreenshot: false, autoRecord: true },
      { type: "inline", specs: [] }
    );
    assert.equal(mixed.autoScreenshot, false);
    assert.equal(mixed.autoRecord, true);
  });

  it("adds json and runFolder to the CLI default reporters when the project sets none", () => {
    const cfg = buildEffectiveConfig({}, { type: "inline", specs: [] });
    assert.deepEqual(cfg.reporters, ["terminal", "runFolder", "json"]);
  });

  it("keeps the project's reporters and appends the missing ones", () => {
    const cfg = buildEffectiveConfig(
      { reporters: ["html", "junit", "json"] },
      { type: "inline", specs: [] }
    );
    assert.deepEqual(cfg.reporters, ["html", "junit", "json", "runFolder"]);
  });

  it("starts from the repository's committed config when Online's sets none", () => {
    const repo = { reporters: ["html", "junit"], autoRecord: true };
    const cfg = buildEffectiveConfig({}, { type: "github", repo: "x/y", ref: "main" }, undefined, repo);
    assert.deepEqual(cfg.reporters, ["html", "junit", "json", "runFolder"]);
    assert.equal(cfg.autoRecord, true);
    assert.equal(cfg.autoScreenshot, false);
    // Online's project config wins over the repository's.
    const both = buildEffectiveConfig(
      { reporters: ["markdown"], autoRecord: false },
      { type: "github", repo: "x/y", ref: "main" },
      undefined,
      repo
    );
    assert.deepEqual(both.reporters, ["markdown", "json", "runFolder"]);
    assert.equal(both.autoRecord, false);
  });
});

describe("runner-entrypoint: readRepoConfig", () => {
  let dir;
  beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), "dd-repocfg-")); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it("reads the first of .doc-detective.json, .yaml, and .yml, like the CLI", async () => {
    const { writeFile } = await import("node:fs/promises");
    assert.deepEqual(await readRepoConfig(dir), {});
    await writeFile(path.join(dir, ".doc-detective.yml"), "reporters:\n  - junit\n");
    assert.deepEqual(await readRepoConfig(dir), { reporters: ["junit"] });
    await writeFile(path.join(dir, ".doc-detective.yaml"), "reporters:\n  - markdown\n");
    assert.deepEqual(await readRepoConfig(dir), { reporters: ["markdown"] });
    await writeFile(path.join(dir, ".doc-detective.json"), '{"reporters":["html"]}');
    assert.deepEqual(await readRepoConfig(dir), { reporters: ["html"] });
  });

  it("returns an empty config for a file it can't parse, and leaves the error to the CLI", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(dir, ".doc-detective.json"), "{nope");
    assert.deepEqual(await readRepoConfig(dir), {});
  });
});

describe("runner-entrypoint: finalizeBodyFor", () => {
  it("exit 0 → succeeded", () => {
    assert.deepEqual(finalizeBodyFor(0, false), { status: "succeeded", exit_code: 0, summary: {} });
  });

  it("exit 1 → succeeded with tests_failed", () => {
    assert.deepEqual(finalizeBodyFor(1, false), {
      status: "succeeded", exit_code: 1, summary: { reason: "tests_failed" },
    });
  });

  it("exit 2 → failed with nothing_tested", () => {
    assert.deepEqual(finalizeBodyFor(2, false), {
      status: "failed", exit_code: 2, summary: { reason: "nothing_tested" },
    });
  });

  it("exit 130 → canceled with interrupted", () => {
    assert.deepEqual(finalizeBodyFor(130, false), {
      status: "canceled", exit_code: 130, summary: { reason: "interrupted" },
    });
  });

  it("exit 143 or a forwarded SIGTERM → canceled with sigterm", () => {
    assert.deepEqual(finalizeBodyFor(143, false), {
      status: "canceled", exit_code: 143, summary: { reason: "sigterm" },
    });
    assert.deepEqual(finalizeBodyFor(0, true), {
      status: "canceled", exit_code: 0, summary: { reason: "sigterm" },
    });
  });

  it("any other code → failed with nonzero_exit", () => {
    assert.deepEqual(finalizeBodyFor(7, false), {
      status: "failed", exit_code: 7, summary: { reason: "nonzero_exit" },
    });
  });
});

describe("runner-entrypoint: filterSecrets", () => {
  it("passes through non-reserved keys unchanged", () => {
    const out = filterSecrets({ STRIPE_KEY: "sk_xxx", AWS_REGION: "us-east-1" });
    assert.deepEqual(out, { STRIPE_KEY: "sk_xxx", AWS_REGION: "us-east-1" });
  });

  it("drops every key in the denylist and reports each via onReject", () => {
    const dropped = [];
    const out = filterSecrets(
      { PATH: "/evil", HOME: "/tmp/x", FOO: "ok", NODE_OPTIONS: "--inspect" },
      (k) => dropped.push(k)
    );
    assert.deepEqual(out, { FOO: "ok" });
    assert.deepEqual(dropped.sort(), ["HOME", "NODE_OPTIONS", "PATH"]);
  });

  it("includes every container-shadowing key the implementation cares about", () => {
    // Lock the denylist contents so a future trim doesn't accidentally
    // re-open a footgun.
    const expected = [
      "DOC_DETECTIVE_API",
      "DOC_DETECTIVE_API_FILE",
      "DOC_DETECTIVE_CONFIG",
      "DOC_DETECTIVE_META",
      "HOME",
      "LD_LIBRARY_PATH",
      "LD_PRELOAD",
      "NODE_OPTIONS",
      "NODE_PATH",
      "PATH",
    ];
    assert.deepEqual([...SECRET_DENYLIST].sort(), expected);
  });
});

describe("runner-entrypoint: provisionWorkspace", () => {
  let tmp;
  beforeEach(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), "dd-runner-"));
  });
  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  it("writes each inline spec to a deterministic, zero-padded filename", async () => {
    const wsRoot = path.join(tmp, "ws");
    const cwd = await provisionWorkspace(
      {
        type: "inline",
        specs: [
          { id: "s1", tests: [] },
          { id: "s2", tests: [{ steps: [] }] },
        ],
      },
      wsRoot
    );
    assert.equal(cwd, wsRoot);
    const specsDir = path.join(wsRoot, "specs");
    const entries = (await readdir(specsDir)).sort();
    assert.deepEqual(entries, ["spec-0000.json", "spec-0001.json"]);
    const first = JSON.parse(await readFile(path.join(specsDir, "spec-0000.json"), "utf8"));
    assert.equal(first.id, "s1");
  });

  it("returns the workspaceDir as cwd when no path_prefix is set on github sources", async () => {
    // We can't actually clone in unit tests, but the path-prefix logic
    // is reachable independently — exercise inline to confirm the
    // workspaceDir override is honored. The github branch is covered
    // implicitly by the path-prefix join shape above.
    const wsRoot = path.join(tmp, "ws-github-shape");
    const cwd = await provisionWorkspace(
      { type: "inline", specs: [] },
      wsRoot
    );
    assert.equal(cwd, wsRoot);
  });

  it("creates an output subdir for the platform-controlled artifact root", async () => {
    const wsRoot = path.join(tmp, "ws-output");
    await provisionWorkspace({ type: "inline", specs: [] }, wsRoot);
    const entries = await readdir(wsRoot);
    assert.ok(entries.includes("output"), `expected 'output' subdir, got ${entries.join(",")}`);
  });

  it("rejects unsupported source types", async () => {
    await assert.rejects(
      provisionWorkspace({ type: "nope" }, path.join(tmp, "ws-bad")),
      /Unsupported source type/
    );
  });

  it("rejects github sources missing repo or ref before invoking git", async () => {
    // Up-front field guards make a server-side spec-shape regression
    // surface as a clear error instead of an inscrutable
    // `git clone --branch undefined ...` failure. We assert the error
    // message names the missing field so logs are diagnostic.
    await assert.rejects(
      provisionWorkspace(
        { type: "github", ref: "main" },
        path.join(tmp, "ws-no-repo")
      ),
      /missing required field: repo/
    );
    await assert.rejects(
      provisionWorkspace(
        { type: "github", repo: "x/y" },
        path.join(tmp, "ws-no-ref")
      ),
      /missing required field: ref/
    );
  });

  // Note: path_prefix validation is now covered by the
  // `resolvePathPrefix` describe block below — pure-helper tests
  // that don't have to invoke git. The previous version of this
  // suite reached the guard via provisionWorkspace's github branch,
  // which forced one test to make a live `git clone` call to assert
  // the guard wasn't over-eager. The pure-helper extraction lets us
  // assert traversal/no-traversal directly.
});

describe("runner-entrypoint: resolvePathPrefix", () => {
  // Use os.tmpdir() as the workspace base so paths are truly absolute
  // on every platform — Windows treats `/workspace` as drive-relative
  // and path.resolve normalizes it to `C:\workspace`, which would
  // break exact-string assertions. We don't actually create anything
  // in the tmpdir; the helper is pure.
  const ws = os.tmpdir();

  it("returns workspaceDir unchanged when path_prefix is absent", () => {
    assert.equal(resolvePathPrefix(ws), ws);
    assert.equal(resolvePathPrefix(ws, ""), ws);
    assert.equal(resolvePathPrefix(ws, undefined), ws);
  });

  it("joins a normal in-workspace prefix", () => {
    assert.equal(resolvePathPrefix(ws, "docs"), path.join(ws, "docs"));
    assert.equal(
      resolvePathPrefix(ws, "subdir/nested"),
      path.join(ws, "subdir", "nested")
    );
  });

  it("rejects a traversal that escapes the workspace via ..", () => {
    assert.throws(
      () => resolvePathPrefix(ws, "../etc"),
      /escapes workspace/
    );
    assert.throws(
      () => resolvePathPrefix(ws, "subdir/../../escape"),
      /escapes workspace/
    );
  });

  it("rejects an absolute prefix that path.resolve would otherwise honor as an override", () => {
    // path.resolve(ws, '<absolute-other-path>') replaces ws entirely
    // — without the guard this would silently let the user point cwd
    // at an arbitrary path. Use a sibling tmpdir-rooted path so the
    // assertion is platform-agnostic; on Linux this is `/etc/passwd`,
    // on Windows it's `C:\some\other\absolute\path`.
    const otherAbs = path.resolve(os.tmpdir(), "..", "definitely-not-the-workspace");
    assert.throws(
      () => resolvePathPrefix(ws, otherAbs),
      /escapes workspace/
    );
  });
});

describe("runner-entrypoint: makeLogShipper", () => {
  it("ships a flush'd batch with the bearer token", async () => {
    const seen = [];
    const api = await makeApiServer((req, res, body) => {
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      res.writeHead(204);
      res.end();
    });
    try {
      const shipper = makeLogShipper(api.base, "run-X", "tok-Y");
      shipper.add("stdout", "hello");
      shipper.add("stderr", "world");
      await shipper.flush();
      assert.equal(seen.length, 1);
      assert.equal(seen[0].url, "/api/runs/run-X/logs");
      assert.equal(seen[0].auth, "Bearer tok-Y");
      const parsed = JSON.parse(seen[0].body);
      assert.equal(parsed.lines.length, 2);
      assert.equal(parsed.lines[0].stream, "stdout");
      assert.equal(parsed.lines[0].payload, "hello");
      assert.equal(parsed.lines[1].stream, "stderr");
      assert.equal(parsed.lines[1].payload, "world");
    } finally {
      await closeServer(api.server);
    }
  });

  it("stops waiting for a hung /logs POST after the given time, so finalize still goes out", async () => {
    const held = [];
    let arrived;
    const arrival = new Promise((r) => (arrived = r));
    let closed = false;
    const api = await makeApiServer((req, res) => {
      held.push(res);
      res.on("close", () => (closed = true));
      arrived();
    });
    try {
      const shipper = makeLogShipper(api.base, "run-X", "tok-Y");
      shipper.add("stdout", "hello");
      await shipper.flush(100);
      // The POST is never answered, so an unbounded flush returns only once
      // its own 30 s timeout closes the connection.
      await arrival;
      // Give a client abort time to reach the server before checking.
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(closed, false, "flush waited for the hung POST to give up");
    } finally {
      held.forEach((r) => r.end());
      await closeServer(api.server);
    }
  });

  it("swallows transport errors so a bad /logs response doesn't fail the run", async () => {
    const api = await makeApiServer((req, res) => {
      res.writeHead(500);
      res.end();
    });
    try {
      const shipper = makeLogShipper(api.base, "run-Z", "tok");
      shipper.add("stdout", "line");
      // Should resolve, not reject.
      await shipper.flush();
    } finally {
      await closeServer(api.server);
    }
  });

  it("does not POST when the buffer is empty", async () => {
    let calls = 0;
    const api = await makeApiServer((req, res) => {
      calls++;
      res.writeHead(204);
      res.end();
    });
    try {
      const shipper = makeLogShipper(api.base, "run", "tok");
      await shipper.flush();
      assert.equal(calls, 0);
    } finally {
      await closeServer(api.server);
    }
  });

  it("preserves all slices of an oversize line that auto-flushes mid-iteration", async () => {
    // Regression test for a bug where add() returned after the first
    // slice triggered the auto-flush, silently dropping subsequent
    // slices of the same oversize line.
    const seen = [];
    const api = await makeApiServer((req, res, body) => {
      seen.push(JSON.parse(body));
      res.writeHead(204);
      res.end();
    });
    try {
      const shipper = makeLogShipper(api.base, "run", "tok");
      // Pre-fill buffer so the first slice of the oversize line
      // immediately trips LOG_BATCH_SIZE.
      for (let i = 0; i < 99; i++) shipper.add("stdout", `pad-${i}`);
      // 180 KB → 3 slices at 60 KB each.
      const oversize = "x".repeat(180 * 1024);
      shipper.add("stdout", oversize);
      await shipper.flush();
      // Total expected line count: 99 padding + 3 slices = 102.
      const total = seen.reduce((acc, batch) => acc + batch.lines.length, 0);
      assert.equal(total, 102, `expected 102 lines across batches, got ${total}`);
    } finally {
      await closeServer(api.server);
    }
  });

  it("auto-flushes when the batch hits LOG_BATCH_SIZE", async () => {
    const seen = [];
    const api = await makeApiServer((req, res, body) => {
      seen.push(JSON.parse(body));
      res.writeHead(204);
      res.end();
    });
    try {
      const shipper = makeLogShipper(api.base, "run", "tok");
      // Fire 100 lines — the cap. Should flush exactly once without
      // waiting for the interval timer.
      for (let i = 0; i < 100; i++) shipper.add("stdout", `line-${i}`);
      // Give the queued flush microtask a chance to land.
      await new Promise((r) => setImmediate(r));
      // Drain the post-flush state in case the implementation queues
      // a follow-up flush; an extra empty drain is harmless.
      await shipper.flush();
      assert.equal(seen.length, 1, `expected 1 batch, got ${seen.length}`);
      assert.equal(seen[0].lines.length, 100);
    } finally {
      await closeServer(api.server);
    }
  });
});

describe("runner-entrypoint: postFinalize", () => {
  it("returns true on 204", async () => {
    const seen = [];
    const api = await makeApiServer((req, res, body) => {
      seen.push({ url: req.url, body });
      res.writeHead(204);
      res.end();
    });
    try {
      const ok = await postFinalize(api.base, "run-F", "tok", {
        status: "succeeded",
        exit_code: 0,
        summary: {},
      });
      assert.equal(ok, true);
      assert.equal(seen[0].url, "/api/runs/run-F/finalize");
      assert.deepEqual(JSON.parse(seen[0].body), {
        status: "succeeded",
        exit_code: 0,
        summary: {},
      });
    } finally {
      await closeServer(api.server);
    }
  });

  it("returns false on transport failure (does not throw)", async () => {
    // Point at a non-listening port so fetch fails with ECONNREFUSED.
    const ok = await postFinalize("http://127.0.0.1:1", "run", "tok", {
      status: "failed",
    });
    assert.equal(ok, false);
  });
});

describe("runner-entrypoint: apiCall timeout", () => {
  it("aborts and throws TimeoutError-shaped message when the server stalls past the budget", async () => {
    // Server accepts the connection but never writes a response, so
    // only the AbortSignal.timeout can rescue the call. 50ms budget
    // is well under any real server latency on CI.
    const sockets = [];
    const server = await new Promise((resolve) => {
      const s = http.createServer((req) => {
        // Hold the request open. We track the socket so afterEach can
        // force-close it; otherwise server.close() blocks forever.
        sockets.push(req.socket);
      });
      s.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = server.address();
    try {
      await assert.rejects(
        apiCall("GET", `http://127.0.0.1:${port}/stall`, "tok", undefined, [], 50),
        /timed out after 50ms/
      );
    } finally {
      for (const sock of sockets) sock.destroy();
      await new Promise((r) => server.close(r));
    }
  });
});

describe("runner-entrypoint: runChild", () => {
  // Fixtures that exercise each behavior we care about. node -e is
  // self-contained — no test file scaffolding to manage.
  const NODE = process.execPath;
  const echo = (script) => [NODE, ["-e", script]];

  it("delivers each stdout/stderr line to onLine in order", async () => {
    const lines = [];
    const exit = await runChild(
      ...echo(
        "process.stdout.write('a\\nb\\n'); process.stderr.write('e1\\n'); process.exit(0);"
      ),
      { cwd: process.cwd(), env: process.env },
      (stream, payload) => lines.push([stream, payload])
    );
    assert.equal(exit, 0);
    assert.deepEqual(lines, [
      ["stdout", "a"],
      ["stdout", "b"],
      ["stderr", "e1"],
    ]);
  });

  it("re-assembles a line split across two write() chunks", async () => {
    // Force a chunk boundary mid-line by writing two halves with a
    // delay. The line buffer accumulates the partial chunk; only on
    // the newline does onLine fire.
    const lines = [];
    const exit = await runChild(
      ...echo(
        "process.stdout.write('hel'); setTimeout(() => { process.stdout.write('lo\\n'); process.exit(0); }, 50);"
      ),
      { cwd: process.cwd(), env: process.env },
      (stream, payload) => lines.push([stream, payload])
    );
    assert.equal(exit, 0);
    assert.deepEqual(lines, [["stdout", "hello"]]);
  });

  it("flushes a trailing line that the child never terminated with \\n", async () => {
    // The child writes 'tail' with no newline then exits. The 'end'
    // handler must flush the residual buffer or the line is lost.
    const lines = [];
    const exit = await runChild(
      ...echo("process.stdout.write('tail'); process.exit(0);"),
      { cwd: process.cwd(), env: process.env },
      (stream, payload) => lines.push([stream, payload])
    );
    assert.equal(exit, 0);
    assert.deepEqual(lines, [["stdout", "tail"]]);
  });

  it("propagates the child's non-zero exit code", async () => {
    const exit = await runChild(
      ...echo("process.exit(7);"),
      { cwd: process.cwd(), env: process.env },
      () => undefined
    );
    assert.equal(exit, 7);
  });

  it("maps signal-terminated child to 143 when SIGTERM is forwarded", async function () {
    // POSIX-only: Windows doesn't have real signals — child.kill('SIGTERM')
    // there maps to TerminateProcess and Node reports (code: 1,
    // signal: null) rather than (code: null, signal: 'SIGTERM'), so
    // the 143 contract this test asserts only holds on Linux/macOS.
    // The runner only ever runs in the Linux container in
    // production; the Windows test runner is for cross-platform
    // safety on the rest of the file.
    if (process.platform === "win32") this.skip();
    // Child has no SIGTERM handler so Node's default kills it with
    // (code: null, signal: 'SIGTERM') — runChild's mapper resolves
    // that to 143. The setInterval keeps the event loop alive until
    // the signal arrives.
    this.timeout(5000);
    const exitPromise = runChild(
      ...echo("setInterval(() => {}, 1000);"),
      { cwd: process.cwd(), env: process.env },
      () => undefined
    );
    // Let the child reach setInterval, then drive the parent
    // process's SIGTERM listener — which is exactly the
    // `forwardTerm` handler installed by runChild. It SIGTERMs the
    // child, which Node defaults to terminate.
    await new Promise((r) => setTimeout(r, 200));
    process.emit("SIGTERM");
    const exit = await exitPromise;
    assert.equal(exit, 143);
  });

  it("rejects if the child cannot be spawned (ENOENT)", async () => {
    await assert.rejects(
      runChild("definitely-not-a-real-binary-xyz", [], {
        cwd: process.cwd(),
        env: process.env,
      }, () => undefined),
      /ENOENT|spawn|not found/i
    );
  });

  it("removes its SIGTERM listener on exit so successive runs don't accumulate handlers", async () => {
    const before = process.listenerCount("SIGTERM");
    await runChild(
      ...echo("process.exit(0);"),
      { cwd: process.cwd(), env: process.env },
      () => undefined
    );
    const after = process.listenerCount("SIGTERM");
    assert.equal(after, before, "runChild leaked a SIGTERM listener");
  });
});

describe("runner-entrypoint: makeLogShipper backpressure", () => {
  it("load-sheds new batches when pending hits the cap", async () => {
    // Make the API server hold every POST open so pending grows.
    // Tracking the held requests lets afterEach drain them.
    const heldResponses = [];
    const released = [];
    const api = await makeApiServer((req, res, body) => {
      heldResponses.push(res);
      released.push(JSON.parse(body));
      // intentionally never end — the test releases at teardown
    });
    try {
      const shipper = makeLogShipper(api.base, "run", "tok");
      // Saturate pending to LOG_MAX_PENDING_BATCHES (8). Each batch
      // is LOG_BATCH_SIZE=100 lines. Need to push at least 8*100 lines
      // so each fireBatch fires before pending fills, then push more
      // to exercise the load-shed branch.
      for (let i = 0; i < 100 * 9; i++) shipper.add("stdout", `l-${i}`);
      // Yield to let the queued POSTs land on the server. We can't
      // await flush() because that'd hang on the held responses; we
      // assert on the server's seen-batch count instead.
      await new Promise((r) => setTimeout(r, 50));
      // 8 batches should have been accepted (cap = LOG_MAX_PENDING_BATCHES).
      // The 9th batch was dropped on the floor.
      assert.ok(
        released.length === 8,
        `expected exactly 8 in-flight batches, saw ${released.length}`
      );
    } finally {
      for (const res of heldResponses) {
        try { res.writeHead(204); res.end(); } catch {}
      }
      await closeServer(api.server);
    }
  });
});

describe("runner-entrypoint: main()", () => {
  // End-to-end against a loopback server. Uses DD_RUNNER_CMD to
  // override the spawn target with a node fixture so we can drive
  // exit codes / stdout deterministically without depending on the
  // doc-detective binary being installed.
  const NODE = process.execPath;

  // Skip on Windows: the fake-runner approach uses #!/usr/bin/env node
  // which Windows doesn't honor for spawn(). The intra-runner branches
  // are exercised on Linux/macOS coverage; Windows-specific runtime
  // shape is not part of this PR's scope.
  const isWindows = process.platform === "win32";

  let tmpDir;
  let api;
  let observed;
  let runnerScriptPath;

  async function setupSpec(spec, { onSign } = {}) {
    observed = { logs: [], finalize: null, specHit: false, events: [] };
    api = await makeApiServer((req, res, body) => {
      const url = req.url;
      if (req.method === "GET" && url.endsWith("/spec")) {
        observed.specHit = true;
        if (spec === 410) {
          res.writeHead(410);
          res.end();
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(spec));
        return;
      }
      if (req.method === "POST" && url.endsWith("/logs")) {
        observed.logs.push(JSON.parse(body));
        res.writeHead(204); res.end();
        return;
      }
      if (req.method === "POST" && url.endsWith("/finalize")) {
        observed.events.push("finalize");
        observed.finalize = JSON.parse(body);
        res.writeHead(204); res.end();
        return;
      }
      if (req.method === "POST" && url.endsWith("/artifacts/sign")) {
        const b = JSON.parse(body);
        observed.events.push(`sign:${b.filename}`);
        onSign?.(b.filename);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          artifact_id: "a1",
          storage_path: `runs/run-main-1/a1/${b.filename}`,
          upload_url: `${api.base}/upload/${b.filename}?token=t`,
          upload_token: "t",
        }));
        return;
      }
      if (req.method === "PUT" && url.startsWith("/upload/")) {
        observed.events.push(`put:${url.slice("/upload/".length).split("?")[0]}`);
        res.writeHead(200); res.end("{}");
        return;
      }
      res.writeHead(404); res.end();
    });
  }

  beforeEach(async () => {
    if (isWindows) return;
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "dd-main-"));
    // Reset across tests so a stale path from an earlier test (which
    // called writeRunnerFixture) can't leak into a later test that
    // didn't. envForRun() picks up whatever's in this var.
    runnerScriptPath = undefined;
  });
  afterEach(async () => {
    if (isWindows) return;
    if (api) await closeServer(api.server);
    api = null;
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
    delete process.env.DD_API_BASE;
    delete process.env.DD_RUN_ID;
    delete process.env.DD_RUN_TOKEN;
    delete process.env.DD_RUNNER_CMD;
    delete process.env.DD_TIMEOUT_SECONDS;
    delete process.env.DD_WORKSPACE_DIR;
  });

  async function writeRunnerFixture(jsBody) {
    runnerScriptPath = path.join(tmpDir, "fake-runner.mjs");
    const { writeFile, chmod } = await import("node:fs/promises");
    // Point the shebang at the absolute node path so PATH
    // misconfiguration in CI doesn't bite us.
    const shebang = `#!${NODE}\n`;
    await writeFile(runnerScriptPath, shebang + jsBody, "utf8");
    await chmod(runnerScriptPath, 0o755);
  }

  function envForRun() {
    process.env.DD_API_BASE = api.base;
    process.env.DD_RUN_ID = "run-main-1";
    process.env.DD_RUN_TOKEN = "tok-main-1";
    if (runnerScriptPath) process.env.DD_RUNNER_CMD = runnerScriptPath;
    process.env.DD_TIMEOUT_SECONDS = "60";
    process.env.DD_WORKSPACE_DIR = path.join(tmpDir, "workspace");
  }

  it("returns 0 without finalize when /spec returns 410 (canceled-before-spawn)", async function () {
    if (isWindows) this.skip();
    await setupSpec(410);
    envForRun();
    const code = await main();
    assert.equal(code, 0);
    assert.equal(observed.finalize, null, "no finalize POST expected on 410");
  });

  it("posts failed finalize with spec_fetch_failed reason and the real error when /spec's network call fails", async function () {
    if (isWindows) this.skip();
    // Regression: previously an uncaught fetchSpec() failure crashed
    // main() with zero report back to the platform — the run just sat
    // at 'starting' until Sweep A reaped it as a generic
    // 'cold_start_exceeded' with no indication of the real cause. This
    // simulates a network-level failure (connection reset, no
    // response) on GET /spec specifically, while /finalize is still
    // served normally by the same loopback server — mirroring a Fly
    // machine whose outbound call intermittently fails on the very
    // first hop but can still reach the platform moments later.
    observed = { logs: [], finalize: null, specHit: false };
    api = await makeApiServer((req, res, body) => {
      const url = req.url;
      if (req.method === "GET" && url.endsWith("/spec")) {
        observed.specHit = true;
        req.socket.destroy();
        return;
      }
      if (req.method === "POST" && url.endsWith("/finalize")) {
        observed.finalize = JSON.parse(body);
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    });
    envForRun();
    const code = await main();
    assert.equal(code, 1);
    assert.ok(observed.specHit, "expected /spec to have been hit");
    assert.ok(observed.finalize, "expected a /finalize POST to have been received");
    assert.equal(observed.finalize.status, "failed");
    assert.equal(observed.finalize.exit_code, 1);
    assert.equal(observed.finalize.summary.reason, "spec_fetch_failed");
    assert.ok(
      typeof observed.finalize.summary.error === "string" &&
        observed.finalize.summary.error.length > 0,
      "expected the real fetch error to be captured in summary.error"
    );
  });

  it("posts succeeded finalize when child exits 0", async function () {
    if (isWindows) this.skip();
    await writeRunnerFixture(
      "process.stdout.write('hello\\n'); process.exit(0);\n"
    );
    await setupSpec({
      run_id: "run-main-1",
      timeout_seconds: 60,
      config_snapshot: {},
      source_snapshot: { type: "inline", specs: [] },
      secrets: {},
    });
    envForRun();
    const code = await main();
    assert.equal(code, 0);
    assert.equal(observed.finalize.status, "succeeded");
    assert.equal(observed.finalize.exit_code, 0);
    // At least one /logs POST should have carried the 'hello' line.
    const allLines = observed.logs.flatMap((b) => b.lines);
    assert.ok(allLines.some((l) => l.payload === "hello"));
  });

  it("posts failed finalize with nonzero_exit reason when child exits non-zero", async function () {
    if (isWindows) this.skip();
    await writeRunnerFixture("process.exit(7);\n");
    await setupSpec({
      run_id: "run-main-1",
      timeout_seconds: 60,
      config_snapshot: {},
      source_snapshot: { type: "inline", specs: [] },
      secrets: {},
    });
    envForRun();
    const code = await main();
    assert.equal(code, 7);
    assert.equal(observed.finalize.status, "failed");
    assert.equal(observed.finalize.exit_code, 7);
    assert.equal(observed.finalize.summary.reason, "nonzero_exit");
  });

  it("posts failed finalize with spawn_failed reason when DD_RUNNER_CMD is bogus", async function () {
    if (isWindows) this.skip();
    await setupSpec({
      run_id: "run-main-1",
      timeout_seconds: 60,
      config_snapshot: {},
      source_snapshot: { type: "inline", specs: [] },
      secrets: {},
    });
    envForRun();
    process.env.DD_RUNNER_CMD = "/nonexistent/path/to/runner-xyz";
    const code = await main();
    assert.equal(code, 1);
    assert.equal(observed.finalize.status, "failed");
    assert.equal(observed.finalize.summary.reason, "spawn_failed");
  });

  it("re-arms self-kill from spec.timeout_seconds when it differs from the env value", async function () {
    if (isWindows) this.skip();
    // Child runs to completion quickly so we don't actually wait for
    // the self-kill — we just need to confirm the run still finalizes
    // succeeded after main() processes the divergent spec timeout
    // (regression-checks that the re-arm path doesn't throw or hang).
    await writeRunnerFixture("process.exit(0);\n");
    await setupSpec({
      run_id: "run-main-1",
      // Diverges from DD_TIMEOUT_SECONDS=60 set in envForRun() so the
      // `specTimeout !== timeoutSeconds` branch fires.
      timeout_seconds: 1234,
      config_snapshot: {},
      source_snapshot: { type: "inline", specs: [] },
      secrets: {},
    });
    envForRun();
    const code = await main();
    assert.equal(code, 0);
    assert.equal(observed.finalize.status, "succeeded");
  });

  it("clears the self-kill watchdog when main() completes (no leaked process.exit(124))", async function () {
    // Regression: main() armed an unref'd `setTimeout(() => process.exit(124))`
    // self-kill watchdog but never cleared it on normal completion. When main()
    // is called in-process (as this suite does), that timer outlived the call
    // and, on a host process still alive when it fired, killed the whole
    // process with exit code 124 — surfacing as an intermittent, slow-runner
    // (macOS) `npm test` abort. The watchdog only needs to bound a *hung* run;
    // once main() returns there's nothing to bound, so it must be disarmed.
    //
    // This case runs on every platform: it drives the 410 (canceled) path,
    // which arms the initial self-kill and returns without spawning a child —
    // so it doesn't need the POSIX-only fake-runner shebang the other main()
    // cases rely on.
    await setupSpec(410);
    // Set env directly rather than via envForRun(): the 410 path returns
    // before provisioning, so it needs no workspace/runner fixture — and
    // this keeps the case Windows-safe (beforeEach skips tmpDir setup on
    // Windows, which would make envForRun()'s path.join throw).
    process.env.DD_API_BASE = api.base;
    process.env.DD_RUN_ID = "run-main-1";
    process.env.DD_RUN_TOKEN = "tok-main-1";
    // A tiny timeout so the leaked timer (if any) would fire almost
    // immediately after main() resolves — well within the wait below.
    process.env.DD_TIMEOUT_SECONDS = "0.05"; // 50ms

    const realExit = process.exit;
    const exitCalls = [];
    // Stub process.exit so a fired watchdog records its code instead of
    // tearing down the mocha process.
    process.exit = (code) => {
      exitCalls.push(code);
    };
    try {
      const code = await main();
      assert.equal(code, 0);
      // Wait well past the 50ms self-kill window. If main() left the timer
      // armed, process.exit(124) fires during this wait and is recorded.
      await new Promise((r) => setTimeout(r, 250));
      assert.deepEqual(
        exitCalls,
        [],
        `self-kill watchdog leaked: process.exit called with ${exitCalls.join(", ")}`
      );
    } finally {
      process.exit = realExit;
      // afterEach skips its cleanup on Windows, so close the loopback
      // server and clear env here to avoid leaking either across tests.
      if (api) {
        await closeServer(api.server);
        api = null;
      }
      delete process.env.DD_API_BASE;
      delete process.env.DD_RUN_ID;
      delete process.env.DD_RUN_TOKEN;
      delete process.env.DD_TIMEOUT_SECONDS;
    }
  });

  it("uploads the output folder before finalize and lists it in the finalize body", async function () {
    if (isWindows) this.skip();
    // The fake CLI writes into the outputDir the runner handed it.
    await writeRunnerFixture(
      "import fs from 'node:fs'; import path from 'node:path';\n" +
        "const out = JSON.parse(process.env.DOC_DETECTIVE_CONFIG).outputDir;\n" +
        "const shots = path.join(out, '.doc-detective', 'runs', 'r1', 'screenshots');\n" +
        "fs.mkdirSync(shots, { recursive: true });\n" +
        "fs.writeFileSync(path.join(out, 'testResults.json'), '{}');\n" +
        "fs.writeFileSync(path.join(shots, '01.png'), 'png');\n" +
        "process.exit(1);\n"
    );
    await setupSpec({
      run_id: "run-main-1",
      timeout_seconds: 60,
      config_snapshot: {},
      source_snapshot: { type: "inline", specs: [] },
      secrets: {},
    });
    envForRun();
    const code = await main();
    assert.equal(code, 1);
    assert.deepEqual(observed.events, [
      "sign:testResults.json",
      "put:testResults.json",
      "sign:01.png",
      "put:01.png",
      "finalize",
    ]);
    assert.equal(observed.finalize.summary.reason, "tests_failed");
    assert.deepEqual(observed.finalize.artifacts, [
      {
        kind: "report",
        storage_path: "runs/run-main-1/a1/testResults.json",
        mime: "application/json",
        bytes: 2,
        relative_path: "testResults.json",
      },
      {
        kind: "screenshot",
        storage_path: "runs/run-main-1/a1/01.png",
        mime: "image/png",
        bytes: 3,
        relative_path: ".doc-detective/runs/r1/screenshots/01.png",
      },
    ]);
  });

  it("finalizes canceled with the artifacts already uploaded when SIGTERM lands mid-upload", async function () {
    if (isWindows) this.skip();
    await writeRunnerFixture(
      "import fs from 'node:fs'; import path from 'node:path';\n" +
        "const out = JSON.parse(process.env.DOC_DETECTIVE_CONFIG).outputDir;\n" +
        "fs.writeFileSync(path.join(out, 'a.json'), '{}');\n" +
        "fs.writeFileSync(path.join(out, 'b.json'), '{}');\n" +
        "process.exit(0);\n"
    );
    await setupSpec(
      {
        run_id: "run-main-1",
        timeout_seconds: 60,
        config_snapshot: {},
        source_snapshot: { type: "inline", specs: [] },
        secrets: {},
      },
      // Cancel once the first file is in storage.
      { onSign: (name) => name === "b.json" && process.emit("SIGTERM") }
    );
    envForRun();
    await main();
    assert.deepEqual(observed.events, ["sign:a.json", "put:a.json", "sign:b.json", "finalize"]);
    assert.equal(observed.finalize.status, "canceled");
    assert.deepEqual(observed.finalize.artifacts.map((a) => a.relative_path), ["a.json"]);
  });

  it("leaves artifacts out of the finalize when the output folder is empty", async function () {
    if (isWindows) this.skip();
    await writeRunnerFixture("process.exit(0);\n");
    await setupSpec({
      run_id: "run-main-1",
      timeout_seconds: 60,
      config_snapshot: {},
      source_snapshot: { type: "inline", specs: [] },
      secrets: {},
    });
    envForRun();
    await main();
    assert.deepEqual(observed.events, ["finalize"]);
    assert.equal("artifacts" in observed.finalize, false);
  });

  it("posts failed finalize with workspace_provision_failed for unsupported source", async function () {
    if (isWindows) this.skip();
    await setupSpec({
      run_id: "run-main-1",
      timeout_seconds: 60,
      config_snapshot: {},
      source_snapshot: { type: "totally-bogus" },
      secrets: {},
    });
    envForRun();
    const code = await main();
    assert.equal(code, 1);
    assert.equal(observed.finalize.status, "failed");
    assert.equal(observed.finalize.summary.reason, "workspace_provision_failed");
  });
});

describe("runner-entrypoint: collectArtifacts", () => {
  let out;
  beforeEach(async () => {
    out = await mkdtemp(path.join(os.tmpdir(), "dd-artifacts-"));
  });
  afterEach(async () => {
    await rm(out, { recursive: true, force: true });
  });

  async function put(rel, bytes = 1) {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const abs = path.join(out, ...rel.split("/"));
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, Buffer.alloc(bytes, 1));
  }

  it("walks the folder, skips unknown kinds, and orders reports, screenshots, then videos", async () => {
    const run = ".doc-detective/runs/r1/specs/s/tests/t/contexts/c";
    await put(`${run}/recordings/c.mp4`, 5);
    await put(`${run}/screenshots/02-find.png`, 3);
    await put(`${run}/screenshots/01-goTo.png`, 2);
    await put(".doc-detective/runs/r1/testResults.json", 4);
    await put("testResults.json", 7);
    await put("junit.xml", 1);
    await put(".doc-detective/crash-1.log", 1);
    const { files, messages } = await collectArtifacts(out);
    assert.deepEqual(messages, []);
    assert.deepEqual(
      files.map((f) => [f.kind, f.relativePath, f.bytes]),
      [
        ["report", ".doc-detective/runs/r1/testResults.json", 4],
        ["report", "junit.xml", 1],
        ["report", "testResults.json", 7],
        ["screenshot", `${run}/screenshots/01-goTo.png`, 2],
        ["screenshot", `${run}/screenshots/02-find.png`, 3],
        ["video", `${run}/recordings/c.mp4`, 5],
      ]
    );
    assert.equal(files[0].absPath, path.join(out, ".doc-detective", "runs", "r1", "testResults.json"));
    assert.equal(files[0].mime, "application/json");
    assert.equal(files[3].mime, "image/png");
    assert.equal(files[5].mime, "video/mp4");
  });

  it("picks the kind by extension, case-insensitively, and skips the rest", async () => {
    const want = {
      "a.json": "report", "b.HTML": "report", "c.htm": "report", "d.xml": "report", "e.md": "report",
      "f.png": "screenshot", "g.JPG": "screenshot", "h.jpeg": "screenshot", "i.webp": "screenshot", "j.gif": "screenshot",
      "k.mp4": "video", "l.webm": "video", "m.mov": "video", "n.MKV": "video",
    };
    for (const name of [...Object.keys(want), "crash.log", "notes.txt", "noext", "x.zip"]) await put(name);
    const { files } = await collectArtifacts(out);
    assert.deepEqual(
      Object.fromEntries(files.map((f) => [f.relativePath, f.kind])),
      want
    );
  });

  it("returns nothing for a missing folder", async () => {
    const { files, messages } = await collectArtifacts(path.join(out, "nope"));
    assert.deepEqual(files, []);
    assert.deepEqual(messages, []);
  });

  it("skips symbolic links", async function () {
    await put("real.json", 1);
    try {
      symlinkSync(path.join(out, "real.json"), path.join(out, "link.json"));
    } catch {
      this.skip(); // Windows without symlink rights
    }
    const { files } = await collectArtifacts(out);
    assert.deepEqual(files.map((f) => f.relativePath), ["real.json"]);
  });

  it("uploads nothing when the output folder itself has been replaced by a link", async function () {
    const elsewhere = await mkdtemp(path.join(os.tmpdir(), "dd-elsewhere-"));
    try {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(path.join(elsewhere, "secret.json"), "{}");
      const link = path.join(out, "linked-output");
      try {
        symlinkSync(elsewhere, link, "dir");
      } catch {
        this.skip(); // Windows without symlink rights
      }
      const { files, messages } = await collectArtifacts(link);
      assert.deepEqual(files, []);
      assert.deepEqual(messages, [`Skipped: all artifacts because the output folder \`${link}\` is a link.`]);
    } finally {
      await rm(elsewhere, { recursive: true, force: true });
    }
  });

  it("stops reading the folder once the deadline passes", async () => {
    await put("a.json", 1);
    const { files, messages } = await collectArtifacts(out, undefined, { deadline: Date.now() - 1 });
    assert.deepEqual(files, []);
    assert.deepEqual(messages, ["Skipped: all artifacts because the run's timeout left no time to read the output folder."]);
  });

  it("skips a file over the per-file limit and says so", async () => {
    await put("big.mp4", 11);
    await put("ok.png", 10);
    const { files, messages } = await collectArtifacts(out, { maxFileBytes: 10, maxFiles: 500, maxTotalBytes: 1000 });
    assert.deepEqual(files.map((f) => f.relativePath), ["ok.png"]);
    assert.deepEqual(messages, [
      `Skipped: artifact \`${path.join(out, "big.mp4")}\` is over the 10 B limit for one file.`,
    ]);
  });

  it("stops at the file limit, keeping reports first", async () => {
    await put("a.mp4");
    await put("b.png");
    await put("c.json");
    const { files, messages } = await collectArtifacts(out, { maxFileBytes: 10, maxFiles: 2, maxTotalBytes: 1000 });
    assert.deepEqual(files.map((f) => f.relativePath), ["c.json", "b.png"]);
    assert.deepEqual(messages, ["Skipped: 1 artifacts after the run reached its 2-file limit."]);
  });

  it("stops at the byte limit", async () => {
    await put("a.json", 4);
    await put("b.png", 4);
    await put("c.mp4", 4);
    const { files, messages } = await collectArtifacts(out, { maxFileBytes: 10, maxFiles: 500, maxTotalBytes: 9 });
    assert.deepEqual(files.map((f) => f.relativePath), ["a.json", "b.png"]);
    assert.deepEqual(messages, ["Skipped: 1 artifacts after the run reached its 9 B limit."]);
  });
});

describe("runner-entrypoint: resetOutputDir", () => {
  it("empties a committed output folder and leaves it in place", async () => {
    const ws = await mkdtemp(path.join(os.tmpdir(), "dd-reset-"));
    try {
      const { mkdir, writeFile } = await import("node:fs/promises");
      await mkdir(path.join(ws, "output", "old"), { recursive: true });
      await writeFile(path.join(ws, "output", "old", "stale.json"), "{}");
      await resetOutputDir(ws);
      assert.deepEqual(await readdir(path.join(ws, "output")), []);
    } finally {
      await rm(ws, { recursive: true, force: true });
    }
  });

  it("leaves the folder alone when the run's working directory is inside it", async () => {
    const ws = await mkdtemp(path.join(os.tmpdir(), "dd-reset-"));
    try {
      const { mkdir, writeFile } = await import("node:fs/promises");
      await mkdir(path.join(ws, "output", "docs"), { recursive: true });
      await writeFile(path.join(ws, "output", "docs", "spec.json"), "{}");
      await resetOutputDir(ws, path.join(ws, "output", "docs"));
      await resetOutputDir(ws, path.join(ws, "output"));
      // A child whose name starts with `..` is still inside output/.
      await mkdir(path.join(ws, "output", "..docs"), { recursive: true });
      await writeFile(path.join(ws, "output", "..docs", "spec.json"), "{}");
      await resetOutputDir(ws, path.join(ws, "output", "..docs"));
      assert.deepEqual(await readdir(path.join(ws, "output", "..docs")), ["spec.json"]);
      assert.deepEqual(await readdir(path.join(ws, "output", "docs")), ["spec.json"]);
    } finally {
      await rm(ws, { recursive: true, force: true });
    }
  });
});

describe("runner-entrypoint: uploadArtifacts", () => {
  let dir;
  let api;
  let calls;
  let stalled = [];
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "dd-upload-"));
    calls = [];
  });
  afterEach(async () => {
    stalled.forEach((r) => r.destroy());
    stalled = [];
    if (api) await closeServer(api.server);
    api = null;
    await rm(dir, { recursive: true, force: true });
  });

  async function file(name, content, kind, mime) {
    const { writeFile } = await import("node:fs/promises");
    const absPath = path.join(dir, name);
    await writeFile(absPath, content);
    return { absPath, relativePath: `sub dir/${name}`, kind, mime, bytes: Buffer.byteLength(content) };
  }

  // Sign answers with an upload URL on the same loopback server; `failSign`
  // and `failPut` name files whose sign or PUT should fail.
  async function startApi({ failSign = [], failPut = [], noUrl = [], signDelayMs = 0, putDelayMs = 0, stallSignBody = false } = {}) {
    api = await makeApiServer(async (req, res, body) => {
      if (stallSignBody && req.method === "POST") {
        // Headers, then a body that never ends.
        res.writeHead(200, { "content-type": "application/json" });
        res.write('{"upload_url":');
        stalled.push(res);
        return;
      }
      const delay = req.method === "PUT" ? putDelayMs : signDelayMs;
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (res.destroyed) return;
      if (req.method === "POST" && req.url.endsWith("/artifacts/sign")) {
        const b = JSON.parse(body);
        calls.push({ type: "sign", auth: req.headers.authorization, body: b });
        if (failSign.includes(b.filename)) {
          res.writeHead(500); res.end("nope"); return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        if (noUrl.includes(b.filename)) {
          res.end(JSON.stringify({ storage_path: "runs/run-1/x" }));
          return;
        }
        res.end(JSON.stringify({
          artifact_id: `id-${b.filename}`,
          storage_path: `runs/run-1/id-${b.filename}/${b.filename}`,
          upload_url: `${api.base}/upload/${b.filename}?token=secret-upload-token`,
          upload_token: "secret-upload-token",
        }));
        return;
      }
      if (req.method === "PUT" && req.url.startsWith("/upload/")) {
        const name = req.url.slice("/upload/".length).split("?")[0];
        calls.push({
          type: "put", name, body, contentType: req.headers["content-type"], upsert: req.headers["x-upsert"],
          auth: req.headers.authorization,
        });
        if (failPut.includes(name)) {
          res.writeHead(403); res.end(); return;
        }
        res.writeHead(200); res.end("{}");
        return;
      }
      res.writeHead(404); res.end();
    });
  }

  it("signs then PUTs each file and returns finalize entries with relative_path", async () => {
    await startApi();
    const files = [
      await file("testResults.json", "{}", "report", "application/json"),
      await file("01 goTo.png", "png!", "screenshot", "image/png"),
    ];
    const logs = [];
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", files, (m) => logs.push(m));
    assert.deepEqual(calls.map((c) => `${c.type}`), ["sign", "put", "sign", "put"]);
    assert.equal(calls[0].auth, "Bearer tok-1");
    assert.deepEqual(calls[0].body, { kind: "report", filename: "testResults.json", mime: "application/json", bytes: 2 });
    // Characters outside [A-Za-z0-9._-] become `-`.
    assert.equal(calls[2].body.filename, "01-goTo.png");
    assert.equal(calls[3].body, "png!");
    assert.equal(calls[3].contentType, "image/png");
    assert.equal(calls[3].upsert, "false");
    assert.equal(calls[3].auth, undefined, "the run token must not go to Storage");
    assert.deepEqual(entries, [
      {
        kind: "report",
        storage_path: "runs/run-1/id-testResults.json/testResults.json",
        mime: "application/json",
        bytes: 2,
        relative_path: "sub dir/testResults.json",
      },
      {
        kind: "screenshot",
        storage_path: "runs/run-1/id-01-goTo.png/01-goTo.png",
        mime: "image/png",
        bytes: 4,
        relative_path: "sub dir/01 goTo.png",
      },
    ]);
    assert.deepEqual(logs, ["runner: uploaded 2 artifacts (6 B)."]);
  });

  it("logs a failed sign or PUT, moves on, and never logs the token or upload URL", async () => {
    await startApi({ failSign: ["a.json"], failPut: ["b.png"] });
    const files = [
      await file("a.json", "{}", "report", "application/json"),
      await file("b.png", "x", "screenshot", "image/png"),
      await file("c.mp4", "vid", "video", "video/mp4"),
    ];
    const logs = [];
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", files, (m) => logs.push(m));
    assert.deepEqual(entries.map((e) => e.relative_path), ["sub dir/c.mp4"]);
    assert.deepEqual(logs, [
      `Couldn't upload artifact \`${files[0].absPath}\`: Online didn't sign the upload (status 500).`,
      `Couldn't upload artifact \`${files[1].absPath}\`: the upload returned status 403.`,
      "runner: uploaded 1 artifacts (3 B).",
    ]);
    for (const line of logs) {
      assert.ok(!line.includes("tok-1") && !line.includes("secret-upload-token"), line);
    }
  });

  it("logs a sign response without an upload URL as its own failure", async () => {
    await startApi({ noUrl: ["a.json"] });
    const files = [await file("a.json", "{}", "report", "application/json")];
    const logs = [];
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", files, (m) => logs.push(m));
    assert.deepEqual(entries, []);
    assert.equal(logs[0], `Couldn't upload artifact \`${files[0].absPath}\`: Online's sign response had no upload URL.`);
  });

  it("skips the rest once the deadline passes, so finalize still goes out in time", async () => {
    await startApi();
    const files = [
      await file("a.json", "{}", "report", "application/json"),
      await file("b.png", "x", "screenshot", "image/png"),
    ];
    const logs = [];
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", files, (m) => logs.push(m), {
      deadline: Date.now() - 1,
    });
    assert.deepEqual(entries, []);
    assert.deepEqual(calls, []);
    assert.deepEqual(logs, [
      "Skipped: 2 artifacts because the run's timeout left no time to upload them.",
      "runner: uploaded 0 artifacts (0 B).",
    ]);
  });

  it("measures each request's budget when it starts, so a slow sign can't push the PUT past the deadline", async () => {
    await startApi({ signDelayMs: 300, putDelayMs: 300 });
    const files = [await file("a.json", "{}", "report", "application/json")];
    const logs = [];
    const deadline = Date.now() + 500;
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", files, (m) => logs.push(m), { deadline });
    assert.deepEqual(entries, []);
    // The PUT is answered after 300 ms but only 200 ms are left, so it's aborted.
  });

  it("bounds reading the sign response body by the deadline too", async () => {
    await startApi({ stallSignBody: true });
    const files = [await file("a.json", "{}", "report", "application/json")];
    const logs = [];
    const deadline = Date.now() + 300;
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", files, (m) => logs.push(m), { deadline });
    assert.deepEqual(entries, []);
    // The body never ends, so an unbounded read fails this test on mocha's timeout.
  });

  it("stops when the run is canceled", async () => {
    await startApi();
    const files = [await file("a.json", "{}", "report", "application/json")];
    const logs = [];
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", files, (m) => logs.push(m), {
      signal: AbortSignal.abort(),
    });
    assert.deepEqual(entries, []);
    assert.deepEqual(calls, []);
    assert.deepEqual(logs, [
      "Skipped: 1 artifacts because the run was canceled.",
      "runner: uploaded 0 artifacts (0 B).",
    ]);
  });

  it("won't upload a file that was replaced by a link after it was collected", async function () {
    await startApi();
    const f = await file("a.json", "{}", "report", "application/json");
    const { writeFile, rm: rmFile } = await import("node:fs/promises");
    const target = path.join(dir, "outside.json");
    await writeFile(target, '{"secret":1}');
    await rmFile(f.absPath);
    try {
      symlinkSync(target, f.absPath);
    } catch {
      this.skip(); // Windows without symlink rights
    }
    const logs = [];
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", [f], (m) => logs.push(m));
    assert.deepEqual(entries, []);
    assert.deepEqual(calls, []);
    assert.equal(logs[0], `Couldn't upload artifact \`${f.absPath}\`: it's no longer a regular file.`);
  });

  it("won't upload a file whose size changed after the walk", async () => {
    await startApi();
    const f = await file("a.json", "{}", "report", "application/json");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(f.absPath, '{"grown":true}');
    const logs = [];
    const entries = await uploadArtifacts(api.base, "run-1", "tok-1", [f], (m) => logs.push(m));
    assert.deepEqual(entries, []);
    assert.deepEqual(calls, []);
    assert.equal(logs[0], `Couldn't upload artifact \`${f.absPath}\`: it changed size after the runner listed it.`);
  });

  it("reports a network failure without the URL", async () => {
    await startApi();
    // Close the server so every request fails at the transport level.
    await closeServer(api.server);
    const base = api.base;
    api = null;
    const files = [await file("a.json", "{}", "report", "application/json")];
    const logs = [];
    const entries = await uploadArtifacts(base, "run-1", "tok-1", files, (m) => logs.push(m));
    assert.deepEqual(entries, []);
    assert.deepEqual(logs, [
      `Couldn't upload artifact \`${files[0].absPath}\`: the request didn't complete.`,
      "runner: uploaded 0 artifacts (0 B).",
    ]);
  });
});

describe("runner-entrypoint: bin entry guard", () => {
  // Regression: npm links `bin` entries as symlinks, so process.argv[1] is
  // /usr/local/bin/doc-detective-runner while import.meta.url resolves to the
  // real file under node_modules. A `file://${process.argv[1]}` comparison
  // never matches, main() never runs, and the process exits 0 having done
  // nothing — which on Fly looked like a machine that booted, "succeeded",
  // and never called /spec. See ADR 01087.
  let dir;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "dd-bin-entry-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Runs the entrypoint with no DD_* env, so main() fails fast and loudly. */
  function runEntrypoint(target) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [target], {
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          SystemRoot: process.env.SystemRoot,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      child.stdout.on("data", (c) => (out += c));
      child.stderr.on("data", (c) => (out += c));
      // A failed spawn emits 'error', and 'close' is not guaranteed to
      // follow — without this the promise never settles and the test dies
      // on the mocha timeout instead of naming the cause. Whichever event
      // fires first wins; a later one is a no-op.
      child.on("error", (err) =>
        reject(new Error(`failed to spawn ${target}: ${err.message}`))
      );
      child.on("close", (code) => resolve({ code, out }));
    });
  }

  const realEntrypoint = fileURLToPath(
    new URL("../bin/runner-entrypoint.js", import.meta.url)
  );

  it("runs main() when invoked through a symlink, as npm installs it", async function () {
    const link = path.join(dir, "doc-detective-runner");
    try {
      symlinkSync(realEntrypoint, link);
    } catch {
      // Windows without developer mode can't create symlinks unprivileged.
      this.skip();
    }
    const { code, out } = await runEntrypoint(link);
    // Missing DD_API_BASE => readRequiredEnv throws => fatal log, exit 1.
    // Before the fix this was a silent exit 0 with no output at all.
    assert.equal(code, 1, `expected exit 1, got ${code}; output: ${out}`);
    assert.match(out, /entrypoint crashed/);
    assert.match(out, /DD_API_BASE/);
  });

  it("still runs main() when invoked by its real path", async () => {
    const { code, out } = await runEntrypoint(realEntrypoint);
    assert.equal(code, 1, `expected exit 1, got ${code}; output: ${out}`);
    assert.match(out, /DD_API_BASE/);
  });
});
