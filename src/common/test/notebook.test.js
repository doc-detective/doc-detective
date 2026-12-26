import { expect } from "chai";
import { parseNotebook } from "../dist/detect/notebook.js";

// The .ipynb reader (ADR 01313): values, cell records, and exact offsets.
const nb = (cells, extra = {}) => JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells, ...extra }, null, 1);

describe("parseNotebook", function () {
  it("gives each cell its index, ID, type, decoded source, and spans", function () {
    const text = nb([
      { cell_type: "markdown", metadata: {}, source: ["# Title\n", 'Some "quoted" text\n'] },
      { cell_type: "code", id: "abc", metadata: { tags: ["x"] }, execution_count: 1, outputs: [{ output_type: "stream", name: "stdout", text: "1\n" }], source: "x = 1\nprint(x)" },
    ]);
    const { notebook, cells } = parseNotebook(text);
    expect(notebook.nbformat).to.equal(4);
    expect(cells.map((c) => [c.cellIndex, c.cellId, c.cellType, c.source])).to.deep.equal([
      [0, undefined, "markdown", '# Title\nSome "quoted" text\n'],
      [1, "abc", "code", "x = 1\nprint(x)"],
    ]);
    expect(cells[1].metadata).to.deep.equal({ tags: ["x"] });
    expect(cells[1].outputs).to.have.length(1);
    expect(cells[0].outputs).to.deep.equal([]);
    expect(text[cells[1].start]).to.equal("{");
    expect(text[cells[1].end - 1]).to.equal("}");
    expect(cells[1].line).to.equal(text.slice(0, cells[1].offsets[0]).split("\n").length);
  });

  it("maps every decoded character back to the raw text it came from", function () {
    // Raw JSON text: every escape JSON has, and a literal character.
    const rawSource = String.raw`a\"\\\/\b\f\n\r\t\u00e9z`;
    const text = `{ "cells" : [ { "cell_type": "code", "source": "${rawSource}" } ] }`;
    const [cell] = parseNotebook(text).cells;
    expect(cell.source).to.equal('a"\\/\b\f\n\r\t\u00e9z');
    expect(cell.offsets).to.have.length(cell.source.length);
    const at = (k, n) => text.slice(cell.offsets[k], cell.offsets[k] + n);
    expect(at(0, 1)).to.equal("a");
    expect(at(1, 2)).to.equal('\\"');
    expect(at(3, 2)).to.equal("\\/");
    expect(at(6, 2)).to.equal("\\n");
    expect(at(9, 6)).to.equal("\\u00e9");
    expect(at(10, 1)).to.equal("z");
  });

  it("reads Colab's `metadata.id`, and tolerates missing or odd fields", function () {
    const text = JSON.stringify({
      cells: [
        { cell_type: "code", metadata: { id: "colab1" }, source: "1", outputs: "none" },
        { metadata: null, source: null, n: [1, true, false, null, -2.5e3, { deep: [[]] }] },
        null,
        { cell_type: "raw", metadata: [] },
      ],
    });
    const cells = parseNotebook(text).cells;
    expect(cells[0].cellId).to.equal("colab1");
    expect(cells[0].outputs).to.deep.equal([]);
    expect(cells[1]).to.include({ cellType: "", source: "" });
    expect(cells[1].metadata).to.deep.equal({});
    expect(cells[1].line).to.equal(1);
    expect(cells[2]).to.include({ cellType: "", source: "", cellIndex: 2 });
    expect(cells[3].cellId).to.equal(undefined);
  });

  it("throws on text that isn't a notebook", function () {
    expect(() => parseNotebook("{")).to.throw(/isn't valid JSON/);
    expect(() => parseNotebook('{"cells": 3}')).to.throw(/`cells` list/);
    expect(() => parseNotebook("null")).to.throw(/`cells` list/);
  });
});
