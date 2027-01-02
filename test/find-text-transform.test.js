// A plain string matches an element by the text in its HTML or by the text CSS
// `text-transform` displays (ADR 01258). Fake drivers, no browser: each element
// has a source text (`textContent`) and a displayed text (`getText()`), and the
// driver evaluates the two whole-text conditions the finder writes in XPath.

import assert from "node:assert/strict";
import {
  findElementByCriteria,
  findElementByShorthand,
} from "../dist/core/tests/findStrategies.js";

let nextId = 0;
function el(source, displayed = source) {
  const id = `el-${++nextId}`;
  return {
    elementId: id,
    getText: async () => displayed,
    getProperty: async (name) => (name === "textContent" ? source : null),
    getAttribute: async () => null,
    isExisting: async () => true,
    isDisplayed: async () => true,
    waitForExist: async () => true,
  };
}

const upper = (source) => el(source, source.toUpperCase());

// Which of `elements` an XPath text query returns: equal text, or equal text
// once `translate()` has folded the letters the query lists.
function evaluate(query, elements) {
  const exact = query.match(/normalize-space\(\.\)="([^"]*)"/)?.[1];
  const fold = query.match(
    /string-length\(normalize-space\(\.\)\)=(\d+) and translate\(normalize-space\(\.\),"([^"]*)","([^"]*)"\)="([^"]*)"/
  );
  const excludesExact = query.includes("not(normalize-space(.)=");
  const matches = [];
  for (const element of elements) {
    const source = element.source;
    const isExact = source === exact;
    let isFolded = false;
    if (fold) {
      const [, length, from, to, literal] = fold;
      const folded = [...source].map((c) => (from.includes(c) ? to[from.indexOf(c)] : c)).join("");
      isFolded = source.length === Number(length) && folded === literal;
    }
    if (excludesExact ? isFolded && !isExact : isExact || isFolded) matches.push(element);
  }
  return matches;
}

async function driverFor(elements) {
  for (const element of elements) element.source = await element.getProperty("textContent");
  return {
    $$: async (query) => (query.startsWith("//*[") ? evaluate(query, elements) : elements),
    $: async (query) =>
      (query.startsWith("//*[normalize-space(.)=") && evaluate(query, elements)[0]) || {},
  };
}

const byText = async (elements, elementText, options = {}) =>
  findElementByCriteria({ elementText, timeout: 0, driver: await driverFor(elements), ...options });

describe("find text under CSS text-transform (ADR 01258)", function () {
  describe("object form", function () {
    for (const text of ["Get started", "GET STARTED", "  GET   STARTED "]) {
      it(`finds the element by ${JSON.stringify(text)}`, async function () {
        const button = upper("Get started");
        const res = await byText([button], text);
        assert.equal(res.element, button);
        assert.deepEqual(res.foundBy, ["elementText"]);
      });
    }

    it("finds lowercase, capitalized, and partly transformed text", async function () {
      for (const [source, displayed] of [
        ["LOUD Notice", "loud notice"],
        ["install the package", "Install The Package"],
        ["Read the fine print", "Read the FINE print"],
        ["Έναρξη", "ΈΝΑΡΞΗ"],
      ]) {
        const element = el(source, displayed);
        assert.equal((await byText([element], source)).element, element, source);
        assert.equal((await byText([element], displayed)).element, element, displayed);
      }
    });

    it("finds the element by source text when a selector narrows the candidates", async function () {
      const button = upper("Get started");
      const res = await byText([el("Other"), button], "Get started", { selector: "button" });
      assert.equal(res.element, button);
    });

    it("finds source text whose length changes with case", async function () {
      const element = el("Straße", "STRASSE");
      assert.equal((await byText([element], "Straße")).element, element);
    });

    it("still rejects text that's neither the source nor the displayed text", async function () {
      assert.equal((await byText([upper("Get started")], "get STARTED")).element, null);
      assert.equal((await byText([el("Plain words")], "PLAIN WORDS")).element, null);
    });

    it("still rejects hidden and partly hidden elements", async function () {
      assert.equal((await byText([el("Hidden", "")], "Hidden")).element, null);
      assert.equal((await byText([el("Part secret shown", "Part shown")], "Part secret shown")).element, null);
    });

    it("prefers the element whose source and displayed text both match", async function () {
      const link = upper("Pricing");
      const heading = el("Pricing");
      assert.equal((await byText([link, heading], "Pricing")).element, heading);

      const shouted = el("PRICING");
      assert.equal((await byText([link, shouted], "PRICING")).element, shouted);
    });

    it("prefers a displayed match within a selector", async function () {
      const bySource = upper("Pricing");
      const displayed = el("pricing", "Pricing");
      const res = await byText([bySource, displayed], "Pricing", { selector: "a" });
      assert.equal(res.element, displayed);
    });

    it("collects both kinds of match with `all`, the preferred one first", async function () {
      const link = upper("Pricing");
      const heading = el("Pricing");
      const res = await byText([link, heading], "Pricing", { all: true });
      assert.deepEqual(res.elements, [heading, link]);
      assert.equal(res.element, heading);
    });

    it("keeps regular expressions on the displayed text", async function () {
      const button = upper("Get started");
      const driver = { $$: async () => [button] };
      const find = (elementText) => findElementByCriteria({ elementText, timeout: 0, driver });
      assert.equal((await find("/^GET STARTED$/")).element, button);
      assert.equal((await find("/^Get started$/")).element, null);
    });
  });

  describe("string shorthand", function () {
    const find = async (string, elements) =>
      findElementByShorthand({ string, timeout: 0, driver: await driverFor(elements) });

    for (const text of ["Get started", "GET STARTED"]) {
      it(`finds the element by ${JSON.stringify(text)}`, async function () {
        const button = upper("Get started");
        const res = await find(text, [button]);
        assert.equal(res.element, button);
        assert.equal(res.foundBy, "elementText");
      });
    }

    it("ranks a source match above a displayed match", async function () {
      const displayed = upper("Pricing");
      const source = el("PRICING");
      assert.equal((await find("PRICING", [displayed, source])).element, source);
    });

    it("ranks a displayed match above the other strategies", async function () {
      const button = upper("title");
      const driver = await driverFor([button]);
      const text = driver.$;
      driver.$ = async (query) => (query === "TITLE" ? el("selector hit") : text(query));
      const res = await findElementByShorthand({ string: "TITLE", timeout: 0, driver });
      assert.equal(res.element, button);
      assert.equal(res.foundBy, "elementText");
    });

    it("skips an element that goes stale while its text is read", async function () {
      const stale = upper("Get started");
      stale.getText = async () => {
        throw new Error("stale element reference");
      };
      const button = upper("Get started");
      assert.equal((await find("GET STARTED", [stale, button])).element, button);
    });

    it("rejects a different case that nothing displays", async function () {
      assert.equal((await find("PLAIN WORDS", [el("Plain words")])).element, null);
    });
  });
});
