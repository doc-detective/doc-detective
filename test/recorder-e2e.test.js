// End-to-end: capture real interactions in Chrome, convert them, validate the
// spec, and replay it through the runner (ADR 01288).
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PAGES = {
  "/one.html": `<!doctype html><title>One</title>
    <label for="agree">Agree</label><input type="checkbox" id="agree">
    <input id="name"><input type="password" name="pw">
    <button data-testid="go" onclick="if(agree.checked)location='/two.html?n='+encodeURIComponent(document.getElementById('name').value)">Go</button>`,
  "/two.html": `<!doctype html><title>Two</title>
    <p id="out"></p><a href="/one.html">Back home</a>
    <script>out.textContent='Hi '+new URLSearchParams(location.search).get('n')</script>`,
  "/three.html": `<!doctype html><title>Three</title>
    <form><button type="button" class="btn primary" data-testid="save" onclick="document.title='clicked'">Save draft</button>
    <button type="button" class="btn">Cancel</button><a href="https://example.com/docs">Docs</a></form>`,
  "/fields.html": `<!doctype html><title>Fields</title>
    <input id="plain" value="hello"><input id="card" autocomplete="cc-number" value="4111111111111111"><input id="cvc" name="cvc" autocomplete="cc-csc">
    <a id="tab" href="/two.html?n=T" target="_blank">New tab</a>`,
  "/roles.html": `<!doctype html><title>Roles</title>
    <div role="presentation"><span>Decorative wrapper</span></div>
    <div role="button">Pressable</div>`,
  "/cancel.html": `<!doctype html><title>Cancel</title>
    <form onsubmit="event.preventDefault()"><input id="f"></form>
    <form><input id="g"><input id="h"></form>
    <form><input id="k"><input type="image" alt="Go" disabled></form>
    <form><input id="m"><fieldset disabled><button>Send</button></fieldset></form>
    <a href="/two.html" onclick="event.preventDefault(); setTimeout(() => (location = '/two.html?n=T'), 50)">Stay</a>`,
  "/literal.html": `<!doctype html><title>Literal</title>
    <input id="t" oninput="echo.textContent='T='+this.value"><p id="echo"></p>`,
  // Posts to the other origin (localhost vs 127.0.0.1) of the same server.
  "/post.html": `<!doctype html><title>Post</title>
    <form method="post" id="f"><button>Send</button></form>
    <script>f.action = location.href.replace("127.0.0.1", "localhost").replace("post.html", "two.html?n=P")</script>`,
  "/edit.html": `<!doctype html><title>Edit</title>
    <input id="q" value="old" oninput="echo.textContent='Q='+this.value"><p id="echo"></p>
    <button id="close">Close</button>`,
  "/finder.html": `<!doctype html><title>Finder</title>
    <p hidden>Delete</p><button>Delete</button>
    <button style="text-transform:uppercase">save</button>
    <button aria-label="Close"><svg width="10" height="10"></svg></button><button>Close</button>`,
  // Clicking Act removes its test-ID twin, so the test ID only looks unique afterward.
  "/twin.html": `<!doctype html><title>Twin</title>
    <button data-testid="act" onclick="document.getElementById('other').remove()">Act</button>
    <button data-testid="act" id="other">Other</button>`,
  // The link turns picking on and sets off a click the page cancels, as a
  // pick click lands while the link's navigation is still pending.
  "/pickrace.html": `<!doctype html><title>Pick race</title><p id="spot" onclick="event.preventDefault()">Spot</p>
    <a href="/two.html?n=R" onclick="__ddRecorder.pick(); spot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))">Go</a>`,
  // Iframes (ADR 01289). The aria button's accessible name is also its twin's, so the
  // runner's find, run inside the frame, rules `elementAria` out.
  "/pay.html": `<!doctype html><title>Pay</title>
    <input id="card"><button id="pay" onclick="out.textContent='Paid '+card.value">Pay</button><p id="out"></p>
    <button aria-label="Close"><svg width="10" height="10"></svg></button><button>Close</button>`,
  // One iframe per rung of the frame selector's order: id, name, title, src, CSS path.
  "/frames.html": `<!doctype html><title>Frames</title><button id="top">Top</button>
    <iframe id="checkout" src="/pay.html"></iframe>
    <iframe id="dup" name="widget" src="/pay.html?n"></iframe>
    <iframe id="dup" title="Help" src="/pay.html?t"></iframe>
    <iframe src="/pay.html?s"></iframe>
    <div><iframe src="/pay.html?d"></iframe></div><p><iframe src="/pay.html?d"></iframe></p>`,
  "/mid.html": `<!doctype html><title>Mid</title><iframe id="inner" src="/pay.html"></iframe>`,
  "/nest.html": `<!doctype html><title>Nest</title><iframe id="outer" src="/mid.html"></iframe>`,
  // The frame is on the other origin (localhost vs 127.0.0.1), with a frame of its own.
  "/cross.html": `<!doctype html><title>Cross</title><iframe id="xo"></iframe>
    <script>xo.src = location.href.replace("127.0.0.1", "localhost").replace("cross.html", "mid.html")</script>`,
  // Tabs (ADR 01289): a link that opens a second page in a new tab.
  "/opener.html": `<!doctype html><title>Opener</title>
    <a id="open" href="/receipt.html?id=7#top" target="_blank">View receipt</a>
    <button id="done" onclick="out.textContent='Done'">Done</button><p id="out"></p>`,
  "/receipt.html": `<!doctype html><title>Receipt</title>
    <button id="print" onclick="out.textContent='Printed'">Print</button><p id="out"></p>
    <p id="which"></p><script>which.textContent = "Receipt " + new URLSearchParams(location.search).get("id")</script>`,
  // `inspect --stdio` (ADR 01289): a same-origin iframe, a cross-origin one with a frame
  // of its own, and a link that opens a tab.
  "/shop.html": `<!doctype html><title>Shop</title>
    <iframe id="checkout" src="/pay.html"></iframe><iframe id="xo"></iframe>
    <a id="open" href="/receipt.html?id=7#top" target="_blank">View receipt</a>
    <script>xo.src = location.href.replace("127.0.0.1", "localhost").replace("shop.html", "mid.html")</script>`,
};

describe("recorder end to end", function () {
  this.timeout(300000);
  this.retries(1);
  let server, base, getRunner, runTests, drainPage, buildSpec, preloadRecorder, checkLocators, validate, enterFrames, dir;

  before(async function () {
    ({ getRunner, runTests } = await import("../dist/core/index.js"));
    ({ drainPage, buildSpec, preloadRecorder, checkLocators } = await import("../dist/recorder/session.js"));
    ({ validate } = await import("../dist/common/src/validate.js"));
    ({ enterFrames } = await import("../dist/core/tests/frames.js"));
    server = http.createServer((req, res) => {
      const body = PAGES[req.url.split("?")[0]];
      res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
      res.end(body || "");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${server.address().port}`;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-recorder-"));
  });

  after(function () {
    server?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("records clicks and typing across a navigation and replays them", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await runner.url(`${base}/one.html`);
      events.push(...(await drainPage(runner)));
      await (await runner.$("label")).click();
      await (await runner.$("#name")).setValue("Ada");
      await (await runner.$("input[name=pw]")).setValue("s3cret");
      await (await runner.$("[data-testid=go]")).click();
      await runner.waitUntil(async () => (await runner.getUrl()).includes("two.html"));
      events.push(...(await drainPage(runner)));
      await (await runner.$("a")).click();
      await runner.waitUntil(async () => (await runner.getUrl()).includes("one.html"));
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }

    assert.ok(!JSON.stringify(events).includes("s3cret"), "password value leaked");
    // A password field's id and name name its variable (ADR 01272).
    assert.deepEqual(events.find((e) => e.password).field, { id: null, name: "pw" });
    const spec = buildSpec(events, `${base}/one.html`);
    assert.deepEqual(spec.tests[0].steps, [
      { goTo: `${base}/one.html` },
      { click: { elementText: "Agree" } },
      { type: { keys: "Ada", elementId: "name" } },
      { type: { keys: "$PASSWORD", selector: 'input[name="pw"]' } },
      { click: { elementTestId: "go" } },
      // Go navigates from its script, not as a link or submit, so its page
      // keeps a goTo; the link click's page doesn't.
      { goTo: `${base}/two.html?n=Ada` },
      { click: { elementText: "Back home" } },
    ]);
    assert.equal(validate({ schemaKey: "spec_v3", object: spec }).valid, true);

    // Replay, after asserting where the Go click landed.
    spec.tests[0].steps.splice(5, 0, { find: "Hi Ada" });
    const file = path.join(dir, "recording.spec.json");
    fs.writeFileSync(file, JSON.stringify(spec));
    const result = await runTests({ input: file, logLevel: "error", output: dir });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    assert.equal(result.summary.specs.pass, 1);
  });

  it("picks an element for the inspector without clicking it", async function () {
    const { suggestUses } = await import("../dist/recorder/suggest.js");
    const { runner, cleanup } = await getRunner({ headless: true });
    let events = [];
    try {
      await runner.url(`${base}/three.html`);
      events.push(...(await drainPage(runner)));
      await runner.execute("window.__ddRecorder.pick()");
      await (await runner.$("[data-testid=save]")).click();
      assert.equal(await runner.getTitle(), "Three", "the pick click reached the page");
      events.push(...(await drainPage(runner)));
      // After a pick, clicks record again.
      await (await runner.$("[data-testid=save]")).click();
      assert.equal(await runner.getTitle(), "clicked");
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }
    assert.deepEqual(
      events.map((e) => e.type),
      ["navigate", "pick", "click"]
    );
    const picked = events[1].element;
    assert.equal(picked.tag, "button");
    assert.equal(picked.text, "Save draft");
    assert.equal(picked.field, false);
    assert.deepEqual(
      picked.locators.map((l) => [l.kind, l.matches]),
      [
        ["testId", 1],
        ["text", 1],
        ["class", 1],
        ["css", 1],
      ]
    );
    assert.deepEqual(picked.locators[2].locator, { elementClass: ["btn", "primary"] });
    assert.deepEqual(suggestUses(picked).locator, { elementTestId: "save" });
  });

  it("leaves a card number's value out of a pick", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await runner.url(`${base}/fields.html`);
      events.push(...(await drainPage(runner)));
      for (const id of ["plain", "card"]) {
        await runner.execute("window.__ddRecorder.pick()");
        await (await runner.$(`#${id}`)).click();
        events.push(...(await drainPage(runner)));
      }
    } finally {
      await cleanup();
    }
    const [plain, card] = events.filter((e) => e.type === "pick").map((e) => e.element);
    assert.equal(plain.value, "hello");
    assert.equal(card.field, true);
    assert.ok(!("value" in card), "the card number leaked into the pick");
  });

  it("doesn't wait for a navigation after a click on a target=_blank link", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await runner.url(`${base}/fields.html`);
      events.push(...(await drainPage(runner)));
      await (await runner.$("#tab")).click();
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }
    const click = events.find((e) => e.type === "click");
    assert.ok(click, "the click wasn't recorded");
    assert.ok(!click.navigates, "a new-tab link was taken as navigating this page");
  });

  it("records typing in a card field as a variable, like a password", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await runner.url(`${base}/fields.html`);
      events.push(...(await drainPage(runner)));
      await (await runner.$("#cvc")).click();
      await runner.keys(["9", "8", "7"]);
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }
    // Each event's `at` is a clock reading, and the server's port is random: both can hold the same digits.
    const recorded = JSON.stringify(events, (key, value) => (key === "at" ? undefined : value)).replaceAll(base, "");
    assert.ok(!recorded.includes("987"), "the card code leaked into the recording");
    const typed = events.filter((e) => e.type === "input");
    assert.ok(typed.length && typed.every((e) => e.password), "the card field wasn't recorded as a secret");
  });

  it("replaces a field's text, keeps keyboard focus, keeps address-bar visits, and records from document start", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    let events;
    try {
      await preloadRecorder(runner);
      await runner.url(`${base}/edit.html`);
      // Select the pre-filled `old` and type over it.
      await runner.execute(() => {
        const q = document.getElementById("q");
        q.focus();
        q.select();
      });
      await runner.keys("new");
      // Escape on a button: replay must press it, not click the button.
      await runner.execute(() => document.getElementById("close").focus());
      await runner.keys("");
      // Address-bar visit after interacting, then a click on the new page
      // with no poll in between.
      await runner.url(`${base}/two.html?n=Bo`);
      await (await runner.$("a")).click();
      await runner.waitUntil(async () => (await runner.getUrl()).includes("one.html"));
      events = await drainPage(runner);
    } finally {
      await cleanup();
    }

    const spec = buildSpec(events, `${base}/edit.html`);
    const clear = ["$DELETE$", "$DELETE$", "$DELETE$", "$BACKSPACE$", "$BACKSPACE$", "$BACKSPACE$"];
    assert.deepEqual(spec.tests[0].steps, [
      { goTo: `${base}/edit.html` },
      { type: { keys: [...clear, "new"], elementId: "q" } },
      { type: { keys: "$ESCAPE$" } },
      { goTo: `${base}/two.html?n=Bo` },
      { click: { elementText: "Back home" } },
    ]);

    spec.tests[0].steps.splice(2, 0, { find: "Q=new" });
    spec.tests[0].steps.splice(5, 0, { find: "Hi Bo" });
    const file = path.join(dir, "edit.spec.json");
    fs.writeFileSync(file, JSON.stringify(spec));
    const result = await runTests({ input: file, logLevel: "error", output: dir });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    assert.equal(result.summary.specs.pass, 1);
  });

  it("doesn't let a click during a pick cancel a pending navigating click", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    let events;
    try {
      await preloadRecorder(runner);
      await runner.url(`${base}/pickrace.html`);
      await (await runner.$("a")).click();
      await runner.waitUntil(async () => (await runner.getUrl()).includes("n=R"));
      events = await drainPage(runner);
    } finally {
      await cleanup();
    }
    const click = events.find((e) => e.type === "click");
    assert.equal(click.navigates, true, JSON.stringify(click));
  });

  it("keeps the goTo of a redirect after a link click or submit the page canceled", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    let events;
    try {
      await preloadRecorder(runner);
      await runner.url(`${base}/cancel.html`);
      await (await runner.$("#f")).click();
      await runner.keys(["x", ""]);
      // Two text fields and no submit button: Enter doesn't submit.
      await (await runner.$("#g")).click();
      await runner.keys(["y", ""]);
      // Its default button is a disabled image input: Enter doesn't submit.
      await (await runner.$("#k")).click();
      await runner.keys(["z", ""]);
      // Its default button is disabled by its fieldset.
      await (await runner.$("#m")).click();
      await runner.keys(["w", ""]);
      await (await runner.$("a")).click();
      await runner.waitUntil(async () => (await runner.getUrl()).includes("n=T"));
      events = await drainPage(runner);
    } finally {
      await cleanup();
    }
    const key = events.find((e) => e.type === "key");
    const click = events.find((e) => e.type === "click");
    assert.equal(key.navigates, false, JSON.stringify(key));
    const enterG = events.find((e) => e.type === "key" && e.locator?.elementId === "g");
    assert.equal(enterG.navigates, false, JSON.stringify(enterG));
    const enterK = events.find((e) => e.type === "key" && e.locator?.elementId === "k");
    assert.equal(enterK.navigates, false, JSON.stringify(enterK));
    const enterM = events.find((e) => e.type === "key" && e.locator?.elementId === "m");
    assert.equal(enterM.navigates, false, JSON.stringify(enterM));
    assert.equal(click.navigates, false, JSON.stringify(click));
    assert.deepEqual(buildSpec(events, `${base}/cancel.html`).tests[0].steps.slice(-2), [
      { click: { elementText: "Stay" } },
      { goTo: `${base}/two.html?n=T` },
    ]);
  });

  it("replays typed text that looks like a key token as text", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    let events;
    try {
      await runner.url(`${base}/literal.html`);
      await drainPage(runner);
      await (await runner.$("#t")).setValue("$HOME$");
      events = [{ type: "navigate", url: `${base}/literal.html` }, ...(await drainPage(runner))];
    } finally {
      await cleanup();
    }
    const spec = buildSpec(events, `${base}/literal.html`);
    spec.tests[0].steps.push({ find: "T=$HOME$" });
    const file = path.join(dir, "literal.spec.json");
    fs.writeFileSync(file, JSON.stringify(spec));
    const result = await runTests({ input: file, logLevel: "error", output: dir });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
  });

  it("keeps a form submit that posts to another origin before a poll", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await preloadRecorder(runner, (event) => events.push(event));
      await runner.url(`${base}/post.html`);
      await (await runner.$("button")).click();
      await runner.waitUntil(async () => (await runner.getUrl()).includes("localhost"));
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }
    assert.deepEqual(buildSpec(events, `${base}/post.html`).tests[0].steps, [
      { goTo: `${base}/post.html` },
      { click: { elementText: "Send" } },
    ]);
  });

  it("locates by text only for interactive roles", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await runner.url(`${base}/roles.html`);
      events.push(...(await drainPage(runner)));
      await (await runner.$("span")).click();
      await (await runner.$("[role=button]")).click();
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }
    const clicks = events.filter((e) => e.type === "click").map((e) => e.locator);
    assert.equal(clicks.length, 2);
    assert.ok(!("elementText" in clicks[0]), JSON.stringify(clicks[0]));
    assert.deepEqual(clicks[1], { elementText: "Pressable" });
  });

  // ADR 01288: the runner's find decides, where the page's own count disagrees.
  it("chooses each locator with the runner's find", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await runner.url(`${base}/finder.html`);
      events.push(...(await drainPage(runner)));
      for (const n of [1, 2, 3]) await (await runner.$(`button:nth-of-type(${n})`)).click();
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }
    const clicks = events.filter((e) => e.type === "click").map((e) => e.locator);
    // A hidden twin doesn't count: the runner reads rendered text.
    assert.deepEqual(clicks[0], { elementText: "Delete" });
    // `text-transform` text is what the runner matches.
    assert.deepEqual(clicks[1], { elementText: "SAVE" });
    // The other button's accessible name is also "Close", so elementAria would find two.
    assert.ok(!("elementAria" in clicks[2]), JSON.stringify(clicks[2]));
    assert.ok(!events.some((e) => "ref" in e || "candidates" in e), "internal fields leaked");
  });

  // ADR 01270: a pick's match counts are what the runner's find counts.
  it("counts a pick's matches with the runner's find", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const picks = [];
    try {
      await runner.url(`${base}/finder.html`);
      await drainPage(runner);
      for (const n of [1, 3]) {
        await runner.execute("window.__ddRecorder.pick()");
        await (await runner.$(`button:nth-of-type(${n})`)).click();
        picks.push(...(await drainPage(runner)).filter((e) => e.type === "pick"));
      }
    } finally {
      await cleanup();
    }
    const count = (pick, kind) => pick.element.locators.find((l) => l.kind === kind).matches;
    assert.equal(count(picks[0], "text"), 1, "the hidden twin counted");
    assert.equal(count(picks[1], "aria"), 2, "the other accessible name didn't count");
    assert.ok(!picks.some((e) => "ref" in e), "internal fields leaked");
  });

  it("checks locators of events sent over the BiDi channel too", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const sent = [];
    let events;
    try {
      await preloadRecorder(runner, (event) => sent.push(event));
      await runner.url(`${base}/finder.html`);
      await (await runner.$("button[aria-label=Close]")).click();
      await runner.waitUntil(async () => sent.some((e) => e.type === "click"));
      events = await checkLocators(runner, sent);
    } finally {
      await cleanup();
    }
    const click = events.find((e) => e.type === "click").locator;
    assert.ok(!("elementAria" in click), JSON.stringify(click));
  });

  // ADR 01289: only a `window.close()` the browser accepted is the page's own close.
  it("reports a page's `window.close()` only when the browser accepts it", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const sent = [];
    try {
      await preloadRecorder(runner, (event, context) => sent.push({ ...event, context }));
      await runner.url(`${base}/finder.html`);
      await runner.url(`${base}/two.html?n=1`);
      const page = await runner.getWindowHandle();
      await runner.waitUntil(async () => sent.some((e) => e.type === "navigate" && /two\.html/.test(e.url)), { timeout: 10000 });
      // A tab with more than one page in its history, not opened by a script: the browser refuses.
      await runner.execute("window.close();");
      await new Promise((r) => setTimeout(r, 500));
      assert.deepEqual(await runner.getWindowHandles(), [page], "the browser refused the close");
      assert.deepEqual(sent.filter((e) => e.type === "closing"), []);
      // A tab the page opened: the browser closes it.
      await runner.execute("window.open('/receipt.html?id=1');");
      await runner.waitUntil(async () => (await runner.getWindowHandles()).length === 2, { timeout: 10000 });
      const opened = (await runner.getWindowHandles()).find((h) => h !== page);
      await runner.waitUntil(async () => sent.some((e) => e.type === "navigate" && e.context === opened), { timeout: 10000 });
      await runner.switchToWindow(opened);
      await runner.execute("window.close();");
      await runner.waitUntil(async () => sent.some((e) => e.type === "closing"), { timeout: 10000 });
      assert.deepEqual(sent.filter((e) => e.type === "closing").map((e) => e.context), [opened]);
      await runner.switchToWindow(page);
    } finally {
      await cleanup();
    }
  });

  it("doesn't promote a locator that matched two elements when clicked", async function () {
    const { runner, cleanup } = await getRunner({ headless: true });
    const events = [];
    try {
      await runner.url(`${base}/twin.html`);
      events.push(...(await drainPage(runner)));
      await (await runner.$("button=Act")).click();
      events.push(...(await drainPage(runner)));
    } finally {
      await cleanup();
    }
    const click = events.find((e) => e.type === "click").locator;
    assert.deepEqual(click, { elementText: "Act" });
  });

  // A trusted click in a tab's page over BiDi, as a user's would be, without moving the
  // session: only the recording decides which tab the session is in (ADR 01289).
  const inTabs = (current) => {
    const value = async (context, fn, ...args) =>
      (
        await current().scriptCallFunction({
          functionDeclaration: fn,
          target: { context },
          awaitPromise: false,
          arguments: args.map((v) => ({ type: "string", value: v })),
        })
      ).result;
    const clickIn = async (context, selector) => {
      const { sharedId } = await value(context, "(s) => document.querySelector(s)", selector);
      await current().inputPerformActions({
        context,
        actions: [
          {
            type: "pointer",
            id: "mouse",
            parameters: { pointerType: "mouse" },
            actions: [
              { type: "pointerMove", x: 0, y: 0, origin: { type: "element", element: { sharedId } } },
              { type: "pointerDown", button: 0 },
              { type: "pointerUp", button: 0 },
            ],
          },
        ],
      });
    };
    const ready = (context) => current().waitUntil(async () => (await value(context, "() => !!window.__ddRecorder")).value, { timeout: 10000 });
    return { clickIn, ready };
  };

  // ADR 01289: `record` follows a tab the page opens, and its steps there carry `surface`.
  it("records in a tab a target=_blank link opens, with `surface`, and replays the saved spec", async function () {
    const { runRecording } = await import("../dist/recorder/record.js");
    const output = path.join(dir, "tabs.spec.json");
    fs.rmSync(output, { force: true }); // A retry finds the first try's file.
    let runner;
    let failure;
    const { clickIn, ready } = inTabs(() => runner);
    const act = async () => {
      const page = await runner.getWindowHandle();
      await ready(page);
      await clickIn(page, "#open");
      await runner.waitUntil(async () => (await runner.getWindowHandles()).length === 2, { timeout: 10000 });
      const tab = (await runner.getWindowHandles()).find((h) => h !== page);
      // The recording installs its capture in the new tab.
      await ready(tab);
      await clickIn(tab, "#print");
      // The recording moves the session to the tab the user acts in.
      await runner.waitUntil(async () => (await runner.getWindowHandle()) === tab, { timeout: 10000 });
      await clickIn(page, "#done");
      await runner.waitUntil(async () => (await runner.getWindowHandle()) === page, { timeout: 10000 });
    };
    const code = await runRecording(
      { url: `${base}/opener.html`, output, yes: true, quiet: true },
      {
        getRunner: async () => {
          const got = await getRunner({ headless: true });
          runner = got.runner;
          return got;
        },
        // A failed act stops the recording and fails the test after it, rather than
        // rejecting where nothing awaits it, which left the recording running forever.
        waitForStop: () => act().catch((error) => (failure = error)),
        interactive: false,
        log: () => {},
        diag: () => {},
        pollMs: 50,
      }
    );
    if (failure) throw failure;
    assert.equal(code, 0);
    const spec = JSON.parse(fs.readFileSync(output, "utf8"));
    const steps = spec.tests[0].steps;
    assert.deepEqual(steps, [
      { goTo: `${base}/opener.html` },
      { click: { elementId: "open" } },
      { click: { elementId: "print", surface: { browser: "chrome", tab: { url: `${base}/receipt.html` } } } },
      { click: { elementId: "done", surface: { browser: "chrome", tab: 0 } } },
    ]);
    steps.push(
      { find: { elementText: "Done" } },
      { find: { elementText: "Printed", surface: { browser: "chrome", tab: { url: `${base}/receipt.html` } } } }
    );
    fs.writeFileSync(output, JSON.stringify(spec));
    const result = await runTests({ input: output, logLevel: "error", output: dir });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    assert.equal(result.summary.specs.pass, 1);
  });

  // ADR 01289: a tab the user opens replays as a `goTo` with `newTab`, and tabs whose URLs
  // differ only in their query are told apart by `index`.
  it("records a tab the user opened, and tabs that share a URL, and replays the saved spec", async function () {
    const { runRecording } = await import("../dist/recorder/record.js");
    const output = path.join(dir, "user-tab.spec.json");
    fs.rmSync(output, { force: true }); // A retry finds the first try's file.
    let runner;
    let failure;
    const { clickIn, ready } = inTabs(() => runner);
    const act = async () => {
      const page = await runner.getWindowHandle();
      await ready(page);
      // As the user opens a tab from the tab bar and goes to a page.
      const { context: mine } = await runner.browsingContextCreate({ type: "tab", background: true });
      await runner.browsingContextNavigate({ context: mine, url: `${base}/receipt.html?id=1`, wait: "complete" });
      await ready(mine);
      await clickIn(mine, "#print");
      await runner.waitUntil(async () => (await runner.getWindowHandle()) === mine, { timeout: 10000 });
      // The page opens a tab whose URL differs only in its query.
      await clickIn(page, "#open");
      await runner.waitUntil(async () => (await runner.getWindowHandles()).length === 3, { timeout: 10000 });
      const opened = (await runner.getWindowHandles()).find((h) => h !== page && h !== mine);
      await ready(opened);
      await clickIn(opened, "#print");
      await runner.waitUntil(async () => (await runner.getWindowHandle()) === opened, { timeout: 10000 });
    };
    const code = await runRecording(
      { url: `${base}/opener.html`, output, yes: true, quiet: true },
      {
        getRunner: async () => {
          const got = await getRunner({ headless: true });
          runner = got.runner;
          return got;
        },
        waitForStop: () => act().catch((error) => (failure = error)),
        interactive: false,
        log: () => {},
        diag: () => {},
        pollMs: 50,
      }
    );
    if (failure) throw failure;
    assert.equal(code, 0);
    const spec = JSON.parse(fs.readFileSync(output, "utf8"));
    const steps = spec.tests[0].steps;
    const receipt = (index) => ({ browser: "chrome", tab: { url: `${base}/receipt.html`, index } });
    assert.deepEqual(steps, [
      { goTo: `${base}/opener.html` },
      { goTo: { url: `${base}/receipt.html?id=1`, newTab: true } },
      { click: { elementId: "print" } },
      { click: { elementId: "open", surface: { browser: "chrome", tab: 0 } } },
      { click: { elementId: "print", surface: receipt(2) } },
    ]);
    steps.push(
      { find: { elementText: "Printed", surface: receipt(1) } },
      { find: { elementText: "Printed", surface: receipt(2) } }
    );
    fs.writeFileSync(output, JSON.stringify(spec));
    const result = await runTests({ input: output, logLevel: "error", output: dir });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    assert.equal(result.summary.specs.pass, 1);
  });

  // ADR 01289: a tab the user closes replays as a `closeSurface` naming it, so later tabs keep their places.
  it("records closing a tab as `closeSurface`, and replays the saved spec", async function () {
    const { runRecording } = await import("../dist/recorder/record.js");
    const output = path.join(dir, "close-tab.spec.json");
    fs.rmSync(output, { force: true }); // A retry finds the first try's file.
    let runner;
    let failure;
    // The tab the user closes, and whether the recording has marked its close.
    let mine;
    let closeSeen = false;
    let goneLists = 0;
    const { clickIn, ready } = inTabs(() => runner);
    const act = async () => {
      const page = await runner.getWindowHandle();
      await ready(page);
      ({ context: mine } = await runner.browsingContextCreate({ type: "tab", background: true }));
      await runner.browsingContextNavigate({ context: mine, url: `${base}/receipt.html?id=1`, wait: "complete" });
      await ready(mine);
      await clickIn(mine, "#print");
      await runner.waitUntil(async () => (await runner.getWindowHandle()) === mine, { timeout: 10000 });
      await clickIn(page, "#open");
      await runner.waitUntil(async () => (await runner.getWindowHandles()).length === 3, { timeout: 10000 });
      const opened = (await runner.getWindowHandles()).find((h) => h !== page && h !== mine);
      await ready(opened);
      // As the user closes the tab with its close button.
      closeSeen = false;
      goneLists = 0;
      await runner.browsingContextClose({ context: mine });
      // The recording marks the close in the poll that finds the tab gone: wait for that poll, before the next click.
      await runner.waitUntil(async () => closeSeen, { timeout: 10000 });
      await clickIn(opened, "#print");
      await runner.waitUntil(async () => (await runner.getWindowHandle()) === opened, { timeout: 10000 });
    };
    const code = await runRecording(
      { url: `${base}/opener.html`, output, yes: true, quiet: true },
      {
        getRunner: async () => {
          const got = await getRunner({ headless: true });
          runner = got.runner;
          // While recording, only the poll's tab follower and its closed-page check list tabs, and the
          // check runs only after a follower in the same poll. Either way, by the second listing without
          // the closed tab, a follower has seen it gone and marked its close, synchronously after its
          // listing returns: `setImmediate` lets that finish first.
          runner.overwriteCommand("getWindowHandles", async (original) => {
            const handles = await original();
            if (mine && !handles.includes(mine) && ++goneLists === 2) setImmediate(() => (closeSeen = true));
            return handles;
          });
          return got;
        },
        waitForStop: () => act().catch((error) => (failure = error)),
        interactive: false,
        log: () => {},
        diag: () => {},
        pollMs: 50,
      }
    );
    if (failure) throw failure;
    assert.equal(code, 0);
    const spec = JSON.parse(fs.readFileSync(output, "utf8"));
    const steps = spec.tests[0].steps;
    const receipt = { browser: "chrome", tab: { url: `${base}/receipt.html` } };
    assert.deepEqual(steps, [
      { goTo: `${base}/opener.html` },
      { goTo: { url: `${base}/receipt.html?id=1`, newTab: true } },
      { click: { elementId: "print" } },
      { click: { elementId: "open", surface: { browser: "chrome", tab: 0 } } },
      { closeSurface: { browser: "chrome", tab: { url: `${base}/receipt.html`, index: 1 } } },
      { click: { elementId: "print", surface: receipt } },
    ]);
    // The tab left after the close is the receipt the page opened, `id=7`.
    steps.push({ find: { elementText: "Printed", surface: receipt } }, { find: { elementText: "Receipt 7", surface: receipt } });
    fs.writeFileSync(output, JSON.stringify(spec));
    const result = await runTests({ input: output, logLevel: "error", output: dir });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    assert.equal(result.summary.specs.pass, 1);
    // The step closed a tab, rather than finding none to close.
    const closing = result.specs[0].tests[0].contexts[0].steps.find((s) => s.closeSurface);
    assert.equal(closing.outputs.closedCount, 1, JSON.stringify(closing));
  });

  // ADR 01289: `inspect --stdio` sees into iframes, lists and switches tabs, and saves a spec that replays.
  it("inspects iframes and tabs over --stdio, and saves a spec that replays", async function () {
    const { runInspect } = await import("../dist/recorder/inspect/run.js");
    const { createEngine } = await import("../dist/recorder/inspect/engine.js");
    const { PassThrough } = await import("node:stream");
    const readline = await import("node:readline");
    const output = path.join(dir, "inspect-tabs.spec.json");
    fs.rmSync(output, { force: true }); // A retry finds the first try's file.
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const replies = readline.createInterface({ input: stdout })[Symbol.asyncIterator]();
    const next = async () => JSON.parse((await replies.next()).value);
    let id = 0;
    const send = async (request) => {
      stdin.write(JSON.stringify({ id: ++id, ...request }) + "\n");
      const reply = await next();
      assert.equal(reply.id, id);
      return reply;
    };
    const ok = async (request) => {
      const reply = await send(request);
      assert.equal(reply.ok, true, JSON.stringify(reply));
      return reply.result;
    };
    const done = runInspect(
      { url: `${base}/shop.html`, output, quiet: true },
      { createEngine, stdin, stdout, stderr: new PassThrough(), diag: () => {} }
    );
    try {
      assert.equal((await next()).event, "ready");
      const flat = (nodes) => nodes.flatMap((n) => [n, ...flat(n.children)]);
      // A frame loads after the page: read until both frames show their Pay button.
      let nodes = [];
      const pays = () => flat(nodes).filter((n) => n.id === "pay");
      for (let tries = 0; tries < 50 && pays().length < 2; tries++) {
        if (tries) await new Promise((r) => setTimeout(r, 200));
        nodes = await ok({ op: "tree" });
      }
      assert.deepEqual(pays().map((n) => n.frame), ["#checkout", ["#xo", "#inner"]]);
      const frame = flat(nodes).find((n) => n.id === "checkout");
      assert.equal(frame.role, "iframe");
      assert.equal(frame.frame, undefined);
      assert.ok(pays()[0].bounds.x >= frame.bounds.x && pays()[0].bounds.y >= frame.bounds.y, "frame bounds are on the page");
      // `query` searches inside the frame it's given, cross-origin too.
      const [row] = await ok({ op: "query", elementId: "pay", frame: "#checkout" });
      assert.deepEqual([row.ref, row.matches, row.element.frame], [pays()[0].ref, 1, "#checkout"]);
      const [cross] = await ok({ op: "query", elementId: "pay", frame: ["#xo", "#inner"] });
      assert.deepEqual(cross.element.frame, ["#xo", "#inner"]);
      assert.deepEqual(await ok({ op: "query", elementId: "pay" }), []);
      assert.equal((await send({ op: "query", elementId: "pay", frame: "#nope" })).message, "Couldn't find frame `#nope`.");
      // `suggest` gives steps with the element's `frame`.
      const { locator, groups } = await ok({ op: "suggest", ref: row.ref });
      assert.deepEqual(locator, { elementId: "pay", frame: "#checkout" });
      const action = (id) => groups.flatMap((g) => g.actions).find((a) => a.id === id).step;
      assert.deepEqual(action("click"), { click: { elementId: "pay", frame: "#checkout" } });
      await ok({ op: "do", step: { type: { keys: "4242", elementId: "card", frame: "#checkout" } } });
      await ok({ op: "do", step: action("click") });
      await ok({ op: "do", step: { find: { elementText: "Paid 4242", frame: "#checkout" } } });
      // A click opens a tab; `tabs` lists it, and `tab` makes it the one reads use.
      await ok({ op: "do", step: { click: { elementId: "open" } } });
      let tabs;
      for (let tries = 0; tries < 50 && tabs?.length !== 2; tries++) {
        if (tries) await new Promise((r) => setTimeout(r, 200));
        tabs = await ok({ op: "tabs" });
      }
      assert.deepEqual(tabs.map((t) => [t.tab, t.title, t.active]), [[0, "Shop", true], [1, "Receipt", false]]);
      assert.deepEqual(await ok({ op: "tab", tab: 1 }), { tab: 1, title: "Receipt", url: `${base}/receipt.html?id=7#top` });
      const print = flat(await ok({ op: "tree" })).find((n) => n.id === "print");
      // Past the first tab, suggested steps name their tab by URL.
      const suggested = await ok({ op: "suggest", ref: print.ref });
      const click = suggested.groups.flatMap((g) => g.actions).find((a) => a.id === "click").step;
      const surface = { browser: "chrome", tab: { url: `${base}/receipt.html` } };
      assert.deepEqual(click, { click: { elementId: "print", surface } });
      await ok({ op: "do", step: click });
      await ok({ op: "do", step: { find: { elementText: "Printed" } } });
      // A step's `surface.tab` moves the inspected tab, and the reply says where.
      const back = await ok({ op: "do", step: { find: { elementId: "open", surface: { browser: "chrome", tab: 0 } } } });
      assert.deepEqual([back.tab, back.title], [0, "Shop"]);
      assert.equal((await send({ op: "tab", tab: { title: "Nope" } })).message, 'Couldn\'t find tab `{"title":"Nope"}`. Send `tabs` to list them.');
      // The tree names each frame as a recording does ("names each frame by id, ..." below).
      await ok({ op: "do", step: { goTo: `${base}/frames.html` }, add: false });
      for (let tries = 0; tries < 50 && pays().length < 6; tries++) {
        if (tries) await new Promise((r) => setTimeout(r, 200));
        nodes = await ok({ op: "tree" });
      }
      assert.deepEqual(pays().map((n) => n.frame), [
        "#checkout",
        'iframe[name="widget"]',
        'iframe[title="Help"]',
        'iframe[src="/pay.html?s"]',
        "div > iframe",
        "p > iframe",
      ]);
      await ok({ op: "save" });
      await ok({ op: "close" });
      assert.equal(await done, 0);
    } finally {
      stdin.end();
      await done.catch(() => {});
    }
    const spec = JSON.parse(fs.readFileSync(output, "utf8"));
    assert.equal(validate({ schemaKey: "spec_v3", object: spec }).valid, true);
    const result = await runTests({ input: output, logLevel: "error", output: dir });
    assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    assert.equal(result.summary.specs.pass, 1);
  });

  // ADR 01289: the capture runs in every frame, and the top frame records what
  // happens inside one with its `frame`.
  describe("inside iframes", function () {
    // Acts inside `frame` as a user would, then comes back to the top page.
    const inFrame = async (runner, frame, act) => {
      const entered = await enterFrames({ driver: runner, frame, timeout: 10000 });
      assert.equal(entered.error, undefined, entered.error);
      try {
        await act(entered.scope);
      } finally {
        await entered.leave();
      }
    };
    // Drains until `done` holds for what's recorded: a frame's events arrive a moment later.
    const drainUntil = async (runner, events, done) => {
      await runner.waitUntil(async () => (events.push(...(await drainPage(runner))), done(events)), { timeout: 10000 });
      return events;
    };
    const start = async (runner, page) => {
      // Scoped to the page's window, as the CLI scopes it: its frames must still record.
      await preloadRecorder(runner, undefined, await runner.getWindowHandle());
      await runner.url(`${base}${page}`);
    };
    const clicks = (events) => events.filter((e) => e.type === "click");

    it("records a click and typing in a same-origin iframe with `frame`, and replays them", async function () {
      const { runner, cleanup } = await getRunner({ headless: true });
      const events = [];
      try {
        await start(runner, "/frames.html");
        await inFrame(runner, "#checkout", async (frame) => {
          await (await frame.$("#card")).setValue("4242");
          await (await frame.$("#pay")).click();
        });
        await drainUntil(runner, events, (e) => clicks(e).length === 1);
      } finally {
        await cleanup();
      }
      assert.ok(!events.some((e) => "ref" in e || "candidates" in e), "internal fields leaked");
      const spec = buildSpec(events, `${base}/frames.html`);
      assert.deepEqual(spec.tests[0].steps, [
        { goTo: `${base}/frames.html` },
        { type: { keys: "4242", elementId: "card", frame: "#checkout" } },
        { click: { elementId: "pay", frame: "#checkout" } },
      ]);
      assert.equal(validate({ schemaKey: "spec_v3", object: spec }).valid, true);
      spec.tests[0].steps.push({ find: { elementText: "Paid 4242", frame: "#checkout" } });
      const file = path.join(dir, "frames.spec.json");
      fs.writeFileSync(file, JSON.stringify(spec));
      const result = await runTests({ input: file, logLevel: "error", output: dir });
      assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
      assert.equal(result.summary.specs.pass, 1);
    });

    it("records a key in an iframe's text field with its `frame`, and on a control without clicking it on replay", async function () {
      const { runner, cleanup } = await getRunner({ headless: true });
      const events = [];
      try {
        await start(runner, "/frames.html");
        await inFrame(runner, "#checkout", async (frame) => {
          await frame.execute(() => document.getElementById("card").focus());
          // Tab from the card field moves focus to Pay; Tab again leaves it.
          await runner.keys("Tab");
          await runner.keys("Tab");
        });
        await drainUntil(runner, events, (e) => e.filter((x) => x.type === "key").length === 2);
      } finally {
        await cleanup();
      }
      const spec = buildSpec(events, `${base}/frames.html`);
      // A located `type` clicks its element first: on Pay, that would pay. A key on a control
      // records no locator, so it has no `frame` and presses the key wherever replay has focus.
      assert.deepEqual(spec.tests[0].steps, [
        { goTo: `${base}/frames.html` },
        { type: { keys: "$TAB$", elementId: "card", frame: "#checkout" } },
        { type: { keys: "$TAB$" } },
      ]);
      // Replay didn't activate Pay.
      spec.tests[0].steps.push({
        runBrowserScript: { script: "return document.querySelector('#checkout').contentDocument.querySelector('#out').textContent;", output: "/^$/" },
      });
      const file = path.join(dir, "frame-key.spec.json");
      fs.writeFileSync(file, JSON.stringify(spec));
      const result = await runTests({ input: file, logLevel: "error", output: dir });
      assert.equal(result.summary.specs.fail, 0, JSON.stringify(result.specs, null, 2));
    });

    it("names each frame by id, then name, title, src, and CSS path", async function () {
      const { runner, cleanup } = await getRunner({ headless: true });
      const events = [];
      // Each iframe by position, so the test doesn't assume the selector it checks,
      // and the `frame` its click should record.
      const expected = [
        ["body > iframe:nth-of-type(1)", "#checkout"],
        ["body > iframe:nth-of-type(2)", 'iframe[name="widget"]'],
        ["body > iframe:nth-of-type(3)", 'iframe[title="Help"]'],
        ["body > iframe:nth-of-type(4)", 'iframe[src="/pay.html?s"]'],
        ["body > p > iframe", "p > iframe"],
      ];
      try {
        await start(runner, "/frames.html");
        for (const [n, [position]] of expected.entries()) {
          await inFrame(runner, position, async (frame) => (await frame.$("#pay")).click());
          await drainUntil(runner, events, (e) => clicks(e).length === n + 1);
        }
      } finally {
        await cleanup();
      }
      assert.deepEqual(
        clicks(events).map((e) => e.frame),
        expected.map(([, frame]) => frame)
      );
    });

    it("records a nested frame as a list, outer to inner", async function () {
      const { runner, cleanup } = await getRunner({ headless: true });
      const events = [];
      try {
        await start(runner, "/nest.html");
        await inFrame(runner, ["#outer", "#inner"], async (frame) => (await frame.$("#pay")).click());
        await drainUntil(runner, events, (e) => clicks(e).length === 1);
      } finally {
        await cleanup();
      }
      assert.deepEqual(clicks(events)[0].frame, ["#outer", "#inner"]);
    });

    it("records inside a cross-origin frame and its own frame, checking locators there", async function () {
      const { runner, cleanup } = await getRunner({ headless: true });
      const events = [];
      try {
        await start(runner, "/cross.html");
        await inFrame(runner, ["#xo", "#inner"], async (frame) => {
          await (await frame.$("#pay")).click();
          await (await frame.$("button[aria-label=Close]")).click();
        });
        await drainUntil(runner, events, (e) => clicks(e).length === 2);
      } finally {
        await cleanup();
      }
      const [pay, close] = clicks(events);
      assert.deepEqual(pay.frame, ["#xo", "#inner"]);
      assert.deepEqual(pay.locator, { elementId: "pay" });
      // Checked with the runner's find inside the frame, which doesn't find it by `elementAria`.
      assert.ok(!("elementAria" in close.locator), JSON.stringify(close.locator));
      assert.deepEqual(close.frame, ["#xo", "#inner"]);
    });

    it("doesn't choose `elementAria` inside a cross-origin frame, even unchecked, as the extension records", async function () {
      const { runner, cleanup } = await getRunner({ headless: true });
      const raw = [];
      try {
        await start(runner, "/cross.html");
        await inFrame(runner, ["#xo", "#inner"], async (frame) => {
          await (await frame.$("button[aria-label=Close]")).click();
        });
        // The capture's own buffer, before the runner checks anything.
        await runner.waitUntil(async () => (raw.push(...((await runner.execute("return window.__ddRecorder ? window.__ddRecorder.drain() : [];")) || [])), clicks(raw).length === 1), { timeout: 10000 });
      } finally {
        await cleanup();
      }
      const [close] = clicks(raw);
      assert.deepEqual(close.frame, ["#xo", "#inner"]);
      assert.ok(!("elementAria" in close.locator), JSON.stringify(close.locator));
    });

    it("picks inside a frame, reports its `frame`, counts there, and then records again", async function () {
      const { runner, cleanup } = await getRunner({ headless: true });
      const events = [];
      try {
        await start(runner, "/cross.html");
        await runner.execute("window.__ddRecorder.pick()");
        await inFrame(runner, ["#xo", "#inner"], async (frame) => {
          // The pick reaches each frame by message.
          const picking = () => frame.execute("return !!(window.__ddRecorder && window.__ddRecorder.picking);");
          for (let tries = 0; tries < 100 && !(await picking()); tries++) await new Promise((resolve) => setTimeout(resolve, 100));
          assert.equal(await picking(), true, "the inner frame never started picking");
          await (await frame.$("#pay")).click();
          // The pick click didn't reach the page; the next click does, and records.
          assert.equal(await (await frame.$("#out")).getText(), "");
          await (await frame.$("#pay")).click();
          assert.equal(await (await frame.$("#out")).getText(), "Paid");
        });
        await drainUntil(runner, events, (e) => clicks(e).length === 1);
      } finally {
        await cleanup();
      }
      const pick = events.find((e) => e.type === "pick");
      assert.ok(pick, JSON.stringify(events));
      assert.deepEqual(pick.element.frame, ["#xo", "#inner"]);
      // The runner's count inside the frame: the top page has no `#pay`.
      assert.equal(pick.element.locators.find((l) => l.kind === "id").matches, 1, "not counted inside the frame");
      assert.deepEqual(clicks(events)[0].frame, ["#xo", "#inner"]);
      assert.ok(!("ref" in pick), "internal fields leaked");
      assert.deepEqual(events.filter((e) => e.type !== "navigate").map((e) => e.type), ["pick", "click"]);
    });
  });
});
