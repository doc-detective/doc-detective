// The upload action (ADR 01254) against a fake driver: each message, the files
// it sends, and how its paths resolve. Real browsers run in
// test/core-artifacts/interactions/upload.spec.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { upload } from "../dist/core/tests/upload.js";
import { typeKeys } from "../dist/core/tests/typeKeys.js";
import { resolvePaths } from "../dist/core/files.js";

// A page whose `#avatar` finds `element`. The element is a plain object with the
// DOM properties the page scripts read, so those scripts run on it as they would
// in a browser.
function fakeDriver(element, { addValue, click, ...driver } = {}) {
  const sent = [];
  const wrap = (node) => ({
    node,
    addValue: addValue ?? (async (value) => sent.push(value)),
    click: click ?? (async () => {}),
  });
  return {
    sent,
    $$: async (selector) => (selector === "#avatar" && element ? [wrap(element)] : []),
    $: async (node) => wrap(node),
    execute: async (script, target, ...args) => script(target?.node ?? target, ...args),
    ...driver,
  };
}
const input = (extra) => ({ localName: "input", type: "file", multiple: false, value: "old", closest: () => null, ...extra });
const textInput = () => input({ type: "text" });

describe("upload", function () {
  let dir, a, b;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-upload-"));
    a = path.join(dir, "a.png");
    b = path.join(dir, "b.png");
    fs.writeFileSync(a, "a");
    fs.writeFileSync(b, "b");
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const run = (driver, fields, extra) =>
    upload({ config: {}, step: { upload: { selector: "#avatar", timeout: 0, ...fields } }, driver, ...extra });

  it("sets one file", async function () {
    const driver = fakeDriver(input());
    const result = await run(driver, { path: a });
    assert.equal(result.status, "PASS", result.description);
    assert.equal(result.description, `Uploaded \`${a}\`.`);
    assert.deepEqual(result.outputs, { found: true, files: [a] });
    assert.deepEqual(driver.sent, [a]);
    assert.equal(result.assertions.length, 1);
  });

  it("sets several files in order, in place of the ones already there", async function () {
    const element = input({ multiple: true });
    const driver = fakeDriver(element);
    const result = await run(driver, { path: [b, a] });
    assert.equal(result.description, "Uploaded 2 files.");
    assert.deepEqual(result.outputs.files, [b, a]);
    assert.deepEqual(driver.sent, [`${b}\n${a}`]);
    assert.equal(element.value, "");
  });

  it("finds the input through its label, or through text inside the label", async function () {
    const control = input();
    const label = { localName: "label", control };
    for (const element of [
      { ...label, closest: () => label },
      { localName: "span", closest: () => label },
    ]) {
      const driver = fakeDriver(element);
      const result = await run(driver, { path: a });
      assert.equal(result.status, "PASS", result.description);
      assert.deepEqual(driver.sent, [a]);
    }
  });

  for (const [name, element, fields, message] of [
    ["a missing file", input(), () => ({ path: path.join(dir, "no.png") }), () => `Couldn't upload \`${path.join(dir, "no.png")}\`: the file doesn't exist.`],
    ["a missing file in a list", input({ multiple: true }), () => ({ path: [a, path.join(dir, "no.png")] }), () => `Couldn't upload \`${path.join(dir, "no.png")}\`: the file doesn't exist.`],
    ["a folder", input(), () => ({ path: dir }), () => `Couldn't upload \`${dir}\`: it's a folder.`],
    ["a text input", textInput(), () => ({ path: a }), () => "Couldn't upload: the element isn't a file input. Set `selector` to the `<input type=\"file\">`."],
    ["several files for a single-file input", input(), () => ({ path: [a, b] }), () => "Couldn't upload 2 files: the file input accepts one. Set `path` to one file."],
  ]) {
    it(`fails for ${name}, and sends nothing`, async function () {
      const driver = fakeDriver(element);
      const result = await run(driver, fields());
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, message());
      assert.deepEqual(driver.sent, []);
    });
  }

  it("fails for a file it can't check, and sends nothing", async function () {
    const driver = fakeDriver(input());
    const { statSync } = fs;
    fs.statSync = () => {
      throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    };
    let result;
    try {
      result = await run(driver, { path: a });
    } finally {
      fs.statSync = statSync;
    }
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, `Couldn't upload \`${a}\`: the file can't be read.`);
    assert.deepEqual(driver.sent, []);
  });

  it("fails when no element matches", async function () {
    const result = await run(fakeDriver(null), { path: a });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /^Couldn't find an element/);
    assert.equal(result.outputs.found, false);
  });

  it("names the browser's reason on one line when it rejects the file", async function () {
    const addValue = async () => {
      throw new Error("invalid argument: nope\n  (Session info: chrome)");
    };
    const result = await run(fakeDriver(input(), { addValue }), { path: a });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't upload: invalid argument: nope.");
  });

  it("is skipped in a mobile browser", async function () {
    const driver = fakeDriver(input(), { isMobile: true, capabilities: { browserName: "chrome" } });
    const result = await run(driver, { path: a });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: `upload` can't run in a mobile browser.");
  });

  it("fails on an app or process surface", async function () {
    const surfaces = new Map([["notepad", { name: "notepad" }]]);
    for (const [surface, extra] of [
      [{ app: "notepad" }, { appSession: { surfaces } }],
      [undefined, { processRegistry: new Map([["server", {}]]), surfaceTracker: { mru: [{ kind: "process", name: "server" }] } }],
    ]) {
      const result = await run(fakeDriver(input()), { path: a, surface }, extra);
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, "Couldn't upload: `upload` works only in a browser.");
    }
  });

  it("fails a step that isn't valid", async function () {
    const result = await upload({ config: {}, step: { upload: { selector: "#avatar" } }, driver: fakeDriver(input()) });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /^Couldn't run the step/);
  });

  it("resolves one path and a list of paths against the spec file", async function () {
    const filePath = path.join(dir, "x.spec.json");
    const spec = {
      tests: [{ steps: [{ upload: { selector: "#a", path: "a.png" } }, { upload: { selector: "#a", path: ["a.png", "b.png"] } }] }],
    };
    const { tests } = await resolvePaths({ config: { relativePathBase: "file" }, object: spec, filePath });
    assert.equal(tests[0].steps[0].upload.path, a);
    assert.deepEqual(tests[0].steps[1].upload.path, [a, b]);
  });
});

describe("type into a file input", function () {
  const click = async () => {
    throw new Error("invalid argument");
  };
  const run = (element) =>
    typeKeys({ config: {}, step: { type: { selector: "#avatar", keys: "a.png", timeout: 0 } }, driver: fakeDriver(element, { click }) });

  it("points to upload", async function () {
    const result = await run(input());
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't type into a file input. Use `upload` to set its file.");
  });

  it("keeps the focus error for any other element", async function () {
    const result = await run(textInput());
    assert.equal(result.description, "Couldn't focus on element: invalid argument");
  });
});
