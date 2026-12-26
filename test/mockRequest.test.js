import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { mockRequest, restoreMocks } from "../dist/core/tests/mockRequest.js";
import { cdpUrlPattern, connectDevTools, createInterceptor } from "../dist/core/tests/requestInterceptor.js";
import { resolvePaths } from "../dist/core/files.js";
import { hasBidi } from "../dist/core/tests.js";
import { harToMocks, urlGlobToPattern } from "../dist/core/utils.js";

// ADR 01225 and ADR 01257: hermetic coverage for the mockRequest action. The
// DevTools connection is a fake that pauses requests the way Chrome does: by the
// CDP patterns it was given. No browser, no socket.

const config = { logLevel: "silent" };

// base::MatchPattern, which Chrome applies to a CDP `urlPattern`.
const cdpMatches = (pattern, url) =>
  new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".?")}$`, "s").test(url);

function fakeDevTools({ targets = [], failOn } = {}) {
  const cdp = {
    sent: [], // [method, params, sessionId]
    closed: false,
    patterns: new Map(), // sessionId (undefined for the browser) → url patterns
    onPaused: undefined,
    async send(method, params = {}, sessionId) {
      cdp.sent.push([method, params, sessionId]);
      if (failOn?.(method, params, sessionId)) throw new Error(`${method} failed`);
      if (method === "Fetch.enable") cdp.patterns.set(sessionId, params.patterns);
      if (method === "Target.getTargets") return { targetInfos: targets };
      if (method === "Target.attachToTarget") return { sessionId: `s-${params.targetId}` };
      return {};
    },
    close() {
      cdp.closed = true;
    },
    // One browser request. Resolves to "not paused", "continued", "failed", or the answer.
    async request(url, { method = "GET", sessionId } = {}) {
      const paused = (cdp.patterns.get(sessionId) ?? []).some((p) => cdpMatches(p.urlPattern, url));
      if (!paused) return "not paused";
      const from = cdp.sent.length;
      const [bare, fragment] = url.split("#");
      const request = { url: bare, method, ...(fragment ? { urlFragment: `#${fragment}` } : {}) };
      await cdp.onPaused({ requestId: "r1", request }, sessionId);
      const last = cdp.sent.slice(from).at(-1);
      assert.equal(last[1].requestId, "r1");
      assert.equal(last[2], sessionId, "answered on the session that paused it");
      if (last[0] === "Fetch.continueRequest") return "continued";
      if (last[0] === "Fetch.failRequest") return "failed";
      const { responseCode, responseHeaders, body } = last[1];
      return {
        statusCode: responseCode,
        headers: Object.fromEntries((responseHeaders ?? []).map(({ name, value }) => [name, value])),
        body: Buffer.from(body ?? "", "base64").toString(),
      };
    },
  };
  return cdp;
}

function fakeDriver(options) {
  const driver = { isBidi: true, state: {}, cdp: fakeDevTools(options), connects: 0 };
  // webdriverio's own mocks make Chrome pause every request (ADR 01257).
  driver.mock = () => assert.fail("mockRequest must not use webdriverio's mock()");
  return driver;
}

// `browserName` defaults to chrome only when the key is absent, so a test can pass undefined.
const run = (mockRequestValue, { driver = fakeDriver(), ...opts } = {}) =>
  mockRequest({
    config,
    step: { mockRequest: mockRequestValue },
    driver,
    browserName: "browserName" in opts ? opts.browserName : "chrome",
    hasBidi,
    connect: async (d) => {
      d.connects += 1;
      if (opts.connectError) throw new Error(opts.connectError);
      return d.cdp;
    },
  }).then((result) => ({ result, driver }));

const HOST = "http://localhost:8092";

describe("mockRequest action", function () {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-mock-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("names `this browser` when it skips with no browser name", async function () {
    const { result } = await run({ url: "**/x" }, { browserName: undefined });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: `this browser` can't mock requests.");
  });

  it("reports the missing BiDi socket before it reads a bodyPath", async function () {
    const driver = fakeDriver();
    driver.isBidi = false;
    const { result } = await run({ url: "**/x", response: { bodyPath: path.join(dir, "nope.json") } }, { driver });
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't mock requests to `**/x` in `chrome`: the browser session can't intercept requests."
    );
  });

  it("skips a browser whose sessions have no BiDi socket", async function () {
    const { result, driver } = await run({ url: "**/x" }, { browserName: "firefox" });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: `firefox` can't mock requests.");
    assert.equal(driver.connects, 0);
  });

  it("names Safari, not its webkit runtime name, when it skips", async function () {
    const { result } = await run({ url: "**/x" }, { browserName: "webkit" });
    assert.equal(result.status, "SKIPPED");
    assert.equal(result.description, "Skipped: `safari` can't mock requests.");
  });

  // The bug this guards: a mock used to pause every request, page loads
  // included, and Chrome sometimes never continued the page load.
  it("never pauses a page load its mock can't match", async function () {
    for (const url of ["**/api/plans*", `${HOST}/api/plans`, "/api/plans", "**/api/:id"]) {
      const { driver } = await run({ url });
      assert.equal(await driver.cdp.request(`${HOST}/`), "not paused", url);
      assert.equal(await driver.cdp.request(`${HOST}/find-click.html`), "not paused", url);
    }
  });

  it("pauses requests only, never responses", async function () {
    const { driver } = await run({ url: "**/x" });
    for (const patterns of driver.cdp.patterns.values()) {
      assert.deepEqual(patterns.map((p) => p.requestStage), ["Request"]);
    }
  });

  it("answers with a JSON body and a 200 status by default", async function () {
    const { result, driver } = await run({ url: "**/api/invoices*", response: { body: { next: "2026-12-03" } } });
    assert.equal(result.status, "PASS", result.description);
    assert.deepEqual(await driver.cdp.request(`${HOST}/api/invoices?page=1#top`), {
      statusCode: 200,
      headers: {},
      body: '{"next":"2026-12-03"}',
    });
    assert.equal(result.outputs.matched, 0);
  });

  it("filters on the method and sends the status code and headers", async function () {
    const url = "https://api.example.com/user";
    const { driver } = await run({
      url,
      method: "POST",
      response: { statusCode: 201, headers: { "x-a": "1" }, body: "made" },
    });
    assert.deepEqual(await driver.cdp.request(url, { method: "POST" }), {
      statusCode: 201,
      headers: { "x-a": "1" },
      body: "made",
    });
    assert.equal(await driver.cdp.request(url), "continued");
  });

  it("continues a paused request the exact pattern doesn't match", async function () {
    const { driver } = await run({ url: "**/api/x" });
    assert.equal(await driver.cdp.request(`${HOST}/api/xylophone`), "continued");
  });

  it("sends a bodyPath file's bytes", async function () {
    const bytes = Buffer.from([0x89, 0x50, 0xff, 0x00]);
    const file = path.join(dir, "logo.png");
    fs.writeFileSync(file, bytes);
    const { result, driver } = await run({ url: "**/logo.png", response: { bodyPath: file } });
    assert.equal(result.status, "PASS", result.description);
    await driver.cdp.request(`${HOST}/logo.png`);
    assert.equal(driver.cdp.sent.at(-1)[1].body, bytes.toString("base64"));
  });

  it("fails on a missing bodyPath, naming its absolute path", async function () {
    const missing = path.join(dir, "nope.json");
    const { result, driver } = await run({ url: "**/user", response: { bodyPath: missing } });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, `Couldn't read \`bodyPath\` \`${missing}\`.`);
    assert.equal(driver.connects, 0);
  });

  it("fails when the session has no BiDi socket", async function () {
    const driver = fakeDriver();
    driver.isBidi = false;
    const { result } = await run({ url: "**/x" }, { driver });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't mock requests to `**/x` in `chrome`: the browser session can't intercept requests.");
    assert.doesNotMatch(result.description, /bidi/i);
  });

  it("names the cause, not the protocol's error, when the browser rejects the mock", async function () {
    const refusal = "Couldn't mock requests to `**/x` in `chrome`. The browser refused the request intercept.";
    const refused = fakeDriver({ failOn: (method) => method === "Fetch.enable" });
    const { result } = await run({ url: "**/x" }, { driver: refused });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, refusal);

    // A connection that fails isn't kept, so a later step connects again.
    const driver = fakeDriver();
    const failed = await run({ url: "**/x" }, { driver, connectError: "ECONNREFUSED" });
    assert.equal(failed.result.description, refusal);
    const retried = await run({ url: "**/x" }, { driver });
    assert.equal(retried.result.status, "PASS", retried.result.description);
  });

  it("fails on a `url` that isn't a valid pattern", async function () {
    const { result } = await run({ url: "**/api/(" });
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      "Couldn't mock requests to `**/api/(` in `chrome`. The browser refused the request intercept."
    );
  });

  it("counts answered requests per url and method, across a replacement", async function () {
    const driver = fakeDriver();
    const x = () => driver.cdp.request(`${HOST}/x`);
    await run({ url: "**/x", response: { body: "a" } }, { driver });
    await x();
    await x();
    const { result } = await run({ url: "**/x", response: { body: "b" } }, { driver });
    assert.equal(result.outputs.matched, 2);
    assert.equal((await x()).body, "b");
    // A different method is a different mock with its own count.
    const other = await run({ url: "**/x", method: "GET" }, { driver });
    assert.equal(other.result.outputs.matched, 0);
    const again = await run({ url: "**/x" }, { driver });
    assert.equal(again.result.outputs.matched, 3);
  });

  // webdriverio's order, which ADR 01225 shipped with.
  it("lets the oldest matching mock answer, and counts a replacement as the newest", async function () {
    const driver = fakeDriver();
    const x = async () => (await driver.cdp.request(`${HOST}/api/x`)).body;
    await run({ url: "**/api/*", response: { body: "wide" } }, { driver });
    await run({ url: "**/api/x", response: { body: "exact" } }, { driver });
    assert.equal(await x(), "wide");
    await run({ url: "**/api/*", response: { body: "wide 2" } }, { driver });
    assert.equal(await x(), "exact");
  });

  it("covers the browser and every open page, frame and service worker, over one connection", async function () {
    const targets = ["page", "iframe", "service_worker", "worker", "browser_ui"].map((type) => ({ type, targetId: type }));
    const driver = fakeDriver({ targets });
    await run({ url: "**/a", response: { body: "a" } }, { driver });
    await run({ url: "**/b", response: { body: "b" } }, { driver });
    assert.equal(driver.connects, 1);
    assert.equal(driver.cdp.sent.filter(([method]) => method === "Target.attachToTarget").length, 3);
    for (const sessionId of [undefined, "s-page", "s-iframe", "s-service_worker"]) {
      assert.equal((await driver.cdp.request(`${HOST}/a`, { sessionId })).body, "a");
      assert.equal((await driver.cdp.request(`${HOST}/b`, { sessionId })).body, "b");
    }
  });

  it("still mocks when a target closes while the mock registers", async function () {
    const driver = fakeDriver({
      targets: [{ type: "page", targetId: "gone" }, { type: "page", targetId: "live" }],
      failOn: (method, params) => method === "Target.attachToTarget" && params.targetId === "gone",
    });
    const { result } = await run({ url: "**/a", response: { body: "a" } }, { driver });
    assert.equal(result.status, "PASS", result.description);
    assert.equal((await driver.cdp.request(`${HOST}/a`, { sessionId: "s-live" })).body, "a");
  });

  it("fails a request whose answer Chrome rejects, so it never stays paused", async function () {
    const driver = fakeDriver({ failOn: (method) => method === "Fetch.fulfillRequest" });
    await run({ url: "**/a" }, { driver });
    assert.equal(await driver.cdp.request(`${HOST}/a`), "failed");
  });

  it("logs each paused request and its answer, so a hang shows where it stopped", async function () {
    const cdp = fakeDevTools();
    const messages = [];
    const interceptor = createInterceptor(cdp, (message) => messages.push(message));
    await interceptor.add(new Map([["page", { pattern: urlGlobToPattern("**/mock-page"), respond: () => ({ body: "hi" }) }]]));
    await cdp.onPaused({ requestId: "r1", resourceType: "Document", request: { url: `${HOST}/mock-page?token=secret`, method: "GET" } }, "s-1");
    await cdp.onPaused({ requestId: "r2", resourceType: "Script", request: { url: `${HOST}/other`, method: "GET" } });
    const lines = messages.filter((m) => /r[12]\b/.test(m));
    assert.equal(lines.length, 4, messages.join("\n"));
    assert.match(lines[0], /^mockRequest paused r1 \(Document\) on session s-1: http:\/\/localhost:8092\/mock-page/);
    assert.doesNotMatch(lines[0], /secret/);
    assert.match(lines[1], /^mockRequest fulfilled r1 in \d+ ms\.$/);
    assert.match(lines[2], /^mockRequest paused r2 \(Script\) on the browser: /);
    assert.match(lines[3], /^mockRequest continued r2 in \d+ ms\.$/);
  });

  it("restoreMocks closes the connection and forgets every mock", async function () {
    const driver = fakeDriver();
    await run({ url: "**/a" }, { driver });
    await restoreMocks(driver);
    assert.equal(driver.cdp.closed, true);
    // A later mock starts over: a new connection and a new count.
    const { result } = await run({ url: "**/a" }, { driver });
    assert.equal(driver.connects, 2);
    assert.equal(result.outputs.matched, 0);
    // No driver, or a driver that never mocked: a no-op.
    await restoreMocks(undefined);
    await restoreMocks({ state: {} });
  });
});

describe("connectDevTools", function () {
  it("rejects when the session reports no DevTools address", async function () {
    await assert.rejects(connectDevTools({ capabilities: {} }), /debuggerAddress/);
  });

  it("rejects when nothing listens on the address", async function () {
    const driver = { capabilities: { "goog:chromeOptions": { debuggerAddress: "127.0.0.1:1" } } };
    await assert.rejects(connectDevTools(driver));
  });
});

// A CDP pattern must cover everything its mock matches, or the mock is missed.
describe("cdpUrlPattern", function () {
  const cases = [
    ["**/api/plans*", `${HOST}/api/plans`, `${HOST}/v2/api/plans/1?x=1`],
    [`${HOST}/api/plans`, `${HOST}/api/plans?x=1`],
    [`${HOST}/api/x?page=1`, `${HOST}/api/x?page=1`],
    ["https://*.example.com/**", "https://a.example.com/", "https://a.b.example.com/q?z"],
    ["**/api/:id", `${HOST}/api/7`],
    ["/api/:id?", `${HOST}/api`, `${HOST}/api/7`],
    ["**/a/*?", `${HOST}/a`, `${HOST}/a/b`],
    ["/(foo|bar)/x", `${HOST}/foo/x`, `${HOST}/bar/x`],
    [`${HOST}/api/{x}?`, `${HOST}/api/`, `${HOST}/api/x`],
    ["http{s}?://example.com/a", "http://example.com/a", "https://example.com/a"],
    ["**/caf\u00e9", `${HOST}/caf%C3%A9`],
    ["**", `${HOST}/`, "https://example.com/a?b"],
  ];
  for (const [glob, ...urls] of cases) {
    it(`covers what \`${glob}\` matches`, function () {
      const pattern = urlGlobToPattern(glob);
      for (const url of urls) {
        assert.ok(pattern.test(url), `${glob} should match ${url}`);
        assert.ok(cdpMatches(cdpUrlPattern(pattern), url), `${cdpUrlPattern(pattern)} should cover ${url}`);
      }
    });
  }

  it("keeps the host and the path", function () {
    assert.equal(cdpUrlPattern(urlGlobToPattern(`${HOST}/api/plans`)), "*localhost*/api/plans*");
    assert.equal(cdpUrlPattern(urlGlobToPattern("**/api/plans*")), "*/api/plans*");
  });
});

// ADR 01242: answer in sequence, and replay a HAR file.
describe("mockRequest responses sequence", function () {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-mock-seq-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("answers in order and keeps answering with the last entry", async function () {
    const { result, driver } = await run({
      url: "**/jobs/1",
      responses: [
        { body: { status: "running" } },
        { statusCode: 202, headers: { "x-n": "2" }, body: "second" },
        { statusCode: 404 },
      ],
    });
    assert.equal(result.status, "PASS", result.description);
    const ask = () => driver.cdp.request(`${HOST}/jobs/1`);
    const answers = [await ask(), await ask(), await ask(), await ask()];
    assert.deepEqual(answers[0], { body: '{"status":"running"}', headers: {}, statusCode: 200 });
    assert.deepEqual(answers[1], { body: "second", headers: { "x-n": "2" }, statusCode: 202 });
    assert.deepEqual(answers[2], { body: "", headers: {}, statusCode: 404 });
    assert.deepEqual(answers[3], answers[2]);
  });

  it("counts a sequence's answers in outputs.matched", async function () {
    const driver = fakeDriver();
    await run({ url: "**/x", responses: [{ body: "a" }, { body: "b" }] }, { driver });
    for (let i = 0; i < 3; i++) await driver.cdp.request(`${HOST}/x`);
    const { result } = await run({ url: "**/x", response: { body: "c" } }, { driver });
    assert.equal(result.outputs.matched, 3);
  });

  it("reads each entry's bodyPath, and fails on a missing one", async function () {
    const file = path.join(dir, "done.json");
    fs.writeFileSync(file, '{"status":"done"}');
    const { driver } = await run({ url: "**/x", responses: [{ body: "a" }, { bodyPath: file }] });
    await driver.cdp.request(`${HOST}/x`);
    assert.equal((await driver.cdp.request(`${HOST}/x`)).body, '{"status":"done"}');

    const missing = path.join(dir, "nope.json");
    const failed = await run({ url: "**/x", responses: [{ body: "a" }, { bodyPath: missing }] });
    assert.equal(failed.result.status, "FAIL");
    assert.equal(failed.result.description, `Couldn't read \`bodyPath\` \`${missing}\`.`);
    assert.equal(failed.driver.connects, 0);
  });
});

const har = (entries) => ({ log: { version: "1.2", entries } });
const harEntry = (method, url, { status = 200, text, encoding, headers = [] } = {}) => ({
  request: { method, url },
  response: { status, headers, content: { mimeType: "application/json", ...(text === undefined ? {} : { text }), ...(encoding ? { encoding } : {}) } },
});

describe("harToMocks", function () {
  it("groups repeated url and method pairs into a sequence, in file order", function () {
    const mocks = harToMocks(
      har([
        harEntry("GET", "http://localhost:8092/api/jobs/1", { text: '{"s":"running"}' }),
        harEntry("POST", "http://localhost:8092/api/jobs/1", { status: 201, text: "made" }),
        harEntry("GET", "http://localhost:8092/api/jobs/1", { text: '{"s":"done"}' }),
      ])
    );
    assert.deepEqual(
      mocks.map((m) => [m.method, m.url, m.responses.map((r) => [r.statusCode, r.body])]),
      [
        ["GET", "http://localhost:8092/api/jobs/1", [[200, '{"s":"running"}'], [200, '{"s":"done"}']]],
        ["POST", "http://localhost:8092/api/jobs/1", [[201, "made"]]],
      ]
    );
  });

  it("decodes base64 bodies, sends an empty body without text, and drops wire-format headers", function () {
    const [mock] = harToMocks(
      har([
        harEntry("GET", "https://x.test/a", {
          text: Buffer.from("hi").toString("base64"),
          encoding: "base64",
          headers: [
            { name: "Content-Type", value: "text/plain" },
            { name: "Content-Length", value: "99" },
            { name: "content-encoding", value: "gzip" },
            { name: "Transfer-Encoding", value: "chunked" },
          ],
        }),
        harEntry("GET", "https://x.test/a"),
      ])
    );
    assert.ok(Buffer.isBuffer(mock.responses[0].body));
    assert.equal(mock.responses[0].body.toString(), "hi");
    assert.deepEqual(mock.responses[0].headers, { "Content-Type": "text/plain" });
    assert.equal(mock.responses[1].body, "");
  });

  it("keeps only entries matching the url glob and method", function () {
    const entries = har([
      harEntry("GET", "http://localhost:8092/api/a?x=1"),
      harEntry("POST", "http://localhost:8092/api/b"),
      harEntry("GET", "http://localhost:8092/static/app.js"),
    ]);
    const urls = (filter) => harToMocks(entries, filter).map((m) => `${m.method} ${m.url}`);
    assert.deepEqual(urls({ url: "**/api/**" }), ["GET http://localhost:8092/api/a?x=1", "POST http://localhost:8092/api/b"]);
    assert.deepEqual(urls({ url: "**/api/**", method: "POST" }), ["POST http://localhost:8092/api/b"]);
    assert.deepEqual(urls({ url: "http://localhost:8092/static/*" }), ["GET http://localhost:8092/static/app.js"]);
    assert.equal(urls({}).length, 3);
  });

  it("returns undefined for JSON that isn't HAR", function () {
    assert.equal(harToMocks({}), undefined);
    assert.equal(harToMocks({ log: {} }), undefined);
    assert.equal(harToMocks(null), undefined);
    assert.equal(harToMocks(undefined), undefined);
  });
});

describe("mockRequest harPath", function () {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-mock-har-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const writeHar = (content) => {
    const file = path.join(dir, "app.har");
    fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
    return file;
  };

  it("matches a recorded URL with brackets in its query literally", async function () {
    const recorded = "http://localhost:8092/api/items?ids[]=1&ids[]=2";
    const file = writeHar(har([harEntry("GET", recorded, { text: "items" })]));
    const { result, driver } = await run({ harPath: file });
    assert.equal(result.status, "PASS", result.description);
    // The browser sends brackets percent-encoded or as recorded; both must match.
    assert.equal((await driver.cdp.request(recorded)).body, "items");
    assert.equal((await driver.cdp.request(new URL(recorded).href)).body, "items");
    assert.equal(await driver.cdp.request("http://localhost:8092/api/items?ids=1"), "continued");
  });

  it("mocks each recorded url and method with a literal pattern", async function () {
    const file = writeHar(
      har([
        harEntry("GET", "http://localhost:8092/api/a?x=1", { text: "one" }),
        harEntry("GET", "http://localhost:8092/api/a?x=1", { text: "two" }),
        harEntry("POST", "http://localhost:8092/api/b", { status: 201, text: "made" }),
      ])
    );
    const { result, driver } = await run({ harPath: file });
    assert.equal(result.status, "PASS", result.description);
    const a = () => driver.cdp.request(`${HOST}/api/a?x=1`);
    assert.deepEqual([(await a()).body, (await a()).body], ["one", "two"]);
    assert.equal(await driver.cdp.request(`${HOST}/api/a?x=2`), "continued");
    assert.equal((await driver.cdp.request(`${HOST}/api/b`, { method: "POST" })).statusCode, 201);
    assert.equal(await driver.cdp.request(`${HOST}/api/b`), "continued");
  });

  it("reports the total answered across the HAR's mocks", async function () {
    const file = writeHar(har([harEntry("GET", "https://x.test/a"), harEntry("GET", "https://x.test/b")]));
    const driver = fakeDriver();
    await run({ harPath: file }, { driver });
    await driver.cdp.request("https://x.test/a");
    await driver.cdp.request("https://x.test/b");
    const { result } = await run({ harPath: file }, { driver });
    assert.equal(result.outputs.matched, 2);
  });

  it("fails on an unreadable file, non-HAR JSON, and no matching entries", async function () {
    const missing = path.join(dir, "nope.har");
    let { result } = await run({ harPath: missing });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, `Couldn't read \`harPath\` \`${missing}\`.`);

    for (const bad of ["not json", { log: { entries: "x" } }]) {
      const file = writeHar(bad);
      ({ result } = await run({ harPath: file }));
      assert.equal(result.description, `Couldn't parse \`harPath\` \`${file}\`: it isn't HAR JSON.`);
    }

    const file = writeHar(har([harEntry("GET", "https://x.test/a")]));
    ({ result } = await run({ harPath: file, url: "**/other" }));
    assert.equal(result.description, `Couldn't find HAR entries matching \`**/other\` in \`${file}\`.`);
    ({ result } = await run({ harPath: writeHar(har([])) }));
    assert.equal(result.description, `Couldn't find HAR entries matching \`*\` in \`${file}\`.`);
  });

  it("names the method filter when no HAR entry matches it", async function () {
    const file = writeHar(har([harEntry("GET", "https://x.test/api/a")]));
    const { result, driver } = await run({ harPath: file, url: "**/api/a", method: "POST" });
    assert.equal(result.status, "FAIL");
    assert.equal(
      result.description,
      `Couldn't find HAR entries matching \`**/api/a\` with method \`POST\` in \`${file}\`.`
    );
    assert.equal(driver.connects, 0);
  });

  it("fails, mocking nothing, on a `url` filter that isn't a valid pattern", async function () {
    const file = writeHar(har([harEntry("GET", "https://x.test/api/a")]));
    const { result, driver } = await run({ harPath: file, url: "**/api/(" });
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't parse `url` pattern `**/api/(`.");
    assert.equal(driver.connects, 0);
  });

  it("fails, mocking nothing, on a relative or malformed recorded URL", async function () {
    for (const bad of ["/api/relative", "http://[bad"]) {
      const file = writeHar(har([harEntry("GET", "https://x.test/ok"), harEntry("GET", bad)]));
      const { result, driver } = await run({ harPath: file });
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, `Couldn't parse a URL in \`harPath\` \`${file}\`.`);
      assert.equal(driver.connects, 0);
    }
  });

  it("counts answers that arrive while the mocks register", async function () {
    const file = writeHar(har([harEntry("GET", "https://x.test/a"), harEntry("GET", "https://x.test/b")]));
    const driver = fakeDriver({ targets: [{ type: "page", targetId: "p" }] });
    const { send } = driver.cdp;
    driver.cdp.send = async (method, ...args) => {
      // The browser is armed: it answers a request before the page is.
      if (method === "Target.attachToTarget") await driver.cdp.request("https://x.test/a");
      return send(method, ...args);
    };
    const { result } = await run({ harPath: file }, { driver });
    assert.equal(result.outputs.matched, 1);
  });
});

describe("mockRequest bodyPath resolution", function () {
  const specFile = path.resolve("/specs/sub/mock.spec.json");
  const resolveSpec = (mock, relativePathBase = "file") =>
    resolvePaths({
      config: { relativePathBase },
      object: { tests: [{ steps: [{ mockRequest: mock }] }] },
      filePath: specFile,
      objectType: "spec",
    }).then((spec) => spec.tests[0].steps[0].mockRequest);

  it("resolves a relative bodyPath against the spec file", async function () {
    const mock = await resolveSpec({ url: "**/u", response: { bodyPath: "fixtures/user.json" } });
    assert.equal(mock.response.bodyPath, path.resolve("/specs/sub/fixtures/user.json"));
  });

  it("resolves it against the working directory under relativePathBase cwd", async function () {
    const mock = await resolveSpec({ url: "**/u", response: { bodyPath: "user.json" } }, "cwd");
    assert.equal(mock.response.bodyPath, path.resolve("user.json"));
  });

  it("leaves the url, the headers, and an absolute bodyPath alone", async function () {
    const abs = path.resolve("/data/user.json");
    const mock = await resolveSpec({ url: "fixtures/x", response: { bodyPath: abs, headers: { path: "a" } } });
    assert.equal(mock.url, "fixtures/x");
    assert.equal(mock.response.bodyPath, abs);
    assert.deepEqual(mock.response.headers, { path: "a" });
  });

  it("resolves harPath and every responses bodyPath against the spec file", async function () {
    const mock = await resolveSpec({ harPath: "fixtures/app.har", responses: [{ body: "a" }, { bodyPath: "b.json" }] });
    assert.equal(mock.harPath, path.resolve("/specs/sub/fixtures/app.har"));
    assert.equal(mock.responses[1].bodyPath, path.resolve("/specs/sub/b.json"));
    assert.equal(mock.responses[0].body, "a");
  });

  it("leaves a responses entry's body alone, even when it has path-like keys", async function () {
    const body = { path: "report.csv", directory: "out" };
    const mock = await resolveSpec({ url: "**/u", responses: [{ body }] });
    assert.deepEqual(mock.responses[0].body, { path: "report.csv", directory: "out" });
  });
});

describe("hasBidi decides where mockRequest runs", function () {
  it("is true for chrome and false for firefox and webkit", function () {
    assert.equal(hasBidi("chrome"), true);
    assert.equal(hasBidi("firefox"), false);
    assert.equal(hasBidi("webkit"), false);
  });
});
