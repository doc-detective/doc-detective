// The inspector's JSON-lines transport (ADR 01271).
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";

let runStdio;

// A session that echoes ops, slower for early requests so order is tested.
function fakeSession() {
  const calls = [];
  return {
    calls,
    handle: async (request) => {
      calls.push(request.op);
      if (request.op === "slow") await new Promise((r) => setTimeout(r, 30));
      if (request.op === "close") return { ok: true, result: {} };
      if (request.op === "bad") return { ok: false, message: "Couldn't do it." };
      return { ok: true, result: { op: request.op } };
    },
  };
}

async function exchange(lines, { end = true } = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  let out = "";
  output.on("data", (c) => (out += c));
  const session = fakeSession();
  const done = runStdio({ session, input, output });
  input.write(lines.join("\n") + "\n");
  if (end) input.end();
  await done;
  return { lines: out.trim().split("\n").map((l) => JSON.parse(l)), session };
}

describe("inspect stdio", function () {
  before(async function () {
    ({ runStdio } = await import("../dist/recorder/inspect/stdio.js"));
  });

  it("says ready first, then answers each request in order", async function () {
    const { lines } = await exchange(['{"id":1,"op":"slow"}', '{"id":2,"op":"tree"}', '{"id":3,"op":"bad"}']);
    assert.deepEqual(lines, [
      { event: "ready" },
      { id: 1, ok: true, result: { op: "slow" } },
      { id: 2, ok: true, result: { op: "tree" } },
      { id: 3, ok: false, message: "Couldn't do it." },
      // End of input closes the session.
    ]);
  });

  it("answers a line that isn't JSON with a null id, and skips blank lines", async function () {
    const { lines } = await exchange(["{nope", "", '{"id":"a","op":"steps"}']);
    assert.deepEqual(lines.slice(1), [
      { id: null, ok: false, message: "Couldn't read the request: it isn't JSON." },
      { id: "a", ok: true, result: { op: "steps" } },
    ]);
  });

  it("ignores a byte order mark before the first request, as Windows PowerShell pipes add", async function () {
    const { lines } = await exchange(['﻿{"id":1,"op":"tree"}', '{"id":2,"op":"steps"}']);
    assert.deepEqual(lines.slice(1), [
      { id: 1, ok: true, result: { op: "tree" } },
      { id: 2, ok: true, result: { op: "steps" } },
    ]);
  });

  it("lists the session's tests in `ready` (ADR 01284)", async function () {
    const input = new PassThrough();
    const output = new PassThrough();
    let out = "";
    output.on("data", (c) => (out += c));
    const session = { ...fakeSession(), ready: () => ({ tests: [{ testId: "cart", steps: 5 }], test: "cart" }) };
    input.end();
    await runStdio({ session, input, output });
    assert.deepEqual(JSON.parse(out.split("\n")[0]), { event: "ready", tests: [{ testId: "cart", steps: 5 }], test: "cart" });
  });

  it("closes the session at end of input", async function () {
    const { session } = await exchange(['{"id":1,"op":"tree"}']);
    assert.deepEqual(session.calls, ["tree", "close"]);
  });

  it("stops at a `close` request, ignoring what follows", async function () {
    const { lines, session } = await exchange(['{"id":1,"op":"close"}', '{"id":2,"op":"tree"}'], { end: false });
    assert.deepEqual(lines, [{ event: "ready" }, { id: 1, ok: true, result: {} }]);
    assert.deepEqual(session.calls, ["close"]);
  });
});
