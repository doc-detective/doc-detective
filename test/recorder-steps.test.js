// eventsToSteps: raw recorder events -> v3 steps (ADR 01288).
import assert from "node:assert/strict";

let eventsToSteps;

describe("recorder eventsToSteps", function () {
  before(async function () {
    ({ eventsToSteps } = await import("../dist/recorder/steps.js"));
  });

  const nav = (url) => ({ type: "navigate", url });
  const click = (locator) => ({ type: "click", locator });
  const input = (locator, value, password) => ({ type: "input", locator, value, password });
  const key = (k, locator) => ({ type: "key", key: k, locator });

  it("turns the first navigate into goTo and clicks into click steps", function () {
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), click({ elementText: "Sign in" })]),
      [{ goTo: "http://a/" }, { click: { elementText: "Sign in" } }]
    );
  });

  it("records a file: page as a valid goTo (ADR 01286)", async function () {
    const { validate } = await import("../dist/common/src/validate.js");
    const steps = eventsToSteps([nav("file:///C:/docs/page.html"), click({ elementText: "Next" })]);
    assert.deepEqual(steps[0], { goTo: "file:///C:/docs/page.html" });
    const checked = validate({ schemaKey: "test_v3", object: { steps } });
    assert.equal(checked.valid, true, checked.errors);
  });

  it("drops a navigate caused by a click or key since the last navigate", function () {
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), click({ elementText: "Next" }), nav("http://a/2")]),
      [{ goTo: "http://a/" }, { click: { elementText: "Next" } }]
    );
  });

  it("keeps a navigate with no interaction since the last navigate", function () {
    assert.deepEqual(eventsToSteps([nav("http://a/"), nav("http://b/")]), [
      { goTo: "http://a/" },
      { goTo: "http://b/" },
    ]);
  });

  it("collapses input into one type step with the final value and folds a special key in", function () {
    const q = { selector: "#q" };
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), input(q, "h"), input(q, "hello"), key("Enter", q)]),
      [{ goTo: "http://a/" }, { type: { keys: ["hello", "$ENTER$"], selector: "#q" } }]
    );
  });

  it("splits typing in different fields and emits a lone special key as its own type step", function () {
    assert.deepEqual(
      eventsToSteps([
        input({ elementId: "a" }, "x"),
        input({ elementId: "b" }, "y"),
        key("Escape", { elementId: "c" }),
      ]),
      [
        { type: { keys: "x", elementId: "a" } },
        { type: { keys: "y", elementId: "b" } },
        { type: { keys: "$ESCAPE$", elementId: "c" } },
      ]
    );
  });

  it("keeps typed dollar signs from forming a key token or a variable", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "t" }, "$HOME$")]), [
      { type: { keys: ["$", "HOME", "$"], elementId: "t" } },
    ]);
    assert.deepEqual(eventsToSteps([input({ elementId: "t" }, "pay $5 to $PATH"), key("Enter", { elementId: "t" })]), [
      { type: { keys: ["pay ", "$", "5 to ", "$", "PATH", "$ENTER$"], elementId: "t" } },
    ]);
  });

  it("never records a password value", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "pw" }, "hunter2", true)]), [
      { type: { keys: "$PASSWORD", elementId: "pw" } },
    ]);
  });

  it("skips empty input and unknown events", function () {
    assert.deepEqual(eventsToSteps([input({ elementId: "a" }, ""), { type: "bogus" }]), []);
  });

  it("keeps a navigate the page didn't cause, even after an interaction", function () {
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), click({ elementText: "Next" }), { ...nav("http://b/"), direct: true }]),
      [{ goTo: "http://a/" }, { click: { elementText: "Next" } }, { goTo: "http://b/" }]
    );
  });

  it("keeps a navigate that follows input rather than a click or Enter", function () {
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([nav("http://a/"), input(q, "x"), nav("http://a/b"), click({ elementText: "Go" })]),
      [{ goTo: "http://a/" }, { type: { keys: "x", elementId: "q" } }, { goTo: "http://a/b" }, { click: { elementText: "Go" } }]
    );
  });

  it("drops a navigate that follows Enter in a field", function () {
    const q = { elementId: "q" };
    assert.deepEqual(eventsToSteps([nav("http://a/"), input(q, "x"), key("Enter", q), nav("http://a/s")]), [
      { goTo: "http://a/" },
      { type: { keys: ["x", "$ENTER$"], elementId: "q" } },
    ]);
  });

  it("keeps a navigate long after the click before it", function () {
    assert.deepEqual(
      eventsToSteps([
        { ...nav("http://a/"), at: 0 },
        { ...click({ elementText: "Open" }), at: 1000, navigates: true },
        { ...nav("http://a/b"), at: 60000 },
      ]),
      [{ goTo: "http://a/" }, { click: { elementText: "Open" } }, { goTo: "http://a/b" }]
    );
  });

  it("keeps a timer redirect right after a click on a control that doesn't navigate", function () {
    assert.deepEqual(
      eventsToSteps([
        { ...nav("http://a/"), at: 0 },
        { ...click({ elementText: "Preview" }), at: 1000, navigates: false },
        { ...nav("http://a/b"), at: 2000 },
      ]),
      [{ goTo: "http://a/" }, { click: { elementText: "Preview" } }, { goTo: "http://a/b" }]
    );
  });

  it("drops the navigate right after a link click or a form's Enter", function () {
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([
        { ...nav("http://a/"), at: 0 },
        { ...click({ elementText: "Next" }), at: 1000, navigates: true },
        { ...nav("http://a/2"), at: 1500 },
        { ...input(q, "x"), at: 2000 },
        { ...key("Enter", q), at: 2100, navigates: true },
        { ...nav("http://a/s"), at: 2600 },
      ]),
      [{ goTo: "http://a/" }, { click: { elementText: "Next" } }, { type: { keys: ["x", "$ENTER$"], elementId: "q" } }]
    );
  });

  it("presses a key outside a text field without locating an element", function () {
    assert.deepEqual(eventsToSteps([{ type: "key", key: "Escape" }]), [{ type: { keys: "$ESCAPE$" } }]);
  });

  const DEL = (n) => [...Array(n).fill("$DELETE$"), ...Array(n).fill("$BACKSPACE$")];

  it("deletes what a field held before typing its new value", function () {
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([
        { ...input(q, ""), before: 3 },
        { ...input(q, "n"), before: 0 },
        { ...input(q, "new"), before: 2 },
        key("Enter", q),
      ]),
      [{ type: { keys: [...DEL(3), "new", "$ENTER$"], elementId: "q" } }]
    );
  });

  it("replaces a field's value when a later edit returns to it", function () {
    const a = { elementId: "a" };
    assert.deepEqual(
      eventsToSteps([
        { ...input(a, "x"), before: 0 },
        { ...input({ elementId: "b" }, "y"), before: 0 },
        { ...input(a, "xz"), before: 1 },
      ]),
      [
        { type: { keys: "x", elementId: "a" } },
        { type: { keys: "y", elementId: "b" } },
        { type: { keys: [...DEL(1), "xz"], elementId: "a" } },
      ]
    );
  });

  it("keeps a clear that undoes an earlier value", function () {
    const a = { elementId: "a" };
    assert.deepEqual(
      eventsToSteps([
        { ...input(a, "x"), before: 0 },
        click({ elementText: "Preview" }),
        { ...input(a, ""), before: 1 },
      ]),
      [
        { type: { keys: "x", elementId: "a" } },
        { click: { elementText: "Preview" } },
        { type: { keys: DEL(1), elementId: "a" } },
      ]
    );
  });

  describe("password variables (ADR 01272)", function () {
    const pw = (locator, field) => ({ type: "input", locator, value: "", password: true, field });
    const keysOf = (steps) => steps.filter((s) => s.type).map((s) => s.type.keys);

    it("types `$PASSWORD` for the first password field", function () {
      assert.deepEqual(keysOf(eventsToSteps([pw({ elementId: "pw" }, { id: "pw" })])), ["$PASSWORD"]);
    });

    for (const [field, expected] of [
      [{ id: "confirmPassword" }, "CONFIRM_PASSWORD"],
      [{ name: "pin" }, "PIN_PASSWORD"],
      [{ id: "com.android.settings:id/password_entry" }, "PASSWORD_ENTRY"],
      [{ id: "104", name: "Admin key" }, "ADMIN_KEY_PASSWORD"],
      [{ id: "2fa-code" }, "FIELD_2FA_CODE_PASSWORD"],
      [{ name: "  ::  " }, "PASSWORD_2"],
      [{}, "PASSWORD_2"],
    ]) {
      it(`names a later field ${JSON.stringify(field)} \`${expected}\``, function () {
        const steps = eventsToSteps([pw({ elementId: "first" }, { id: "first" }), pw({ elementId: "second" }, field)]);
        assert.deepEqual(keysOf(steps), ["$PASSWORD", `$${expected}`]);
      });
    }

    it("gives the same locator on a later page its own variable", function () {
      const steps = eventsToSteps([
        nav("http://a/"),
        pw({ elementId: "password" }, { id: "password" }),
        { ...nav("http://b/"), direct: true },
        pw({ elementId: "password" }, { id: "password" }),
      ]);
      assert.deepEqual(keysOf(steps), ["$PASSWORD", "$PASSWORD_2"]);
    });

    it("gives the same locator in another frame or tab its own variable, and reuses each", function () {
      const at = (event, extra) => ({ ...event, ...extra });
      const field = () => pw({ elementId: "pw" }, { id: "pw" });
      const steps = eventsToSteps([
        nav("http://a/"),
        field(),
        click({ elementText: "Next" }),
        at(field(), { frame: "#login" }),
        // A second tab on the same page.
        at(nav("http://a/"), { tab: 1 }),
        at(field(), { tab: 1 }),
        click({ elementText: "Back" }),
        field(),
        click({ elementText: "Next" }),
        at(field(), { frame: "#login" }),
        at(field(), { tab: 1 }),
      ]);
      assert.deepEqual(keysOf(steps), ["$PASSWORD", "$PW_PASSWORD", "$PW_PASSWORD_2", "$PASSWORD", "$PW_PASSWORD", "$PW_PASSWORD_2"]);
    });

    it("reuses a field's variable and numbers collisions", function () {
      const steps = eventsToSteps([
        pw({ elementId: "a" }, { id: "a" }),
        pw({ elementId: "b" }, { id: "pinPassword" }),
        click({ elementText: "Back" }),
        pw({ elementId: "a" }, { id: "a" }),
        pw({ elementId: "c" }, { name: "pin password" }),
      ]);
      assert.deepEqual(keysOf(steps), ["$PASSWORD", "$PIN_PASSWORD", "$PASSWORD", "$PIN_PASSWORD_2"]);
    });

    it("gives web and app password events the same steps", function () {
      const web = eventsToSteps([pw({ elementId: "pw" }, { id: "pw" }), pw({ elementId: "confirmPassword" }, { id: "confirmPassword" })]);
      const app = eventsToSteps([pw({ elementId: "pw" }, { id: "pw" }), pw({ elementId: "confirmPassword" }, { id: "confirmPassword", name: "Confirm" })]);
      assert.deepEqual(web, app);
    });
  });

  it("puts a click's `note` in its step's description", function () {
    assert.deepEqual(eventsToSteps([{ ...click({ elementText: "Wi-Fi" }), note: "Checked against the screen before this tap." }]), [
      { description: "Checked against the screen before this tap.", click: { elementText: "Wi-Fi" } },
    ]);
  });

  it("turns a swipe into a directional swipe step that ends the open typing", function () {
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([
        input(q, "a"),
        { type: "swipe", direction: "up", distance: 0.32 },
        input(q, "ab"),
        { type: "swipe", direction: "left", distance: 0.5, surface: { app: "chrome" } },
      ]),
      [
        { type: { keys: "a", elementId: "q" } },
        { swipe: { direction: "up", distance: 0.32 } },
        { type: { keys: "ab", elementId: "q" } },
        { swipe: { direction: "left", distance: 0.5, surface: { app: "chrome" } } },
      ]
    );
  });

  // ADR 01289: an event from inside an iframe carries `frame`, and so does its step.
  it("puts an event's `frame` next to its step's locator", function () {
    const f = (event, frame) => ({ ...event, frame });
    const q = { elementId: "q" };
    assert.deepEqual(
      eventsToSteps([
        f(click({ elementText: "Pay" }), "#checkout"),
        f(input(q, "a"), ["#outer", "#inner"]),
        f(input(q, "ab"), ["#outer", "#inner"]),
        // The same locator in another frame is another field.
        f(input(q, "x"), "#other"),
        f(key("Enter", q), "#other"),
      ]),
      [
        { click: { elementText: "Pay", frame: "#checkout" } },
        { type: { keys: "ab", elementId: "q", frame: ["#outer", "#inner"] } },
        { type: { keys: ["x", "$ENTER$"], elementId: "q", frame: "#other" } },
      ]
    );
  });

  // ADR 01289: an event's `tab` is the tab it happened in; absent is the first tab.
  describe("tabs", function () {
    const t = (event, tab) => ({ ...event, tab });
    const chrome = (tab) => ({ browser: "chrome", tab });

    it("gives the first step in another tab that tab's URL, without query or hash, and none to the steps after it", function () {
      const steps = eventsToSteps([
        nav("http://a/"),
        { ...click({ elementText: "Open" }), navigates: false },
        // The new tab's own page load is the click's result, not a goTo.
        t(nav("http://a/receipt.html?id=7#top"), 1),
        t(click({ elementText: "Print" }), 1),
        t(input({ elementId: "note" }, "hi"), 1),
      ]);
      assert.deepEqual(steps, [
        { goTo: "http://a/" },
        { click: { elementText: "Open" } },
        { click: { elementText: "Print", surface: chrome({ url: "http://a/receipt.html" }) } },
        { type: { keys: "hi", elementId: "note" } },
      ]);
    });

    it("gives a step back in the first tab `tab: 0`, and a later visit to the other tab its URL again", function () {
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          t(nav("http://b/"), 1),
          t(click({ elementText: "B" }), 1),
          input({ elementId: "q" }, "x"),
          key("Enter", { elementId: "q" }),
          t(key("Escape"), 1),
        ]),
        [
          { goTo: "http://a/" },
          { click: { elementText: "B", surface: chrome({ url: "http://b/" }) } },
          { type: { keys: ["x", "$ENTER$"], elementId: "q", surface: chrome(0) } },
          { type: { keys: "$ESCAPE$", surface: chrome({ url: "http://b/" }) } },
        ]
      );
    });

    it("records an address-bar goTo in a followed tab with that tab's `surface`", function () {
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          t(nav("http://b/"), 1),
          t({ ...nav("http://c/?q=1"), direct: true }, 1),
          t(click({ elementText: "C" }), 1),
        ]),
        [
          { goTo: "http://a/" },
          { goTo: { url: "http://c/?q=1", surface: chrome({ url: "http://b/" }) } },
          { click: { elementText: "C" } },
        ]
      );
    });

    it("records an address-bar goTo in a blank tab the page opened, and not the page's own load", function () {
      const at = (event, ms) => ({ ...event, at: ms });
      const opened = [at(nav("http://a/"), 0), at({ ...click({ elementText: "Blank" }), navigates: false }, 100), t(at(nav("about:blank"), 150), 1)];
      // The user types a URL into the blank tab's address bar, seconds later.
      assert.deepEqual(eventsToSteps([...opened, t(at({ ...nav("http://c/"), direct: true }, 5000), 1), t(click({ elementText: "C" }), 1)]), [
        { goTo: "http://a/" },
        { click: { elementText: "Blank" } },
        { goTo: { url: "http://c/", surface: chrome(1) } },
        { click: { elementText: "C" } },
      ]);
      // The page's own load right after its blank first page is the click's.
      assert.deepEqual(eventsToSteps([...opened, t(at({ ...nav("http://c/"), direct: true }, 300), 1), t(click({ elementText: "C" }), 1)]), [
        { goTo: "http://a/" },
        { click: { elementText: "Blank" } },
        { click: { elementText: "C", surface: chrome({ url: "http://c/" }) } },
      ]);
    });

    it("counts blank tabs the page opened, and not blank tabs the user opened, in a later tab's `index`", function () {
      const at = (event, ms) => ({ ...event, at: ms });
      const blank = (opens, tab, ms) => [at({ ...click({ elementText: opens }), navigates: false }, ms), t(at(nav("about:blank"), ms + 50), tab)];
      const typed = (tab) => t(at({ ...nav("http://c/"), direct: true }, 5000), tab);
      // Clicks open blank tabs A and B; only B gets an address-bar visit. Replay has A open too.
      assert.deepEqual(eventsToSteps([at(nav("http://a/"), 0), ...blank("A", 1, 100), ...blank("B", 2, 200), typed(2)]).at(-1), {
        goTo: { url: "http://c/", surface: chrome(2) },
      });
      // A blank tab the user opened has no step that opens it on replay.
      const user = t(at({ ...nav("about:blank"), newTab: true }, 100), 1);
      assert.deepEqual(eventsToSteps([at(nav("http://a/"), 0), user, ...blank("B", 2, 200), typed(2)]).at(-1), {
        goTo: { url: "http://c/", surface: chrome(1) },
      });
    });

    it("ties a click's navigation to its own tab, when another tab navigates on its own first", function () {
      const at = (event, ms) => ({ ...event, at: ms });
      assert.deepEqual(
        eventsToSteps([
          at(nav("http://a/"), 0),
          at({ ...click({ elementText: "Open" }), navigates: false }, 100),
          t(at(nav("http://b/"), 200), 1),
          // A click in the first tab starts loading a page, while tab 1 navigates on its own.
          at({ ...click({ elementText: "Go" }), navigates: true }, 1000),
          t(at(nav("http://b/2"), 1100), 1),
          at(nav("http://a/2"), 1200),
        ]),
        [
          { goTo: "http://a/" },
          { click: { elementText: "Open" } },
          { click: { elementText: "Go" } },
          { goTo: { url: "http://b/2", surface: chrome({ url: "http://b/" }) } },
        ]
      );
    });

    it("adds the tab's `index` when another tab has the same URL without query or hash", function () {
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          { ...click({ elementText: "One" }), navigates: false },
          t(nav("http://a/item?id=1"), 1),
          { ...click({ elementText: "Two" }), navigates: false },
          t(nav("http://a/item?id=2"), 2),
          t(click({ elementText: "X" }), 1),
          t(click({ elementText: "Y" }), 2),
        ]),
        [
          { goTo: "http://a/" },
          { click: { elementText: "One" } },
          { click: { elementText: "Two" } },
          { click: { elementText: "X", surface: chrome({ url: "http://a/item", index: 1 }) } },
          { click: { elementText: "Y", surface: chrome({ url: "http://a/item", index: 2 }) } },
        ]
      );
    });

    it("adds the tab's `index` when another tab's URL contains this one's, as the runner matches URLs by substring", function () {
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/item/details"),
          { ...click({ elementText: "Two" }), navigates: false },
          t(nav("http://a/item?id=2"), 1),
          t(click({ elementText: "Y" }), 1),
        ]),
        [
          { goTo: "http://a/item/details" },
          { click: { elementText: "Two" } },
          { click: { elementText: "Y", surface: chrome({ url: "http://a/item", index: 1 }) } },
        ]
      );
    });

    it("closes a tab that closed with `closeSurface` naming it, then counts later tabs over the ones still open", function () {
      const opens = (text) => ({ ...click({ elementText: text }), navigates: false });
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          opens("One"),
          t(nav("http://a/item?id=1"), 1),
          opens("Two"),
          t(nav("http://a/item?id=2"), 2),
          opens("Three"),
          t(nav("http://a/item?id=3"), 3),
          t({ type: "close" }, 1),
          t(click({ elementText: "Y" }), 2),
          t(click({ elementText: "Z" }), 3),
        ]),
        [
          { goTo: "http://a/" },
          { click: { elementText: "One" } },
          { click: { elementText: "Two" } },
          { click: { elementText: "Three" } },
          // Named as it was before it closed, so replay closes the same tab.
          { closeSurface: chrome({ url: "http://a/item", index: 1 }) },
          { click: { elementText: "Y", surface: chrome({ url: "http://a/item", index: 1 }) } },
          { click: { elementText: "Z", surface: chrome({ url: "http://a/item", index: 2 }) } },
        ]
      );
    });

    it("records no `closeSurface` for a tab its own page closed, so replay can't close another", function () {
      const opens = (text) => ({ ...click({ elementText: text }), navigates: false });
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          opens("One"),
          t(nav("http://a/item?id=1"), 1),
          opens("Two"),
          t(nav("http://a/item?id=2"), 2),
          // A "Close" button in tab 1 calls `window.close()`.
          t(click({ elementText: "Close" }), 1),
          t({ type: "closing" }, 1),
          t({ type: "close" }, 1),
          t(click({ elementText: "Y" }), 2),
        ]),
        [
          { goTo: "http://a/" },
          { click: { elementText: "One" } },
          { click: { elementText: "Two" } },
          { click: { elementText: "Close", surface: chrome({ url: "http://a/item", index: 1 }) } },
          // Replay's click closes it too, so tab 2 is the only `/item` tab left: its URL is enough.
          { click: { elementText: "Y", surface: chrome({ url: "http://a/item" }) } },
        ]
      );
    });

    it("records a `closeSurface` when the browser refused the page's `window.close()` and the user closed the tab later", function () {
      const closeOf = (events) => eventsToSteps(events).filter((s) => s.closeSurface);
      const at = (event, ms) => ({ ...event, at: ms });
      const opened = [nav("http://a/"), t(nav("http://b/"), 1)];
      // Another event from the tab came between: the page stayed open.
      assert.deepEqual(
        closeOf([...opened, t(at({ type: "closing" }, 1000), 1), t(at(click({ elementText: "B" }), 1100), 1), t(at({ type: "close" }, 1200), 1)]),
        [{ closeSurface: chrome({ url: "http://b/" }) }]
      );
      // The close came long after.
      assert.deepEqual(closeOf([...opened, t(at({ type: "closing" }, 1000), 1), t(at({ type: "close" }, 6000), 1)]), [
        { closeSurface: chrome({ url: "http://b/" }) },
      ]);
      // Right after: the page closed it.
      assert.deepEqual(closeOf([...opened, t(at({ type: "closing" }, 1000), 1), t(at({ type: "close" }, 1300), 1)]), []);
      // The browser closed the tab before the call: the call didn't close it.
      assert.deepEqual(closeOf([...opened, t(at({ type: "closing" }, 1000), 1), t(at({ type: "close" }, 900), 1)]), [
        { closeSurface: chrome({ url: "http://b/" }) },
      ]);
    });

    it("names the tab of the first step after a `closeSurface`, even the tab it was in before", function () {
      assert.deepEqual(
        eventsToSteps([nav("http://a/"), t(nav("http://b/"), 1), t({ type: "close" }, 1), click({ elementText: "A" })]),
        [{ goTo: "http://a/" }, { closeSurface: chrome({ url: "http://b/" }) }, { click: { elementText: "A", surface: chrome(0) } }]
      );
    });

    it("ignores a closed tab's URL when it tells tabs apart", function () {
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          t(nav("http://a/item?id=1"), 1),
          t(nav("http://a/item?id=2"), 2),
          t({ type: "close" }, 1),
          t(click({ elementText: "Y" }), 2),
        ]),
        [
          { goTo: "http://a/" },
          { closeSurface: chrome({ url: "http://a/item", index: 1 }) },
          { click: { elementText: "Y", surface: chrome({ url: "http://a/item" }) } },
        ]
      );
    });

    it("opens a tab the user opened with a `goTo` in a new tab, and names no tab on it or after it", function () {
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          t({ ...nav("http://b/?q=1"), newTab: true }, 1),
          t(click({ elementText: "B" }), 1),
          click({ elementText: "A" }),
        ]),
        [
          { goTo: "http://a/" },
          { goTo: { url: "http://b/?q=1", newTab: true } },
          { click: { elementText: "B" } },
          { click: { elementText: "A", surface: chrome(0) } },
        ]
      );
    });

    it("moves the `surface` of a step it drops to the next step", function () {
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          t(nav("http://b/"), 1),
          // Input into an empty field that ended empty has no step.
          t(input({ elementId: "q" }, ""), 1),
          t(click({ elementText: "B" }), 1),
        ]),
        [{ goTo: "http://a/" }, { click: { elementText: "B", surface: chrome({ url: "http://b/" }) } }]
      );
    });

    it("gives the step after a `surface` event its tab's `surface`, even in the same tab", function () {
      // The Recorder window ran a step with its own `surface`, so the active tab is unknown.
      assert.deepEqual(
        eventsToSteps([nav("http://a/"), click({ elementText: "A" }), { type: "surface" }, click({ elementText: "B" }), click({ elementText: "C" })]),
        [
          { goTo: "http://a/" },
          { click: { elementText: "A" } },
          { click: { elementText: "B", surface: chrome(0) } },
          { click: { elementText: "C" } },
        ]
      );
    });

    it("starts a new `type` step after a `surface` event, so it names its tab", function () {
      const q = { elementId: "q" };
      assert.deepEqual(
        eventsToSteps([nav("http://a/"), input(q, "a"), { type: "surface" }, { ...input(q, "ab"), before: 1 }]),
        [
          { goTo: "http://a/" },
          { type: { keys: "a", elementId: "q" } },
          { type: { keys: ["$DELETE$", "$BACKSPACE$", "ab"], elementId: "q", surface: chrome(0) } },
        ]
      );
    });

    it("leaves a tab no step opened out of later tabs' indexes", function () {
      const opens = (text) => ({ ...click({ elementText: text }), navigates: false });
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          // Tab 1 is a blank tab from the tab bar that never navigates.
          opens("One"),
          t(nav("http://a/item?id=1"), 2),
          opens("Two"),
          t(nav("http://a/item?id=2"), 3),
          t(click({ elementText: "Y" }), 3),
        ]).slice(-1),
        [{ click: { elementText: "Y", surface: chrome({ url: "http://a/item", index: 2 }) } }]
      );
    });

    it("records no `closeSurface` for a tab no step opened", function () {
      const opens = (text) => ({ ...click({ elementText: text }), navigates: false });
      assert.deepEqual(
        eventsToSteps([
          nav("http://a/"),
          t({ type: "close" }, 1),
          opens("One"),
          t(nav("http://a/item?id=1"), 2),
          t({ type: "close" }, 2),
          click({ elementText: "A" }),
        ]),
        [
          { goTo: "http://a/" },
          { click: { elementText: "One" } },
          { closeSurface: chrome({ url: "http://a/item" }) },
          { click: { elementText: "A", surface: chrome(0) } },
        ]
      );
    });

    it("makes steps the schema accepts", async function () {
      const { validate } = await import("../dist/common/src/validate.js");
      const spec = {
        tests: [
          {
            steps: eventsToSteps([
              nav("http://a/"),
              t(nav("http://b/"), 1),
              t(click({ elementText: "B" }), 1),
              click({ elementText: "A" }),
              t(input({ elementId: "q" }, "x"), 1),
              key("Escape"),
              t({ ...nav("http://c/"), direct: true }, 1),
              t({ ...nav("http://c/?n=2"), newTab: true }, 2),
              t(click({ elementText: "C" }), 2),
              { ...click({ elementText: "Open" }), navigates: false },
              t(nav("http://c/?n=3"), 3),
              t(click({ elementText: "D" }), 3),
            ]),
          },
        ],
      };
      const result = validate({ schemaKey: "spec_v3", object: spec });
      assert.equal(result.valid, true, JSON.stringify(result.errors));
    });
  });

  it("is self-contained so the extension build can serialize it", function () {
    const revived = new Function(`return (${eventsToSteps.toString()})`)();
    assert.deepEqual(revived([nav("http://a/")]), [{ goTo: "http://a/" }]);
  });
});
