import assert from "node:assert/strict";
import { pickLogLevel } from "../dist/runtime/installCommand.js";

describe("pickLogLevel", function () {
  it("honors DEBUG and DOC_DETECTIVE_DEBUG, as --debug's help says", function () {
    assert.equal(pickLogLevel({}, { DEBUG: "doc-detective" }), "debug");
    assert.equal(pickLogLevel({}, { DOC_DETECTIVE_DEBUG: "1" }), "debug");
    assert.equal(pickLogLevel({}, {}), "info");
    assert.equal(pickLogLevel({ quiet: true }, {}), "error");
    // Flags beat the environment.
    assert.equal(pickLogLevel({ quiet: true }, { DEBUG: "doc-detective" }), "error");
    assert.equal(pickLogLevel({ logLevel: "warning" }, { DOC_DETECTIVE_DEBUG: "1" }), "warning");
    // An explicit --log-level wins over --quiet and --debug, as on a run.
    assert.equal(pickLogLevel({ quiet: true, logLevel: "info" }, {}), "info");
    assert.equal(pickLogLevel({ debug: true, logLevel: "warning" }, {}), "warning");
  });
});
