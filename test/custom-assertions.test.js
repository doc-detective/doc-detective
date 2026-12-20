import assert from "node:assert/strict";
import {
  buildConditionContext,
  evaluateImplicitAssertions,
  evaluateCustomAssertions,
  customAssertionsReferenceSteps,
} from "../dist/core/routing.js";

// Generalization of the shared evaluator: a `source` stamp and a `startFailed`
// short-circuit so custom assertions can reuse the SAME engine as implicit ones
// without touching the 8 implicit call sites.
describe("routing: evaluateImplicitAssertions (generalized)", function () {
  const ctx = buildConditionContext({
    outputs: { exitCode: 0, stdioMatches: true },
  });

  it("defaults: source 'implicit', no short-circuit (unchanged)", async function () {
    const specs = [{ statement: "$$outputs.exitCode == 0", severity: "fail" }];
    const { assertions, status } = await evaluateImplicitAssertions(specs, ctx);
    assert.equal(status, "PASS");
    assert.equal(assertions[0].source, "implicit");
    assert.equal(assertions[0].result, "PASS");
  });

  it("source option stamps the record source", async function () {
    const specs = [{ statement: "$$outputs.exitCode == 0", severity: "fail" }];
    const { assertions } = await evaluateImplicitAssertions(specs, ctx, {
      source: "custom",
    });
    assert.equal(assertions[0].source, "custom");
  });

  it("a skip spec records SKIPPED without evaluating, and doesn't short-circuit (ADR 01312)", async function () {
    const specs = [
      { statement: "$$outputs.exitCode == 0", severity: "fail" },
      { statement: "$$outputs.stdioMatches == false", skip: true },
      { statement: "$$outputs.stdioMatches == true", severity: "fail" },
    ];
    const { assertions, status } = await evaluateImplicitAssertions(specs, ctx);
    assert.deepEqual(
      assertions.map((a) => a.result),
      ["PASS", "SKIPPED", "PASS"]
    );
    assert.equal(status, "PASS");
    // Marked, so a verification write-back can tell it from a short-circuit.
    assert.deepEqual(
      assertions.map((a) => a.unavailable),
      [undefined, true, undefined]
    );
  });

  it("startFailed=true forces every spec to SKIPPED (no evaluation)", async function () {
    const specs = [
      { statement: "$$outputs.exitCode == 0", severity: "fail" },
      { statement: "$$outputs.stdioMatches == true", severity: "fail" },
    ];
    const { assertions, status } = await evaluateImplicitAssertions(specs, ctx, {
      source: "custom",
      startFailed: true,
    });
    assert.equal(status, "SKIPPED");
    assert.ok(assertions.every((a) => a.result === "SKIPPED"));
    assert.ok(assertions.every((a) => a.source === "custom"));
  });
});

// The runStep-facing helper: decides whether to evaluate or skip custom
// assertions, evaluates them, appends to actionResult.assertions, and re-rolls
// actionResult.status. Tested as a pure unit (no driver / HTTP).
describe("routing: evaluateCustomAssertions", function () {
  it("custom PASS on a passing action -> status PASS, source 'custom'", async function () {
    const actionResult = {
      status: "PASS",
      outputs: { exitCode: 0 },
      assertions: [
        { statement: "$$outputs.exitCode oneOf [0]", source: "implicit", result: "PASS" },
      ],
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.exitCode == 0" },
      actionResult,
    });
    assert.equal(actionResult.status, "PASS");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom.length, 1);
    assert.equal(custom[0].result, "PASS");
  });

  it("custom FAIL on a passing action -> status FAIL", async function () {
    const actionResult = {
      status: "PASS",
      outputs: { exitCode: 0 },
      assertions: [
        { statement: "$$outputs.exitCode oneOf [0]", source: "implicit", result: "PASS" },
      ],
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.exitCode == 1" },
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom[0].result, "FAIL");
  });

  it("string[] form is AND: all pass -> PASS", async function () {
    const actionResult = {
      status: "PASS",
      outputs: { exitCode: 0, value: 5 },
      assertions: [{ statement: "x", source: "implicit", result: "PASS" }],
    };
    await evaluateCustomAssertions({
      step: { assertions: ["$$outputs.exitCode == 0", "$$outputs.value == 5"] },
      actionResult,
    });
    assert.equal(actionResult.status, "PASS");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom.length, 2);
    assert.ok(custom.every((a) => a.result === "PASS"));
  });

  it("string[] form is AND: one fails -> FAIL, and later short-circuits to SKIPPED", async function () {
    const actionResult = {
      status: "PASS",
      outputs: { exitCode: 0, value: 5 },
      assertions: [{ statement: "x", source: "implicit", result: "PASS" }],
    };
    await evaluateCustomAssertions({
      step: { assertions: ["$$outputs.exitCode == 1", "$$outputs.value == 5"] },
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom[0].result, "FAIL");
    assert.equal(custom[1].result, "SKIPPED");
  });

  it("after an implicit FAIL: custom records are SKIPPED, status stays FAIL", async function () {
    const actionResult = {
      status: "FAIL",
      outputs: { exitCode: 1 },
      assertions: [
        { statement: "$$outputs.exitCode oneOf [0]", source: "implicit", result: "FAIL" },
      ],
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.exitCode == 1" },
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom.length, 1);
    assert.equal(custom[0].result, "SKIPPED");
  });

  it("execution-error action (FAIL, NO implicit records) + custom -> custom SKIPPED, not evaluated", async function () {
    const actionResult = {
      status: "FAIL",
      description: "boom",
      // no assertions array at all (early return before any implicit eval)
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.exitCode == 0" },
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom.length, 1);
    assert.equal(custom[0].result, "SKIPPED");
  });

  it("execution-error action (FAIL, but all-PASS implicit records) + passing custom -> custom SKIPPED, status STAYS FAIL (no upgrade)", async function () {
    // An execution failure that occurred AFTER implicit assertions were emitted:
    // status is FAIL but every existing record is PASS. Custom assertions must
    // NOT be evaluated and the FAIL must NOT be upgraded to PASS by a re-roll.
    const actionResult = {
      status: "FAIL",
      description: "boom after implicit checks passed",
      outputs: { exitCode: 0 },
      assertions: [
        { statement: "$$outputs.exitCode oneOf [0]", source: "implicit", result: "PASS" },
      ],
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.exitCode == 0" }, // would PASS if evaluated
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom.length, 1);
    assert.equal(custom[0].result, "SKIPPED");
  });

  it("SKIPPED-status action (no records) + custom -> custom SKIPPED, status stays SKIPPED (not flipped)", async function () {
    // A deliberately-skipped step (e.g. `wait: false`) returns status SKIPPED
    // with no assertion records. Custom assertions must NOT be evaluated and
    // must NOT re-roll the status. Both a passing and a failing custom expr
    // stay SKIPPED, and the action stays SKIPPED.
    const passing = {
      status: "SKIPPED",
      description: "Skipped: `wait` is `false`.",
      outputs: { x: 1 },
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.x == 1" },
      actionResult: passing,
    });
    assert.equal(passing.status, "SKIPPED");
    let custom = passing.assertions.filter((a) => a.source === "custom");
    assert.equal(custom.length, 1);
    assert.equal(custom[0].result, "SKIPPED");

    const failing = {
      status: "SKIPPED",
      description: "Skipped: `wait` is `false`.",
      outputs: { x: 1 },
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.x == 2" },
      actionResult: failing,
    });
    assert.equal(failing.status, "SKIPPED");
    custom = failing.assertions.filter((a) => a.source === "custom");
    assert.equal(custom.length, 1);
    assert.equal(custom[0].result, "SKIPPED");
  });

  it("unresolvable $$ in a custom expr -> FAIL (fail closed)", async function () {
    const actionResult = {
      status: "PASS",
      outputs: { exitCode: 0 },
      assertions: [{ statement: "x", source: "implicit", result: "PASS" }],
    };
    await evaluateCustomAssertions({
      step: { assertions: "$$outputs.notThere == 1" },
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    const custom = actionResult.assertions.filter((a) => a.source === "custom");
    assert.equal(custom[0].result, "FAIL");
  });

  it("array-of-objects assertions form FAILS, because it can't run (ADR 01151)", async function () {
    const actionResult = {
      status: "PASS",
      outputs: { exitCode: 0 },
      assertions: [{ statement: "x", source: "implicit", result: "PASS" }],
    };
    await evaluateCustomAssertions({
      step: { assertions: [{ statement: "$$outputs.exitCode == 1" }] },
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    assert.match(actionResult.description, /assertions must be strings/);
    assert.equal(
      actionResult.assertions.filter((a) => a.source === "custom").length,
      0
    );
  });

  it("keeps an earlier failure's message for array-of-objects assertions", async function () {
    const actionResult = { status: "FAIL", description: "Returned exit code 3.", outputs: {} };
    await evaluateCustomAssertions({
      step: { assertions: [{ statement: "$$outputs.exitCode == 1" }] },
      actionResult,
    });
    assert.equal(actionResult.status, "FAIL");
    assert.equal(actionResult.description, "Returned exit code 3.");
  });

  it("no assertions field -> byte-identical (no-op)", async function () {
    const actionResult = {
      status: "PASS",
      outputs: { exitCode: 0 },
      assertions: [{ statement: "x", source: "implicit", result: "PASS" }],
    };
    const before = JSON.stringify(actionResult);
    await evaluateCustomAssertions({ step: {}, actionResult });
    assert.equal(JSON.stringify(actionResult), before);
  });
});

// Finding 5 (PR #394): a custom assertion that references `$$steps.*` resolves
// against the empty `steps` map evaluateCustomAssertions passes (`steps: {}`),
// so it always fails closed — but unlike `evaluateGuard` there was no
// author-facing warning. `customAssertionsReferenceSteps` is the parity sibling
// of `guardReferencesSteps`: callers use it to emit a warning.
describe("routing: customAssertionsReferenceSteps (finding 5)", function () {
  it("detects $$steps.* in a single-string assertion", function () {
    assert.equal(
      customAssertionsReferenceSteps({
        assertions: "$$steps.prev.outputs.code == 0",
      }),
      true
    );
  });

  it("detects $$steps.* in an array of assertions", function () {
    assert.equal(
      customAssertionsReferenceSteps({
        assertions: ["$$outputs.code == 0", "$$steps.prev.outputs.x == 1"],
      }),
      true
    );
  });

  it("returns false when no assertion references $$steps.*", function () {
    assert.equal(
      customAssertionsReferenceSteps({
        assertions: ["$$outputs.code == 0", "$$platform == linux"],
      }),
      false
    );
  });

  it("returns false for a missing/empty assertions field", function () {
    assert.equal(customAssertionsReferenceSteps({}), false);
    assert.equal(customAssertionsReferenceSteps({ assertions: [] }), false);
    assert.equal(customAssertionsReferenceSteps(undefined), false);
  });

  it("ignores the report shape (array of objects) — only author strings count", function () {
    assert.equal(
      customAssertionsReferenceSteps({
        assertions: [{ statement: "$$steps.prev.outputs.x == 1" }],
      }),
      false
    );
  });
});

// Custom assertions bind `$VAR` environment variables as data, like guards
// (ADR 01264). runStep no longer splices raw values into `assertions`.
describe("routing: evaluateCustomAssertions binds environment variables as data", function () {
  afterEach(function () {
    delete process.env.DD_ASSERT_VAR;
    delete globalThis.__ddAssertInjected;
  });
  const run = (assertions) =>
    evaluateCustomAssertions({
      step: { assertions },
      actionResult: { status: "PASS", outputs: { exitCode: 0 }, assertions: [] },
      platform: "windows",
    });
  it("$VAR resolves to its value", async function () {
    process.env.DD_ASSERT_VAR = "18";
    const r = await run("$DD_ASSERT_VAR >= 18");
    assert.equal(r.status, "PASS");
  });
  it("a hostile value never runs", async function () {
    process.env.DD_ASSERT_VAR = '"+(globalThis.__ddAssertInjected=1)+"';
    const r = await run('"$DD_ASSERT_VAR" != "x"');
    assert.equal(globalThis.__ddAssertInjected, undefined);
    assert.equal(r.status, "PASS");
  });
  it("the record keeps the authored statement, not the value", async function () {
    process.env.DD_ASSERT_VAR = "secret-value";
    const r = await run('$DD_ASSERT_VAR == "secret-value"');
    assert.equal(r.assertions[0].statement, '$DD_ASSERT_VAR == "secret-value"');
  });
});
