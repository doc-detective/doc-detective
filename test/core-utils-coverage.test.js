const originalConsoleError = console.error;
// Unit-coverage tests for src/core/utils.ts (imported from the compiled
// dist/core/utils.js). These exercise the pure / cleanly-mockable helpers:
// URL/SSRF guards, filesystem-name sanitizers, filter compilation, log-level
// filtering, env replacement, output serialization, and container detection.
// Everything here is hermetic: no real network, no real port binding except a
// self-releasing ephemeral loopback port, and any fs/env/process touch is
// either stubbed with sinon or confined to an OS temp dir that is cleaned up.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sinon from "sinon";
import dnsPromises from "node:dns/promises";
import {
  log,
  logLevelEnabled,
  replaceEnvs,
  timestamp,
  inContainer,
  calculateFractionalDifference,
  serializeBrowserResult,
  matchesExpectedOutput,
  isRelativeUrl,
  appendQueryParams,
  computeSettleCeiling,
  redactUrlForOutput,
  locationForOutput,
  privateAddressOf,
  sanitizeFilesystemName,
  compileFilter,
  isGlobPattern,
  globBase,
  ignoredBy,
  isBuiltInExcluded,
  isRetryableSessionError,
  isSessionAlive,
  isPageBroken,
  isPageUnnavigated,
  issueNavigation,
  probeStuckOnBlankDocument,
  guardBlankDocumentNavigation,
  classifyContextRetry,
  goToTargetOf,
  isTransientProcessInitError,
  matchesFilter,
  selectSpecsForRun,
  shouldFailRun,
  findFreePort,
  evaluateContextRequirements,
  classifyStepFailure,
  invalidStepMessage,
} from "../dist/core/utils.js";

// ADR 01195: one message for every action whose step doesn't validate.
describe("invalidStepMessage", function () {
  it("names the problem the way spec validation does", function () {
    assert.equal(
      invalidStepMessage({ goTo: { url: "https://example.com", timeout: -1 } }),
      "Couldn't run the step: its definition isn't valid. goTo.timeout: must be >= 1."
    );
  });

  it("names a missing action", function () {
    assert.equal(
      invalidStepMessage({ description: "no action" }),
      "Couldn't run the step: its definition isn't valid. No action, such as checkFile, checkLink, click."
    );
  });
});

// ADR 01194: every FAIL step gets a resultCode, and near matches become a hint.
describe("classifyStepFailure", function () {
  it("adds nothing to a step that didn't fail", function () {
    for (const result of ["PASS", "WARNING", "SKIPPED"]) {
      assert.deepEqual(classifyStepFailure({ result, outputs: { nearMatches: [{ text: "Save" }] } }), {});
    }
  });

  it("calls a failure with near matches drift, and names them in the hint", function () {
    assert.deepEqual(
      classifyStepFailure({
        result: "FAIL",
        resultDescription: "Element not found within timeout",
        outputs: { nearMatches: [{ text: "Save changes", tag: "button" }, { tag: "button", ariaLabel: "Saved" }] },
      }),
      { resultCode: "drift", resultHint: "Closest matches: `Save changes`, `Saved`." }
    );
    assert.deepEqual(
      classifyStepFailure({ result: "FAIL", outputs: { nearMatches: [{ tag: "div", id: "save" }] } }),
      { resultCode: "drift", resultHint: "Closest match: `save`." }
    );
  });

  it("names a near match by its tag when that's all it has", function () {
    assert.deepEqual(
      classifyStepFailure({ result: "FAIL", outputs: { nearMatches: [{ tag: "button" }] } }),
      { resultCode: "drift", resultHint: "Closest match: `button`." }
    );
  });

  it("calls network, session, and blank-page failures environment", function () {
    for (const resultDescription of [
      "getaddrinfo ENOTFOUND docs.example.invalid",
      "net::ERR_CONNECTION_REFUSED at http://localhost:3000",
      "connect ECONNREFUSED 127.0.0.1:4723",
      "invalid session id",
      "The browser never left its initial blank document (data:,): navigation didn't take.",
      "Couldn't find `go`, which `go` code needs. Install Go and add it to your PATH.",
      "Couldn't run `csharp` code. It needs the .NET SDK 10 or later, and `dotnet` is 8.0.100. Update it.",
      "Couldn't download Go 1.27.4 from `https://go.dev/dl/go.tar.gz`: the connection timed out. Check your network, or install Go and add it to your PATH.",
      "Couldn't install Go 1.27.4. The download's checksum doesn't match the expected one, so Doc Detective deleted it.",
      "Couldn't install `lua@5.4` with mise: lua not found in mise tool registry.",
      "Couldn't find `cc`, which Rust needs on macOS to link programs. Install the Xcode command line tools with `xcode-select --install`.",
    ]) {
      assert.deepEqual(classifyStepFailure({ result: "FAIL", resultDescription }), { resultCode: "environment" }, resultDescription);
    }
  });

  it("calls anything else assertion, including a find with no near matches", function () {
    assert.deepEqual(
      classifyStepFailure({ result: "FAIL", resultDescription: "No elements matched selector or text.", outputs: { nearMatches: [] } }),
      { resultCode: "assertion" }
    );
    assert.deepEqual(classifyStepFailure({ result: "FAIL" }), { resultCode: "assertion" });
  });
});

describe("core/utils coverage", function () {
  let sandbox;
  afterEach(function () {
    if (sandbox) sandbox.restore();
    sandbox = undefined;
  });

  // ADR 01278.
  describe("glob input helpers", function () {
    const root = path.resolve("/work/docs");
    const at = (...parts) => path.join(root, ...parts);

    it("isGlobPattern spots *, ?, [ and {", function () {
      for (const p of ["docs/**/*.md", "a?.md", "[ab].md", "*.{md,mdx}"]) assert.equal(isGlobPattern(p), true, p);
      for (const p of ["docs/a.md", "docs", ""]) assert.equal(isGlobPattern(p), false, p);
    });

    it("globBase is the literal folder before the first glob character", function () {
      assert.equal(globBase(at("**", "*.md")), root);
      assert.equal(globBase(at("guide*", "a.md")), root);
      assert.equal(globBase(root.split(path.sep).join("/") + "/x/*.md"), path.join(root, "x"));
      // A relative pattern searches from the working directory, not the file system root.
      assert.equal(globBase("*.md"), process.cwd());
      assert.equal(globBase("docs/**/*.md"), path.resolve("docs"));
    });

    it("ignoredBy returns the first matching pattern, for / and \\ patterns", function () {
      const patterns = [at("drafts", "**"), root.split(path.sep).join("/") + "/**/*.draft.md"];
      assert.equal(ignoredBy(at("drafts", "a.md"), patterns), patterns[0]);
      assert.equal(ignoredBy(at("x", "y.draft.md"), patterns), patterns[1]);
      assert.equal(ignoredBy(at("a.md"), patterns), undefined);
      assert.equal(ignoredBy(at("a.md"), undefined), undefined);
      assert.equal(ignoredBy(at("a.md"), []), undefined);
    });

    it("ignoredBy prunes a folder that a trailing /** names, but not on a file pattern", function () {
      const patterns = [at("drafts", "**")];
      assert.equal(ignoredBy(at("drafts"), patterns, true), patterns[0]);
      assert.equal(ignoredBy(at("drafts"), patterns, false), undefined);
      assert.equal(ignoredBy(at("drafts"), [at("drafts", "*.md")], true), undefined);
      assert.equal(ignoredBy(at("x", "drafts"), [at("**", "drafts")], true), at("**", "drafts"));
    });

    it("ignoredBy resolves a relative pattern against the working directory", function () {
      assert.equal(ignoredBy(path.resolve("drafts", "a.md"), ["drafts/**"]), "drafts/**");
    });

    it("isBuiltInExcluded matches node_modules and .doc-detective segments below the root only", function () {
      assert.equal(isBuiltInExcluded(root, at("node_modules", "x", "a.md")), true);
      assert.equal(isBuiltInExcluded(root, at(".doc-detective", "runs")), true);
      assert.equal(isBuiltInExcluded(root, at("my-node_modules-notes.md")), false);
      assert.equal(isBuiltInExcluded(at("node_modules", "pkg"), at("node_modules", "pkg", "README.md")), false);
      assert.equal(isBuiltInExcluded(root, path.dirname(root)), false);
    });
  });

  describe("compileFilter", function () {
    it("returns [] for non-array / empty input", function () {
      assert.deepEqual(compileFilter(undefined), []);
      assert.deepEqual(compileFilter(null), []);
      assert.deepEqual(compileFilter("foo"), []);
      assert.deepEqual(compileFilter([]), []);
    });
    it("trims, drops whitespace-only/non-string entries, compiles case-insensitive regexes", function () {
      const res = compileFilter(["  Foo ", "   ", 42, "bar"]);
      assert.equal(res.length, 2);
      assert.ok(res[0] instanceof RegExp);
      assert.equal(res[0].flags, "i");
      // Trimmed: "Foo" matches "myfoothing" case-insensitively
      assert.ok(res[0].test("myFOOthing"));
      assert.ok(res[1].test("BARN"));
    });
  });

  describe("matchesFilter", function () {
    it("returns true when there are no filters", function () {
      assert.equal(matchesFilter("anything", []), true);
      assert.equal(matchesFilter("anything", null), true);
    });
    it("returns false when id is not a string but filters exist", function () {
      assert.equal(matchesFilter(undefined, [/x/]), false);
      assert.equal(matchesFilter(123, [/x/]), false);
    });
    it("returns true only when at least one filter matches", function () {
      assert.equal(matchesFilter("hello", [/zzz/, /ell/]), true);
      assert.equal(matchesFilter("hello", [/zzz/, /qqq/]), false);
    });
  });

  describe("selectSpecsForRun", function () {
    it("returns input unchanged when no filters configured", function () {
      const specs = [{ specId: "a", tests: [{ testId: "t1" }] }];
      assert.equal(selectSpecsForRun(specs, {}), specs);
    });
    it("filters specs and narrows tests, dropping specs with zero remaining tests", function () {
      const specs = [
        { specId: "keep-me", tests: [{ testId: "t-good" }, { testId: "t-bad" }] },
        { specId: "drop-me", tests: [{ testId: "t-good" }] },
        { specId: "keep-but-empty", tests: [{ testId: "t-bad" }] },
      ];
      const config = { specFilter: ["keep"], testFilter: ["good"] };
      const out = selectSpecsForRun(specs, config);
      // "drop-me" removed by specFilter; "keep-but-empty" removed (no test passes testFilter)
      assert.equal(out.length, 1);
      assert.equal(out[0].specId, "keep-me");
      assert.equal(out[0].tests.length, 1);
      assert.equal(out[0].tests[0].testId, "t-good");
      // input not mutated
      assert.equal(specs[0].tests.length, 2);
    });
    it("tolerates null specs array and missing tests arrays", function () {
      const out = selectSpecsForRun(null, { specFilter: ["x"] });
      assert.deepEqual(out, []);
      const out2 = selectSpecsForRun([{ specId: "x" }], { testFilter: ["y"] });
      assert.deepEqual(out2, []);
    });
  });

  describe("shouldFailRun", function () {
    it("returns true when the spec fail count is greater than zero", function () {
      assert.equal(
        shouldFailRun({ summary: { specs: { pass: 1, fail: 2, warning: 0, skipped: 0 } } }),
        true
      );
    });
    it("returns false when there are no spec failures", function () {
      assert.equal(
        shouldFailRun({ summary: { specs: { pass: 3, fail: 0, warning: 0, skipped: 1 } } }),
        false
      );
    });
    it("treats warnings as non-fatal (fail stays 0)", function () {
      assert.equal(
        shouldFailRun({ summary: { specs: { pass: 0, fail: 0, warning: 5, skipped: 0 } } }),
        false
      );
    });
    it("returns false for a missing or malformed results/summary shape", function () {
      assert.equal(shouldFailRun(undefined), false);
      assert.equal(shouldFailRun(null), false);
      assert.equal(shouldFailRun({}), false);
      assert.equal(shouldFailRun({ summary: {} }), false);
      assert.equal(shouldFailRun({ summary: { specs: {} } }), false);
    });
  });

  describe("isRelativeUrl", function () {
    it("returns false for absolute URLs, true for relative paths", function () {
      assert.equal(isRelativeUrl("https://example.com/x"), false);
      assert.equal(isRelativeUrl("./relative/path"), true);
      assert.equal(isRelativeUrl("not a url"), true);
    });
  });

  describe("appendQueryParams", function () {
    it("returns url unchanged for nullish / non-object / array params", function () {
      assert.equal(appendQueryParams("http://x/y", null), "http://x/y");
      assert.equal(appendQueryParams("http://x/y", undefined), "http://x/y");
      assert.equal(appendQueryParams("http://x/y", "str"), "http://x/y");
      assert.equal(appendQueryParams("http://x/y", [1, 2]), "http://x/y");
    });
    it("returns url unchanged when all values are null/undefined", function () {
      assert.equal(appendQueryParams("http://x/y", { a: null, b: undefined }), "http://x/y");
    });
    it("appends params to a url with no existing query", function () {
      assert.equal(appendQueryParams("http://x/y", { a: "1" }), "http://x/y?a=1");
    });
    it("preserves a fragment and inserts params before it", function () {
      assert.equal(
        appendQueryParams("http://x/y#frag", { a: "1" }),
        "http://x/y?a=1#frag"
      );
    });
    it("preserves non-colliding existing segments and replaces colliding keys", function () {
      const out = appendQueryParams("http://x/y?keep=old&a=stale", { a: "new" });
      assert.equal(out, "http://x/y?keep=old&a=new");
    });
    it("encodes new keys and values", function () {
      assert.equal(
        appendQueryParams("http://x/y", { "a b": "c&d" }),
        "http://x/y?a%20b=c%26d"
      );
    });
    it("drops empty existing segments and handles malformed percent-encoding in keys", function () {
      // "%E0%A4%A" is malformed → decodeURIComponent throws → key kept as raw
      const out = appendQueryParams("http://x/y?&%E0%A4%A=v", { a: "1" });
      assert.ok(out.includes("%E0%A4%A=v"));
      assert.ok(out.endsWith("a=1"));
    });
  });

  describe("locationForOutput", function () {
    it("redacts a URL, and prints a local path whole and absolute", function () {
      assert.equal(locationForOutput("https://host/api.yaml?token=s3cr3t"), redactUrlForOutput("https://host/api.yaml?token=s3cr3t"));
      // `#` and `?` are part of a file name, not a fragment or query.
      assert.equal(locationForOutput("specs/a#b?.yaml"), path.resolve("specs/a#b?.yaml"));
      assert.equal(locationForOutput("C:\\Repo\\api.yaml"), path.resolve("C:\\Repo\\api.yaml"));
    });
  });

  describe("redactUrlForOutput", function () {
    it("strips query and fragment from a valid URL", function () {
      assert.equal(
        redactUrlForOutput("https://host/path?token=secret#frag"),
        "https://host/path"
      );
    });
    it("falls back to manual stripping for non-URL strings", function () {
      assert.equal(redactUrlForOutput("not a url?token=x#y"), "not a url");
    });
    it("strips basic-auth credentials from a valid URL", function () {
      // `new URL(...).toString()` preserves userinfo, so dropping only the
      // query and fragment would publish the password: these strings land in
      // step descriptions, warnings, reports and CI logs.
      assert.equal(
        redactUrlForOutput("https://user:s3cret@host/path?token=x"),
        "https://host/path"
      );
    });
    it("strips a username-only userinfo segment", function () {
      assert.equal(
        redactUrlForOutput("https://user@host/path"),
        "https://host/path"
      );
    });
    it("strips credentials on the non-URL fallback path too", function () {
      // The fallback sees anything `new URL` rejects (here: no scheme), so it
      // cannot lean on URL parsing.
      assert.equal(
        redactUrlForOutput("//user:s3cret@host/path?token=x"),
        "//host/path"
      );
      // Only the authority segment carries credentials. An `@` after the host
      // is part of the path, and a port is not a password.
      assert.equal(redactUrlForOutput("//host:8080/a:b@c"), "//host:8080/a:b@c");
    });
  });

  describe("sanitizeFilesystemName", function () {
    it("returns fallback for empty, '.', '..'", function () {
      assert.equal(sanitizeFilesystemName("", "fb"), "fb");
      assert.equal(sanitizeFilesystemName(".", "fb"), "fb");
      assert.equal(sanitizeFilesystemName("..", "fb"), "fb");
    });
    it("replaces reserved/control chars with underscores", function () {
      // a<b>:"/\|?*c → the 9 reserved chars (< > : " / \ | ? *) around "b"
      assert.equal(sanitizeFilesystemName('a<b>:"/\\|?*c', "fb"), "a_b________c");
    });
    it("returns fallback if result is all-dots", function () {
      // Characters all map to nothing problematic but become all dots
      assert.equal(sanitizeFilesystemName("...", "fb"), "fb");
    });
    it("keeps a normal name untouched", function () {
      assert.equal(sanitizeFilesystemName("file-1.2.png", "fb"), "file-1.2.png");
    });
  });

  describe("privateAddressOf (IP literal + scheme + hostname paths)", function () {
    it("throws on an invalid URL", async function () {
      await assert.rejects(() => privateAddressOf("::not a url::"), /Invalid URL/);
    });
    it("throws on an unsupported scheme", async function () {
      await assert.rejects(
        () => privateAddressOf("ftp://example.com/x"),
        /Unsupported URL scheme/
      );
    });
    it("returns a private IPv4 literal", async function () {
      assert.equal(await privateAddressOf("http://10.0.0.5/x"), "10.0.0.5");
    });
    it("returns a loopback IPv6 literal in brackets", async function () {
      assert.equal(await privateAddressOf("http://[::1]/x"), "::1");
    });
    it("returns undefined for a public IP literal without DNS", async function () {
      assert.equal(await privateAddressOf("https://8.8.8.8/x"), undefined);
    });
    it("returns localhost and *.localhost hostnames before any DNS lookup", async function () {
      // Stub dns.lookup so we can prove the check short-circuits *before* it.
      sandbox = sinon.createSandbox();
      const lookup = sandbox
        .stub(dnsPromises, "lookup")
        .resolves([{ address: "8.8.8.8" }]);
      assert.equal(await privateAddressOf("http://localhost/x"), "localhost");
      assert.equal(await privateAddressOf("http://app.localhost/x"), "app.localhost");
      assert.equal(lookup.callCount, 0);
    });

    // The DNS-resolution branch is covered hermetically by stubbing
    // dns.lookup (the utils module shares this exact promises-API object).
    it("returns undefined when a hostname's resolved addresses are all public", async function () {
      sandbox = sinon.createSandbox();
      sandbox
        .stub(dnsPromises, "lookup")
        .resolves([{ address: "93.184.216.34" }]);
      assert.equal(await privateAddressOf("https://example.test/x"), undefined);
    });
    it("returns the private address a hostname resolves to", async function () {
      sandbox = sinon.createSandbox();
      sandbox
        .stub(dnsPromises, "lookup")
        .resolves([{ address: "93.184.216.34" }, { address: "10.1.2.3" }]);
      assert.equal(await privateAddressOf("https://internal.test/x"), "10.1.2.3");
    });
    it("rejects with a resolution error when DNS lookup fails", async function () {
      sandbox = sinon.createSandbox();
      sandbox
        .stub(dnsPromises, "lookup")
        .rejects(new Error("ENOTFOUND"));
      await assert.rejects(
        () => privateAddressOf("https://nonexistent.test/x"),
        /Couldn't resolve host .* ENOTFOUND/
      );
    });
  });

  // isPrivateOrLoopbackAddress is exercised indirectly through privateAddressOf,
  // covering its many branches: IPv4 ranges, IPv6 forms, IPv4-mapped recursion.
  describe("privateAddressOf IP-literal branch coverage", function () {
    const privateLiterals = [
      "127.0.0.1", // loopback
      "0.0.0.0", // 0.x
      "169.254.169.254", // link-local / metadata
      "172.16.0.1", // RFC1918 172.16-31
      "192.168.1.1", // RFC1918 192.168
      "100.64.0.1", // CGNAT
      "::1", // IPv6 loopback
      "::", // IPv6 unspecified
      "fc00::1", // unique local fc
      "fd00::1", // unique local fd
      "fe80::1", // IPv6 link-local
      "fe90::1", // link-local is fe80::/10, so fe80 through febf
      "febf::1",
      "::a9fe:a9fe", // IPv4-compatible 169.254.169.254
      "::169.254.169.254", // same, dotted (the parser normalizes it to hex)
      "::a00:1", // IPv4-compatible 10.0.0.1
      "64:ff9b::a9fe:a9fe", // NAT64 169.254.169.254
      "64:ff9b::10.0.0.1", // NAT64, dotted
      "64:ff9b::7f00:1", // NAT64 127.0.0.1
      "::ffff:0:a00:1", // IPv4-translated (::ffff:0:0/96) 10.0.0.1
      "2002:a00:1::1", // 6to4 (2002::/16) 10.0.0.1
      "2002:a9fe:a9fe::1", // 6to4 169.254.169.254
      "fec0::1", // site-local fec0::/10 (deprecated, still internal)
      // IPv4-mapped IPv6 private addresses are asserted in the mappedPrivate
      // set below (the #427 fix); historically they bypassed the guard.
    ];
    for (const ip of privateLiterals) {
      it(`flags private literal ${ip}`, async function () {
        const url = ip.includes(":") ? `http://[${ip}]/x` : `http://${ip}/x`;
        assert.ok(await privateAddressOf(url));
      });
    }
    const publicLiterals = [
      "8.8.8.8",
      "1.1.1.1",
      "2606:4700:4700::1111",
      "::ffff:8.8.8.8", // dotted public mapped (parser normalizes to hex)
      "::ffff:808:808", // hex public mapped form (8.8.8.8) stays allowed
      "::ffff:1", // a normal IPv6 address, not IPv4-mapped → not private
      "ff02::1", // multicast: not a unicast destination
      "::808:808", // IPv4-compatible 8.8.8.8
      "::ffff:0:808:808", // IPv4-translated 8.8.8.8
      "2002:808:808::1", // 6to4 8.8.8.8
      "64:ff9b::808:808", // NAT64 8.8.8.8
      "64:ff9b:1::a00:1", // outside 64:ff9b::/96
    ];
    for (const ip of publicLiterals) {
      it(`allows public literal ${ip}`, async function () {
        const url = ip.includes(":") ? `http://[${ip}]/x` : `http://${ip}/x`;
        assert.equal(await privateAddressOf(url), undefined);
      });
    }

    // #427 fix: IPv4-mapped IPv6 private addresses must be rejected. The WHATWG
    // URL parser normalizes ::ffff:10.0.0.1 to hex form (::ffff:a00:1); the guard
    // now reconstructs the dotted v4 from the hex tail before classifying.
    const mappedPrivate = [
      "::ffff:a00:1", // 10.0.0.1
      "::ffff:7f00:1", // 127.0.0.1
      "::ffff:a9fe:a9fe", // 169.254.169.254 (cloud metadata)
      "::ffff:c0a8:1", // 192.168.0.1
      "::ffff:0:1", // 0.0.0.1 (real mapped form of 0.0.0.x, high group is 0)
    ];
    for (const ip of mappedPrivate) {
      it(`flags IPv4-mapped private literal [${ip}]`, async function () {
        assert.equal(await privateAddressOf(`http://[${ip}]/x`), ip);
      });
    }

    // DNS answers aren't URL-normalized, so embedded IPv4 can arrive dotted.
    for (const answer of ["::ffff:10.0.0.1", "::169.254.169.254", "64:ff9b::127.0.0.1", "febf::1"]) {
      it(`flags the DNS answer ${answer}`, async function () {
        sandbox = sinon.createSandbox();
        sandbox.stub(dnsPromises, "lookup").resolves([{ address: answer }]);
        assert.equal(await privateAddressOf("https://rebind.test/x"), answer);
      });
    }
  });

  describe("log (level filtering + 2-arg form)", function () {
    let logged;
    beforeEach(function () {
      sandbox = sinon.createSandbox();
      logged = [];
      sandbox.stub(console, "error").callsFake((m) => logged.push(m));
    });
    afterEach(function () {
      sandbox.restore();
      sandbox = undefined;
    });

    it("error level only logs error", async function () {
      await log({ logLevel: "error" }, "error", "boom");
      await log({ logLevel: "error" }, "info", "quiet");
      assert.equal(logged.length, 1);
      assert.equal(logged[0], "Error: boom");
    });
    it("warning level logs error + warning, not info", async function () {
      await log({ logLevel: "warning" }, "warning", "w");
      await log({ logLevel: "warning" }, "error", "e");
      await log({ logLevel: "warning" }, "info", "i");
      assert.deepEqual(logged, ["Warning: w", "Error: e"]);
    });
    it("info level logs error/warning/info, not debug", async function () {
      await log({ logLevel: "info" }, "info", "i");
      await log({ logLevel: "info" }, "debug", "d");
      assert.deepEqual(logged, ["i"]);
    });
    it("debug level logs everything including debug", async function () {
      await log({ logLevel: "debug" }, "debug", "d");
      assert.match(logged[0], /^\S+ \(DEBUG\) d$/);
    });
    it("logs objects as pretty JSON on a second line", async function () {
      await log({ logLevel: "info" }, "info", { a: 1 });
      assert.equal(logged[0], JSON.stringify({ a: 1 }, null, 2));
    });
    it("2-arg form log(message, level) defaults an undefined logLevel to info and emits", async function () {
      // config defaults to {} so logLevel is undefined → treated as "info" (parity
      // with src/utils.ts#log). error/warning/info messages must surface rather
      // than being silently dropped (regression: 2-arg expressions.ts log sites).
      await log("just a message", "info");
      await log("an error", "error");
      await log("a warning", "warning");
      assert.deepEqual(logged, ["just a message", "Error: an error", "Warning: a warning"]);
    });
    it("2-arg form still suppresses debug under the info default", async function () {
      // The info default surfaces error/warning/info but NOT debug — matching the
      // configured-info semantics, so 2-arg calls don't force debug spam.
      await log("a debug line", "debug");
      assert.equal(logged.length, 0);
    });
    it("3-arg form with explicit logLevel is unaffected by the default", async function () {
      // A caller that DOES supply logLevel keeps exact configured semantics: an
      // explicit "error" level still suppresses info.
      await log({ logLevel: "error" }, "info", "quiet");
      assert.equal(logged.length, 0);
    });
  });

  describe("logLevelEnabled (lazy-log gate, mirrors log's level policy)", function () {
    let logged;
    beforeEach(function () {
      sandbox = sinon.createSandbox();
      logged = [];
      sandbox.stub(console, "error").callsFake((m) => logged.push(m));
    });
    afterEach(function () {
      sandbox.restore();
      sandbox = undefined;
    });
    it("error level: only error is enabled", function () {
      const c = { logLevel: "error" };
      assert.equal(logLevelEnabled(c, "error"), true);
      assert.equal(logLevelEnabled(c, "warning"), false);
      assert.equal(logLevelEnabled(c, "info"), false);
      assert.equal(logLevelEnabled(c, "debug"), false);
    });
    it("warning level: error + warning enabled", function () {
      const c = { logLevel: "warning" };
      assert.equal(logLevelEnabled(c, "error"), true);
      assert.equal(logLevelEnabled(c, "warning"), true);
      assert.equal(logLevelEnabled(c, "info"), false);
      assert.equal(logLevelEnabled(c, "debug"), false);
    });
    it("info level: error/warning/info enabled, debug not", function () {
      const c = { logLevel: "info" };
      assert.equal(logLevelEnabled(c, "info"), true);
      assert.equal(logLevelEnabled(c, "debug"), false);
    });
    it("debug level: everything enabled", function () {
      const c = { logLevel: "debug" };
      assert.equal(logLevelEnabled(c, "error"), true);
      assert.equal(logLevelEnabled(c, "warning"), true);
      assert.equal(logLevelEnabled(c, "info"), true);
      assert.equal(logLevelEnabled(c, "debug"), true);
    });
    it("undefined/empty logLevel defaults to info (parity with log's 2-arg default)", function () {
      // Undefined/empty logLevel is treated as "info": error/warning/info enabled,
      // debug not. This mirrors log()'s default so the guard never drifts from the
      // emit — the fix that stopped 2-arg calls being silently dropped.
      assert.equal(logLevelEnabled({}, "error"), true);
      assert.equal(logLevelEnabled({}, "warning"), true);
      assert.equal(logLevelEnabled({}, "info"), true);
      assert.equal(logLevelEnabled({}, "debug"), false);
      assert.equal(logLevelEnabled({ logLevel: "" }, "error"), true);
      assert.equal(logLevelEnabled({ logLevel: "" }, "debug"), false);
    });
    it("explicit silent logLevel suppresses everything", function () {
      assert.equal(logLevelEnabled({ logLevel: "silent" }, "error"), false);
      assert.equal(logLevelEnabled({ logLevel: "silent" }, "warning"), false);
      assert.equal(logLevelEnabled({ logLevel: "silent" }, "info"), false);
      assert.equal(logLevelEnabled({ logLevel: "silent" }, "debug"), false);
    });
    it("agrees with log(): guarding a debug dump prints iff enabled", async function () {
      // At info level the guard is false, so the expensive message is never
      // built or printed; at debug it prints exactly once.
      const infoCfg = { logLevel: "info" };
      if (logLevelEnabled(infoCfg, "debug")) await log(infoCfg, "debug", "X");
      assert.equal(logged.length, 0);
      const dbgCfg = { logLevel: "debug" };
      if (logLevelEnabled(dbgCfg, "debug")) await log(dbgCfg, "debug", "X");
      assert.match(logged[0], /^\S+ \(DEBUG\) X$/);
    });
  });

  describe("replaceEnvs", function () {
    let prevVal, prevObj;
    beforeEach(function () {
      prevVal = process.env.DD_TEST_VAL;
      prevObj = process.env.DD_TEST_OBJ;
    });
    afterEach(function () {
      if (prevVal === undefined) delete process.env.DD_TEST_VAL;
      else process.env.DD_TEST_VAL = prevVal;
      if (prevObj === undefined) delete process.env.DD_TEST_OBJ;
      else process.env.DD_TEST_OBJ = prevObj;
    });
    it("inserts a value with $& / $$ / $` / $' literally", function () {
      process.env.DD_TEST_VAL = "a$&b$$c$`d$'e";
      assert.equal(replaceEnvs("$DD_TEST_VAL"), "a$&b$$c$`d$'e");
      assert.equal(replaceEnvs("x-$DD_TEST_VAL-y"), "x-a$&b$$c$`d$'e-y");
    });
    it("returns falsy input unchanged", function () {
      assert.equal(replaceEnvs(""), "");
      assert.equal(replaceEnvs(null), null);
      assert.equal(replaceEnvs(undefined), undefined);
    });
    it("returns strings without variables unchanged", function () {
      assert.equal(replaceEnvs("plain text"), "plain text");
    });
    it("substitutes a substring variable", function () {
      process.env.DD_TEST_VAL = "world";
      assert.equal(replaceEnvs("hello $DD_TEST_VAL!"), "hello world!");
    });
    it("does NOT touch a $NAME$ sentinel even when NAME is a set env var", function () {
      // The $KEY$ special-key/device-key vocabulary (dollar on both sides)
      // must survive env substitution. Regression: on Unix $HOME is set, and
      // `$HOME$` used to get rewritten to the home path, breaking the device
      // key. A trailing `$` marks a sentinel, not an env reference.
      // (The describe's afterEach restores DD_TEST_VAL, so no local dance.)
      process.env.DD_TEST_VAL = "/home/runner";
      assert.equal(replaceEnvs("$DD_TEST_VAL$"), "$DD_TEST_VAL$");
      // A bare $NAME reference still substitutes.
      assert.equal(replaceEnvs("$DD_TEST_VAL/x"), "/home/runner/x");
    });
    it("parses a whole-string variable holding a JSON object into an object", function () {
      process.env.DD_TEST_OBJ = JSON.stringify({ k: "v" });
      assert.deepEqual(replaceEnvs("$DD_TEST_OBJ"), { k: "v" });
    });
    it("recurses through nested object values", function () {
      process.env.DD_TEST_VAL = "X";
      const input = { a: "$DD_TEST_VAL", nested: { b: "$DD_TEST_VAL" } };
      const out = replaceEnvs(input);
      assert.equal(out.a, "X");
      assert.equal(out.nested.b, "X");
    });
    it("skips prototype-polluting keys (no Object.prototype mutation)", function () {
      process.env.DD_TEST_VAL = "X";
      // JSON.parse produces __proto__ as an OWN enumerable key, which is what
      // the source guard must skip; assert the prototype is left untouched.
      const malicious = JSON.parse(
        '{"__proto__":{"polluted":true},"a":"$DD_TEST_VAL"}'
      );
      const out = replaceEnvs(malicious);
      assert.equal(out.a, "X");
      assert.equal(Object.prototype.polluted, undefined);
      assert.equal(({}).polluted, undefined);
      // The assertion that actually catches a removed guard: without it,
      // result["__proto__"] = … would set out's OWN [[Prototype]] (so
      // out.polluted === true) while leaving Object.prototype untouched.
      assert.equal(Object.getPrototypeOf(out), Object.prototype);
      assert.equal(out.polluted, undefined);
    });
    it("leaves an undefined env var reference in place", function () {
      assert.equal(replaceEnvs("$DD_DOES_NOT_EXIST_123"), "$DD_DOES_NOT_EXIST_123");
    });
    it("reads only real env vars, never process.env's inherited members", function () {
      // process.env["__proto__"] is an object and process.env["constructor"] a
      // function, so a lookup that isn't own-property-only hands a spec or
      // config a prototype object it could then write through.
      assert.equal(replaceEnvs("$__proto__"), "$__proto__");
      const out = replaceEnvs({ a: "$__proto__", b: "x $constructor" });
      assert.equal(out.a, "$__proto__");
      assert.equal(out.b, "x $constructor");
    });
    it("module-hoisted regex is safe across multiple matches and repeated calls (1.5)", function () {
      // The matcher is now a single module-scoped /g RegExp reused on every
      // string node. `String.prototype.match` with /g does not depend on or
      // leave mutated lastIndex, so multiple matches in one string and repeated
      // calls must all resolve correctly (a shared stateful regex would drop
      // matches on alternate calls).
      const prev = process.env.DD_TEST_VAL;
      process.env.DD_TEST_VAL = "X";
      try {
        // Two references in one string → both replaced in a single call.
        assert.equal(
          replaceEnvs("$DD_TEST_VAL-$DD_TEST_VAL"),
          "X-X"
        );
        // Repeated invocations stay correct (no lastIndex carry-over).
        for (let i = 0; i < 3; i++) {
          assert.equal(replaceEnvs("a $DD_TEST_VAL b"), "a X b");
        }
      } finally {
        // Restore so this mutation can't make later env-sensitive tests
        // order-dependent.
        if (prev === undefined) delete process.env.DD_TEST_VAL;
        else process.env.DD_TEST_VAL = prev;
      }
    });
  });

  describe("timestamp", function () {
    it("produces a filesystem-safe ISO string with ':' and '.' replaced by '-'", function () {
      const ts = timestamp();
      assert.ok(!ts.includes(":"));
      assert.ok(!ts.includes("."));
      assert.match(ts, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/);
    });
  });

  describe("calculateFractionalDifference", function () {
    it("returns 0 for two empty strings", function () {
      assert.equal(calculateFractionalDifference("", ""), 0);
    });
    it("returns 0 for identical strings", function () {
      assert.equal(calculateFractionalDifference("abc", "abc"), 0);
    });
    it("returns 1 for fully different equal-length strings", function () {
      assert.equal(calculateFractionalDifference("abc", "xyz"), 1);
    });
    it("returns a partial fraction for a single-char difference", function () {
      // one substitution over length 3
      assert.ok(Math.abs(calculateFractionalDifference("abc", "abd") - 1 / 3) < 1e-9);
    });
    it("handles one empty string (distance == other length)", function () {
      assert.equal(calculateFractionalDifference("", "abcd"), 1);
      assert.equal(calculateFractionalDifference("abcd", ""), 1);
    });
  });

  describe("serializeBrowserResult", function () {
    it("passes strings through unchanged", function () {
      assert.equal(serializeBrowserResult("hi"), "hi");
    });
    it("stringifies primitives and null preserving special values", function () {
      assert.equal(serializeBrowserResult(null), "null");
      assert.equal(serializeBrowserResult(NaN), "NaN");
      assert.equal(serializeBrowserResult(Infinity), "Infinity");
      assert.equal(serializeBrowserResult(true), "true");
      assert.equal(serializeBrowserResult(42), "42");
    });
    it("JSON-serializes plain objects and arrays", function () {
      assert.equal(serializeBrowserResult({ a: 1 }), '{"a":1}');
      assert.equal(serializeBrowserResult([1, 2]), "[1,2]");
    });
    it("falls back to String() for unserializable structures (circular)", function () {
      const obj = {};
      obj.self = obj;
      // String({}) → "[object Object]"
      assert.equal(serializeBrowserResult(obj), "[object Object]");
    });
  });

  describe("matchesExpectedOutput", function () {
    it("matches a plain substring", function () {
      assert.equal(matchesExpectedOutput("hello world", "lo wo"), true);
      assert.equal(matchesExpectedOutput("hello world", "absent"), false);
    });
    it("matches a /regex/ pattern", function () {
      assert.equal(matchesExpectedOutput("error: 42", "/error:\\s*\\d+/"), true);
      assert.equal(matchesExpectedOutput("nope", "/^\\d+$/"), false);
    });
    it("treats a malformed regex as a non-match instead of throwing", function () {
      assert.equal(matchesExpectedOutput("anything", "/([/"), false);
    });
  });

  describe("inContainer", function () {
    let prevInContainer;
    beforeEach(function () {
      prevInContainer = process.env.IN_CONTAINER;
      delete process.env.IN_CONTAINER;
    });
    afterEach(function () {
      if (prevInContainer === undefined) delete process.env.IN_CONTAINER;
      else process.env.IN_CONTAINER = prevInContainer;
    });
    it("returns true when IN_CONTAINER=true", async function () {
      process.env.IN_CONTAINER = "true";
      assert.equal(await inContainer(), true);
    });
    it("returns false on non-linux without the env flag", async function () {
      sandbox = sinon.createSandbox();
      // Force a non-linux platform so the spawn branch is skipped.
      // IN_CONTAINER is already cleared by beforeEach.
      sandbox.stub(process, "platform").value("win32");
      // process.platform is read-only; if the stub didn't take, skip rather than
      // run the real Linux spawnCommand path and break hermeticity on CI.
      if (process.platform !== "win32") this.skip();
      assert.equal(await inContainer(), false);
    });
  });

  describe("evaluateContextRequirements", function () {
    // Fully-injected deps so nothing touches the real PATH/fs/env.
    const deps = ({ commands = [], files = [], env = {} } = {}) => ({
      commandExists: (cmd) => commands.includes(cmd),
      existsSync: (p) => files.includes(p),
      env,
    });

    it("is met when requires is absent", function () {
      assert.deepEqual(evaluateContextRequirements({ requires: undefined }), {
        met: true,
        missing: [],
      });
      assert.deepEqual(evaluateContextRequirements({ requires: null }), {
        met: true,
        missing: [],
      });
    });

    it("treats a string as a required command", function () {
      const ok = evaluateContextRequirements({
        requires: "node",
        deps: deps({ commands: ["node"] }),
      });
      assert.deepEqual(ok, { met: true, missing: [] });

      const miss = evaluateContextRequirements({
        requires: "definitely-not-a-command",
        deps: deps(),
      });
      assert.equal(miss.met, false);
      assert.equal(miss.missing.length, 1);
      assert.match(miss.missing[0], /command/);
      assert.match(miss.missing[0], /definitely-not-a-command/);
    });

    it("ANDs an array of required commands", function () {
      const result = evaluateContextRequirements({
        requires: ["node", "ffmpeg"],
        deps: deps({ commands: ["node"] }),
      });
      assert.equal(result.met, false);
      assert.equal(result.missing.length, 1);
      assert.match(result.missing[0], /ffmpeg/);
    });

    it("checks commands, files, and env in the object form", function () {
      const result = evaluateContextRequirements({
        requires: {
          commands: ["adb"],
          files: ["/opt/app.toml"],
          env: ["API_TOKEN"],
        },
        deps: deps({
          commands: ["adb"],
          files: ["/opt/app.toml"],
          env: { API_TOKEN: "secret" },
        }),
      });
      assert.deepEqual(result, { met: true, missing: [] });
    });

    it("reports every unmet requirement, not just the first", function () {
      const result = evaluateContextRequirements({
        requires: { commands: ["adb"], files: ["/nope"], env: ["MISSING"] },
        deps: deps(),
      });
      assert.equal(result.met, false);
      assert.equal(result.missing.length, 3);
      assert.match(result.missing[0], /adb/);
      assert.match(result.missing[1], /\/nope/);
      assert.match(result.missing[2], /MISSING/);
    });

    it("treats an empty env var value as unmet", function () {
      const result = evaluateContextRequirements({
        requires: { env: ["EMPTY"] },
        deps: deps({ env: { EMPTY: "" } }),
      });
      assert.equal(result.met, false);
      assert.match(result.missing[0], /EMPTY/);
    });

    it("matches env var names case-insensitively on Windows", function () {
      // Windows env vars are case-insensitive and may surface as mixed case
      // (e.g. `Path`). `requires.env: ["PATH"]` must be met when the injected
      // env only holds `Path`, mirroring commandOnPath's PATH/Path handling.
      const win = evaluateContextRequirements({
        requires: { env: ["PATH"] },
        deps: {
          commandExists: () => true,
          existsSync: () => true,
          env: { Path: "C:\\Windows" },
          platform: "win32",
        },
      });
      assert.deepEqual(win, { met: true, missing: [] });

      // A case-insensitive match to an empty value is still unmet.
      const winEmpty = evaluateContextRequirements({
        requires: { env: ["PATH"] },
        deps: {
          commandExists: () => true,
          existsSync: () => true,
          env: { Path: "" },
          platform: "win32",
        },
      });
      assert.equal(winEmpty.met, false);
    });

    it("keeps env var matching case-sensitive off Windows", function () {
      const result = evaluateContextRequirements({
        requires: { env: ["PATH"] },
        deps: {
          commandExists: () => true,
          existsSync: () => true,
          env: { Path: "/usr/bin" },
          platform: "linux",
        },
      });
      assert.equal(result.met, false);
      assert.match(result.missing[0], /PATH/);
    });

    it("expands $VAR in file entries against the injected env", function () {
      const seen = [];
      const result = evaluateContextRequirements({
        requires: { files: ["$CONFIG_DIR/app.toml"] },
        deps: {
          commandExists: () => true,
          existsSync: (p) => {
            seen.push(p);
            return p === "/etc/myapp/app.toml";
          },
          env: { CONFIG_DIR: "/etc/myapp" },
        },
      });
      assert.deepEqual(seen, ["/etc/myapp/app.toml"]);
      assert.equal(result.met, true);
    });

    it("falls back $HOME to USERPROFILE when HOME is unset", function () {
      const seen = [];
      evaluateContextRequirements({
        requires: { files: ["$HOME/app.toml"] },
        deps: {
          commandExists: () => true,
          existsSync: (p) => {
            seen.push(p);
            return true;
          },
          env: { USERPROFILE: "C:\\Users\\tester" },
        },
      });
      assert.deepEqual(seen, ["C:\\Users\\tester/app.toml"]);
    });

    it("leaves an unexpandable $VAR literal (so the file check fails loudly)", function () {
      const seen = [];
      const result = evaluateContextRequirements({
        requires: { files: ["$NOT_SET/app.toml"] },
        deps: {
          commandExists: () => true,
          existsSync: (p) => {
            seen.push(p);
            return false;
          },
          env: {},
        },
      });
      assert.deepEqual(seen, ["$NOT_SET/app.toml"]);
      assert.equal(result.met, false);
    });

    it("drops whitespace-only and non-string entries (defense-in-depth)", function () {
      const result = evaluateContextRequirements({
        requires: { commands: ["  ", 42], env: [""] },
        deps: deps(),
      });
      assert.deepEqual(result, { met: true, missing: [] });
    });

    it("resolves a real command on the PATH with default deps", function () {
      // `node` is running this test, so it must be resolvable on the PATH.
      const ok = evaluateContextRequirements({ requires: "node" });
      assert.deepEqual(ok, { met: true, missing: [] });
      const miss = evaluateContextRequirements({
        requires: "doc-detective-no-such-binary-xyz",
      });
      assert.equal(miss.met, false);
    });
  });

  describe("findFreePort", function () {
    it("resolves an ephemeral loopback port that is then released (rebindable)", async function () {
      const port = await findFreePort();
      assert.equal(typeof port, "number");
      assert.ok(port > 0 && port < 65536);
      // Prove the port was actually released: we can bind it ourselves.
      const { createServer } = await import("node:net");
      await new Promise((resolve, reject) => {
        const server = createServer();
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => server.close(() => resolve()));
      });
    });
  });

  describe("isRetryableSessionError", function () {
    // The abort message webdriverio's fetch produces when POST /session
    // exceeds connectionRetryTimeout (observed verbatim in CI).
    const TIMEOUT_ABORT =
      'WebDriverError: The operation was aborted due to timeout when running "http://127.0.0.1:49216/session" with method "POST"';

    it("keeps the existing transient patterns retryable at any ceiling", function () {
      for (const message of [
        "connect ECONNREFUSED 127.0.0.1:4723",
        // The concurrent-chromedriver collision on the fixed default port
        // (9515) that ADR 01039 fixes: the browser driver must retry this the
        // same way the Appium path does.
        "connect ECONNREFUSED 127.0.0.1:9515",
        'WebDriverError: Could not proxy command to the remote server. Original error: connect ECONNREFUSED 127.0.0.1:9515 when running "execute/sync" with method "POST"',
        "read ECONNRESET",
        "socket hang up",
        "unknown error: could not proxy command to the remote browser",
        "unknown error: Chrome failed to start: crashed during startup",
        "unknown error: cannot connect to chrome at 127.0.0.1:9222",
        "unknown error: DevToolsActivePort file doesn't exist",
        "session not created: This version of ChromeDriver only supports...",
        // The concurrent-geckodriver startup crash that ADR 01041 fixes: several
        // Firefox sessions launching at once starve a 2-core runner and one
        // geckodriver child dies right after POST /session, so the next command
        // can't be proxied. This is the Gecko analog of Chrome's "crashed during
        // startup" and must retry the same way (observed verbatim in CI).
        "WebDriverError: 'GET /session/54907282-d714-43cf-971b-e387db5a3810/window' cannot be proxied to Gecko Driver server because its process is not running (probably crashed). Check the Appium log for more details when running \"window\" with method \"GET\"",
        "cannot be proxied to Gecko Driver server because its process is not running (probably crashed)",
      ]) {
        assert.equal(isRetryableSessionError(message, 0), true, message);
        assert.equal(isRetryableSessionError(message, 120000), true, message);
        assert.equal(isRetryableSessionError(message, 900000), true, message);
      }
    });

    it("treats mid-run session-death markers as retryable (for context retry)", function () {
      // When a session dies mid-run, a later command — or the context-retry
      // health-probe (getPageSource) — hits the dead session and surfaces one of
      // these. The `retries` policy keys on this classification to re-provision a
      // fresh session instead of accepting the spurious FAIL. These can't occur
      // before a session exists, so adding them is inert for driverStart's
      // creation-retry path.
      for (const message of [
        "invalid session id: Tried to run command without establishing a connection",
        "WebDriverError: invalid session id",
        "no such session",
        "unknown error: session deleted because of page crash",
        "chrome not reachable",
      ]) {
        assert.equal(isRetryableSessionError(message, 0), true, message);
        assert.equal(isRetryableSessionError(message, 900000), true, message);
      }
    });

    it("retries a session-creation timeout abort only when a slow-startup ceiling was declared", function () {
      // Native sessions (XCUITest/Mac2) declare wdaLaunchTimeout etc., which
      // raises the ceiling past the 2-minute default: the server-side WDA
      // build keeps running after the client abort, so a retry binds quickly.
      assert.equal(isRetryableSessionError(TIMEOUT_ABORT, 900000), true);
      assert.equal(isRetryableSessionError(TIMEOUT_ABORT, 120001), true);
    });

    it("keeps the timeout abort fatal for default-ceiling (browser) sessions", function () {
      assert.equal(isRetryableSessionError(TIMEOUT_ABORT, 120000), false);
      assert.equal(isRetryableSessionError(TIMEOUT_ABORT, 0), false);
      assert.equal(isRetryableSessionError(TIMEOUT_ABORT, undefined), false);
    });

    it("treats anything else as a real session-creation failure", function () {
      for (const message of [
        "invalid argument: unrecognized capability: appium:nope",
        "An unknown server-side error occurred while processing the command",
        "",
      ]) {
        assert.equal(isRetryableSessionError(message, 900000), false, message);
      }
      assert.equal(isRetryableSessionError(undefined, 900000), false);
    });
  });

  describe("isSessionAlive", function () {
    it("returns true when the session-scoped probe resolves", async function () {
      const driver = { getPageSource: async () => "<html></html>" };
      assert.equal(await isSessionAlive(driver), true);
    });
    it("returns false when the probe throws a classified session-death error", async function () {
      for (const msg of [
        "invalid session id",
        "no such session",
        "connect ECONNREFUSED 127.0.0.1:9515",
        "chrome not reachable",
        "unknown error: session deleted because of page crash",
      ]) {
        const driver = {
          getPageSource: async () => {
            throw new Error(msg);
          },
        };
        assert.equal(await isSessionAlive(driver), false, msg);
      }
    });
    it("assumes alive (true) when the probe throws a non-session error", async function () {
      // A live session that legitimately failed a step must not be retried, so a
      // non-session probe error is treated as alive.
      const driver = {
        getPageSource: async () => {
          throw new Error("some unrelated transient blip");
        },
      };
      assert.equal(await isSessionAlive(driver), true);
    });
    it("returns false for a null/undefined driver", async function () {
      assert.equal(await isSessionAlive(null), false);
      assert.equal(await isSessionAlive(undefined), false);
    });
    it("treats a wedged (never-resolving) probe as alive within the probe timeout", async function () {
      // A wedged session (socket open, no response): getPageSource never
      // settles. The bounded probe must return within probeTimeoutMs and treat
      // it as alive (conservative — never retry a real failure on a slow probe),
      // rather than hang for the transport timeout.
      const driver = { getPageSource: () => new Promise(() => {}) };
      const start = Date.now();
      const alive = await isSessionAlive(driver, 100);
      assert.equal(alive, true);
      assert.ok(Date.now() - start < 2000, "probe should return promptly, not hang");
    });
  });

  describe("isPageBroken", function () {
    const brokenDriver = (url) => ({ getUrl: async () => url });
    it("returns true for a browser crash/error page", async function () {
      for (const url of [
        "chrome-error://chromewebdata/",
        "about:neterror?e=dnsNotFound&u=http%3A//x",
        "about:certerror?e=nssBadCert",
      ]) {
        assert.equal(await isPageBroken(brokenDriver(url)), true, url);
      }
    });
    it("returns false for a normal page (a real assertion failure must not retry)", async function () {
      for (const url of [
        "http://localhost:8092/enhanced-elements.html",
        "https://example.com/",
      ]) {
        assert.equal(await isPageBroken(brokenDriver(url)), false, url);
      }
    });
    it("does NOT treat about:blank as broken (a test may legitimately be there)", async function () {
      assert.equal(await isPageBroken(brokenDriver("about:blank")), false);
    });
    it("returns false for an app/mobile session with no getUrl, or when getUrl throws", async function () {
      assert.equal(await isPageBroken({}), false);
      assert.equal(await isPageBroken(null), false);
      assert.equal(
        await isPageBroken({ getUrl: async () => { throw new Error("invalid session id"); } }),
        false
      );
    });
    it("does NOT treat the initial blank document as broken (isPageUnnavigated owns that)", async function () {
      // Keeps the two predicates disjoint: `data:,` is a never-navigated page,
      // not a crashed one, and they carry different diagnostics.
      assert.equal(await isPageBroken(brokenDriver("data:,")), false);
    });
  });

  describe("isPageUnnavigated", function () {
    // Chromium parks a brand-new session on `data:,` until the first
    // navigation. A context that FAILs while still there never got started —
    // see adrs/01084-retry-unnavigated-context.md.
    const at = (url) => ({ getUrl: async () => url });

    it("returns true for Chromium's initial blank document", async function () {
      assert.equal(await isPageUnnavigated(at("data:,")), true);
      assert.equal(await isPageUnnavigated(at("data:")), true);
    });

    it("does NOT treat about:blank as unnavigated (a test may legitimately be there)", async function () {
      // Mirrors the isPageBroken contract: about:blank is a reachable, valid
      // target, so a genuine element-not-found there must still FAIL.
      assert.equal(await isPageUnnavigated(at("about:blank")), false);
    });

    it("does NOT treat a real data: URL as unnavigated", async function () {
      // Only the EMPTY data URL is the initial document; a data: page with
      // content is a deliberate navigation target.
      assert.equal(
        await isPageUnnavigated(at("data:text/html,<h1>hello</h1>")),
        false
      );
      assert.equal(await isPageUnnavigated(at("data:,notempty")), false);
    });

    it("returns false for a normal page (a real assertion failure must not retry)", async function () {
      for (const url of [
        "http://localhost:8092/enhanced-elements.html",
        "https://example.com/",
      ]) {
        assert.equal(await isPageUnnavigated(at(url)), false, url);
      }
    });

    it("returns false for an app/mobile session with no getUrl, or when getUrl throws", async function () {
      assert.equal(await isPageUnnavigated({}), false);
      assert.equal(await isPageUnnavigated(null), false);
      assert.equal(
        await isPageUnnavigated({
          getUrl: async () => {
            throw new Error("invalid session id");
          },
        }),
        false
      );
    });
  });

  describe("issueNavigation / probeStuckOnBlankDocument", function () {
    // The two halves of the ADR 01088 verify-left-the-blank-document guard,
    // factored out of goTo so getRunner can reuse them (ADR 01102).
    //
    // `session` is the sequence of URLs the browser reports after each
    // successive `url()` call, so a fake can act out "parked, then recovered"
    // and "parked, stayed parked" without a real driver.
    const fakeDriver = (session) => {
      const calls = [];
      let index = -1;
      return {
        calls,
        async url(target) {
          calls.push(target);
          index += 1;
        },
        async getUrl() {
          return session[Math.min(Math.max(index, 0), session.length - 1)];
        },
      };
    };

    it("issues the navigation once when the page actually loaded", async function () {
      const driver = fakeDriver(["http://localhost:8092/index.html"]);
      assert.equal(
        await issueNavigation(driver, "http://localhost:8092/index.html"),
        false
      );
      assert.deepEqual(driver.calls, ["http://localhost:8092/index.html"]);
    });

    it("re-issues the navigation when the browser is still on data:,", async function () {
      const driver = fakeDriver(["data:,", "http://localhost:8092/index.html"]);
      assert.equal(
        await issueNavigation(driver, "http://localhost:8092/index.html"),
        true
      );
      assert.deepEqual(driver.calls, [
        "http://localhost:8092/index.html",
        "http://localhost:8092/index.html",
      ]);
    });

    it("probes nothing when no retry fired", async function () {
      // The healthy path must not pay an extra round trip: a first attempt
      // that landed on a real page proves nothing by being re-read.
      let probed = false;
      const driver = {
        async getUrl() {
          probed = true;
          return "data:,";
        },
      };
      assert.equal(await probeStuckOnBlankDocument(driver, false), null);
      assert.equal(probed, false);
    });

    it("reports the blank document the browser is stuck on", async function () {
      assert.equal(
        await probeStuckOnBlankDocument({ getUrl: async () => " data:, " }, true),
        "data:,"
      );
    });

    it("reports null once the retried navigation took", async function () {
      assert.equal(
        await probeStuckOnBlankDocument(
          { getUrl: async () => "http://localhost:8092/index.html" },
          true
        ),
        null
      );
    });

    it("treats an unreadable URL as not stuck", async function () {
      // Matches isPageUnnavigated's own swallow: a thrown getUrl is evidence
      // of a dead session, which other probes own, not of a blank page.
      assert.equal(
        await probeStuckOnBlankDocument(
          {
            getUrl: async () => {
              throw new Error("invalid session id");
            },
          },
          true
        ),
        null
      );
    });
  });

  describe("guardBlankDocumentNavigation", function () {
    // getRunner hands callers a raw WebdriverIO session, so `runner.url(...)`
    // never passed through goTo's guard. This wraps it (ADR 01102).
    const fakeRunner = (session) => {
      const calls = [];
      let index = -1;
      const runner = {
        calls,
        async url(target) {
          calls.push(target);
          index += 1;
          return "navigated";
        },
        async getUrl() {
          return session[Math.min(Math.max(index, 0), session.length - 1)];
        },
        overwriteCommand(name, wrapper) {
          const original = runner[name].bind(runner);
          runner[name] = (...args) => wrapper.call(runner, original, ...args);
        },
      };
      return runner;
    };

    it("leaves a healthy navigation at one url() call", async function () {
      const runner = fakeRunner(["http://localhost:8092/index.html"]);
      guardBlankDocumentNavigation(runner, {});
      assert.equal(
        await runner.url("http://localhost:8092/index.html"),
        "navigated"
      );
      assert.deepEqual(runner.calls, ["http://localhost:8092/index.html"]);
    });

    it("recovers a navigation that parked on the blank document", async function () {
      const runner = fakeRunner(["data:,", "http://localhost:8092/index.html"]);
      guardBlankDocumentNavigation(runner, {});
      await runner.url("http://localhost:8092/index.html");
      assert.deepEqual(runner.calls, [
        "http://localhost:8092/index.html",
        "http://localhost:8092/index.html",
      ]);
    });

    it("throws naming the blank document when the navigation never takes", async function () {
      // The failure mode this guard exists for: without it the session stays
      // on data:, and the caller's next getTitle() returns "" with nothing
      // pointing at the navigation.
      const runner = fakeRunner(["data:,", "data:,"]);
      guardBlankDocumentNavigation(runner, {});
      await assert.rejects(
        () => runner.url("http://localhost:8092/index.html?token=secret"),
        (error) => {
          assert.match(error.message, /never left its initial blank document/);
          assert.match(error.message, /data:,/);
          assert.match(error.message, /localhost:8092\/index\.html/);
          // Query strings can carry tokens; step descriptions and logs are
          // shared artifacts, so the reported URL is redacted.
          assert.ok(
            !error.message.includes("secret"),
            `query string must be redacted, got: ${error.message}`
          );
          return true;
        }
      );
    });

    it("keeps basic-auth credentials out of the warning and the error", async function () {
      // Both diagnostics print the target, and the warning fires at the default
      // log level, so a credentialed URL would publish its password to anyone
      // reading the output or the CI log.
      const runner = fakeRunner(["data:,", "data:,"]);
      guardBlankDocumentNavigation(runner, {});
      const written = [];
      const originalLog = console.log;
      console.error = console.log = (...args) => written.push(args.join(" "));
      try {
        await assert.rejects(
          () => runner.url("https://admin:hunter2@localhost:8092/index.html"),
          (error) => {
            assert.match(error.message, /never left its initial blank document/);
            assert.ok(
              !error.message.includes("hunter2"),
              `error must redact credentials, got: ${error.message}`
            );
            return true;
          }
        );
      } finally {
        console.log = originalLog;
        console.error = originalConsoleError;
      }
      const warning = written.join("\n");
      assert.match(warning, /still on its initial blank document/);
      assert.ok(
        !warning.includes("hunter2"),
        `warning must redact credentials, got: ${warning}`
      );
    });

    it("passes a deliberate blank-document target straight through", async function () {
      // Asking for data:, itself would otherwise read as stuck forever.
      const runner = fakeRunner(["data:,"]);
      guardBlankDocumentNavigation(runner, {});
      await runner.url("data:,");
      assert.deepEqual(runner.calls, ["data:,"]);
    });

    it("passes a non-string target through to WebdriverIO's own validation", async function () {
      const runner = fakeRunner(["data:,"]);
      guardBlankDocumentNavigation(runner, {});
      await runner.url(undefined);
      await runner.url("");
      assert.deepEqual(runner.calls, [undefined, ""]);
    });

    it("is a no-op on a runner with no overwriteCommand", async function () {
      const runner = { url: async () => "navigated" };
      guardBlankDocumentNavigation(runner, {});
      assert.equal(await runner.url("http://localhost:8092/index.html"), "navigated");
    });
  });

  describe("classifyContextRetry", function () {
    // The retry DECISION, composed from the three probes. Covers the rules the
    // probes themselves can't express: which sessions each check applies to,
    // and the precedence between them (ADR 01084).
    const alive = (url) => ({
      getPageSource: async () => "<html></html>",
      getUrl: async () => url,
    });
    const dead = () => ({
      getPageSource: async () => {
        throw new Error("invalid session id");
      },
    });
    const REAL = "http://localhost:8092/enhanced-elements.html";

    it("returns null when every session is alive on a real page", async function () {
      assert.equal(await classifyContextRetry([alive(REAL), alive(REAL)]), null);
    });

    it("returns null for no sessions at all", async function () {
      assert.equal(await classifyContextRetry([]), null);
    });

    it("reports a dead session anywhere in the context", async function () {
      assert.equal(await classifyContextRetry([alive(REAL), dead()]), "session-died");
      assert.equal(await classifyContextRetry([dead(), alive(REAL)]), "session-died");
    });

    it("reports a browser error page anywhere in the context", async function () {
      assert.equal(
        await classifyContextRetry([alive(REAL), alive("chrome-error://chromewebdata/")]),
        "page-broken"
      );
    });

    it("reports an unnavigated PRIMARY session", async function () {
      assert.equal(await classifyContextRetry([alive("data:,")]), "unnavigated");
      assert.equal(await classifyContextRetry([alive("data:,"), alive(REAL)]), "unnavigated");
    });

    it("does NOT retry when only a SECONDARY session is unnavigated", async function () {
      // The rule that keeps this from firing on a `goTo newTab` surface the
      // test deliberately never navigated: the real assertion failed on the
      // primary page, so the context must FAIL rather than retry.
      assert.equal(await classifyContextRetry([alive(REAL), alive("data:,")]), null);
    });

    it("does NOT retry an unnavigated primary when the context never navigated", async function () {
      // A context with no goTo (say, process-surface steps only) legitimately
      // leaves its browser on `data:,`, so its FAIL is real and must stand
      // (ADR 01119). Broken sessions still retry regardless.
      assert.equal(await classifyContextRetry([alive("data:,")], { navigated: false }), null);
      assert.equal(
        await classifyContextRetry([dead()], { navigated: false }),
        "session-died"
      );
      assert.equal(
        await classifyContextRetry([alive("data:,")], { navigated: true }),
        "unnavigated"
      );
    });

    it("retries a primary still on `about:blank` when no goTo targeted it", async function () {
      // A Chrome session with a BiDi socket (ADR 01219) starts on about:blank,
      // not `data:,`. A goTo that never left it, like a navigation Chrome left
      // paused under a request mock, retries on a fresh session (ADR 01233).
      assert.equal(
        await classifyContextRetry([alive("about:blank")], { aboutBlankIsInitial: true }),
        "unnavigated"
      );
      // A context that navigated to about:blank on purpose keeps its FAIL.
      assert.equal(await classifyContextRetry([alive("about:blank")]), null);
      assert.equal(
        await classifyContextRetry([alive("about:blank")], {
          navigated: false,
          aboutBlankIsInitial: true,
        }),
        null
      );
    });

    it("does NOT retry a primary on `data:,` when a goTo targeted it (ADR 01314)", async function () {
      // `{"goTo": "data:,"}` then a genuinely failing step leaves the tab on
      // `data:,` on purpose, so the FAIL must stand rather than rerun.
      const onPurpose = { state: { blankTargets: new Set(["tab-0"]) }, getWindowHandle: async () => "tab-0" };
      assert.equal(await classifyContextRetry([{ ...alive("data:,"), ...onPurpose }]), null);
      // Only the tab it's on counts, not another one that was left blank.
      assert.equal(
        await classifyContextRetry([{ ...alive("data:,"), ...onPurpose, getWindowHandle: async () => "tab-1" }]),
        "unnavigated"
      );
      // Only the primary's own goTo counts, not one on another session.
      assert.equal(
        await classifyContextRetry([alive("data:,"), { ...alive("data:,"), ...onPurpose }]),
        "unnavigated"
      );
      // Broken sessions still retry.
      assert.equal(await classifyContextRetry([{ ...dead(), ...onPurpose }]), "session-died");
    });

    it("retries a session whose navigation timed out without probing it", async function () {
      // A goTo whose navigation outlived its `timeout` marks the session
      // (ADR 01252). Its probes would queue behind the stuck navigate command,
      // so they must not run.
      const hangs = () => new Promise(() => {});
      const stalled = { state: { navigationTimedOut: true }, getPageSource: hangs, getUrl: hangs };
      assert.equal(await classifyContextRetry([stalled]), "navigation-timed-out");
      assert.equal(await classifyContextRetry([alive(REAL), stalled]), "navigation-timed-out");
    });

    it("reads a goTo step's target, normalized, unless the step was skipped", function () {
      // Read from the unmasked step report, so a target that equals a secret
      // value still reads as `about:blank`.
      assert.equal(goToTargetOf({ goTo: { url: " About:Blank " }, result: "FAIL" }), "about:blank");
      assert.equal(goToTargetOf({ goTo: "http://localhost:8092/", result: "PASS" }), "http://localhost:8092/");
      assert.equal(goToTargetOf({ goTo: "about:blank", result: "SKIPPED" }), null);
      assert.equal(goToTargetOf({ find: "x", result: "PASS" }), null);
    });

    it("prefers a dead session over an unnavigated primary", async function () {
      // A dead session is the stronger, more actionable signal; both retry, but
      // only one of them is worth logging as 'never navigated'.
      assert.equal(await classifyContextRetry([dead(), alive("data:,")]), "session-died");
    });
  });

  describe("isTransientProcessInitError", function () {
    // The two Windows NTSTATUS init/console crashes a fresh spawn recovers from,
    // as they appear in waitForReady's early-exit rejection.
    const DLL_INIT_FAILED =
      "Process exited before becoming ready (exit code -1073741502)."; // 0xC0000142
    const CONTROL_C_EXIT =
      "Process exited before becoming ready (exit code -1073741510)."; // 0xC000013A (observed in CI)

    it("flags the transient win32 init exit codes on win32", function () {
      assert.equal(isTransientProcessInitError(DLL_INIT_FAILED, "win32"), true);
      assert.equal(isTransientProcessInitError(CONTROL_C_EXIT, "win32"), true);
    });

    it("does not flag the same codes off win32 (NTSTATUS is Windows-only)", function () {
      assert.equal(isTransientProcessInitError(DLL_INIT_FAILED, "linux"), false);
      assert.equal(isTransientProcessInitError(CONTROL_C_EXIT, "darwin"), false);
    });

    it("does not flag ordinary exit codes or a readiness timeout", function () {
      assert.equal(
        isTransientProcessInitError(
          "Process exited before becoming ready (exit code 1).",
          "win32"
        ),
        false
      );
      assert.equal(
        isTransientProcessInitError(
          "Process exited before becoming ready (exit code 0).",
          "win32"
        ),
        false
      );
      // A stuck process that never exits reports a probe timeout, not an exit
      // code — not retryable (a fresh spawn would just hang again).
      assert.equal(
        isTransientProcessInitError("Port 8080 did not open in time.", "win32"),
        false
      );
    });

    it("is safe on empty / undefined messages", function () {
      assert.equal(isTransientProcessInitError("", "win32"), false);
      assert.equal(isTransientProcessInitError(undefined, "win32"), false);
    });
  });

  // The device-web post-navigation settle's budget arithmetic (goTo). Pure, so
  // the `settleCeiling > 0` guard is proven here deterministically instead of
  // racing wall-clock timing through the runner.
  describe("computeSettleCeiling", function () {
    it("returns the remaining budget when under the 3s cap", function () {
      assert.equal(computeSettleCeiling(2500, 1000), 1500);
      assert.equal(computeSettleCeiling(500, 100), 400);
      assert.equal(computeSettleCeiling(3000, 100), 2900);
    });

    it("caps at 3000ms no matter how much budget remains", function () {
      assert.equal(computeSettleCeiling(30000, 0), 3000);
      assert.equal(computeSettleCeiling(10000, 5000), 3000);
      assert.equal(computeSettleCeiling(4000, 1000), 3000); // 3000 remaining == cap boundary
    });

    it("floors at 0 when the budget is spent (the guard then skips the settle)", function () {
      assert.equal(computeSettleCeiling(50, 50), 0); // exactly spent
      assert.equal(computeSettleCeiling(50, 120), 0); // overspent -> not negative
      assert.equal(computeSettleCeiling(1, 1_000_000), 0);
    });
  });
});
