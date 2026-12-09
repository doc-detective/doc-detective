import assert from "node:assert/strict";
import {
  buildConditionContext,
  evaluateGuard,
  guardReferencesEnv,
  guardReferencesSteps,
} from "../dist/core/routing.js";

// Step-level guard `if`: evaluated BEFORE a step runs. `string | string[]`
// (array = AND, all must be truthy). Fails CLOSED via evaluateAssertion (an
// unresolvable `$$` -> false). Empty/undefined -> true (guard absent).
describe("routing: evaluateGuard", function () {
  const ctx = buildConditionContext({
    platform: "windows",
    steps: {
      a: { outputs: { exitCode: 0 } },
      b: { outputs: { exitCode: 1 } },
    },
  });

  // --- single string ---
  it("single string, true -> true", async function () {
    assert.equal(await evaluateGuard("$$platform == windows", ctx), true);
  });
  it("single string, false -> false", async function () {
    assert.equal(await evaluateGuard("$$platform == linux", ctx), false);
  });

  // --- string[] AND ---
  it("string[] all-true -> true", async function () {
    assert.equal(
      await evaluateGuard(
        ["$$platform == windows", "$$steps.a.outputs.exitCode == 0"],
        ctx
      ),
      true
    );
  });
  it("string[] one-false -> false", async function () {
    assert.equal(
      await evaluateGuard(
        ["$$platform == windows", "$$steps.a.outputs.exitCode == 1"],
        ctx
      ),
      false
    );
  });

  // --- fail closed on unresolvable $$ ---
  it("unresolvable $$ -> false (fail closed)", async function () {
    assert.equal(
      await evaluateGuard("$$steps.missing.outputs.exitCode == 0", ctx),
      false
    );
  });
  it("array with an unresolvable entry -> false (fail closed)", async function () {
    assert.equal(
      await evaluateGuard(
        ["$$platform == windows", "$$outputs.notThere == 1"],
        ctx
      ),
      false
    );
  });

  // --- empty / undefined -> true (guard absent) ---
  it("undefined -> true", async function () {
    assert.equal(await evaluateGuard(undefined, ctx), true);
  });
  it("null -> true", async function () {
    assert.equal(await evaluateGuard(null, ctx), true);
  });
  it("empty array -> true", async function () {
    assert.equal(await evaluateGuard([], ctx), true);
  });
  it("array of only non-strings -> true (no usable conditions)", async function () {
    // Intentionally passes values outside the GuardCondition (string|string[])
    // type to exercise the defensive non-string filter in normalization.
    assert.equal(await evaluateGuard([{}, 1], ctx), true);
  });
  it("empty string -> true (guard absent)", async function () {
    assert.equal(await evaluateGuard("", ctx), true);
  });
  it("whitespace-only string -> true (guard absent)", async function () {
    assert.equal(await evaluateGuard("   ", ctx), true);
  });
  it("array of only empty/whitespace strings -> true (no usable conditions)", async function () {
    assert.equal(await evaluateGuard(["", "   "], ctx), true);
  });
  it("array with empty entries dropped -> AND of the rest", async function () {
    // The empty/whitespace entries are dropped; only the real condition counts.
    assert.equal(
      await evaluateGuard(["", "$$platform == windows", "  "], ctx),
      true
    );
    assert.equal(
      await evaluateGuard(["", "$$platform == linux"], ctx),
      false
    );
  });

  // --- guard referencing a guard-skipped prior step (fail closed) ---
  it("$$steps.<id> for a guard-skipped step -> false (fail closed)", async function () {
    // A guard-skipped step never writes its stepId into stepOutputsById, so a
    // downstream guard referencing it resolves against an empty steps map and
    // fails closed (the downstream step is also skipped).
    const emptyCtx = buildConditionContext({ platform: "windows", steps: {} });
    assert.equal(
      await evaluateGuard("$$steps.a.outputs.exitCode == 0", emptyCtx),
      false
    );
  });

  // --- cross-step accumulator semantics ---
  it("$$steps.a.outputs.exitCode == 0 -> true (prior step output)", async function () {
    assert.equal(
      await evaluateGuard("$$steps.a.outputs.exitCode == 0", ctx),
      true
    );
  });
  it("$$steps.b.outputs.exitCode == 0 -> false (prior step output)", async function () {
    assert.equal(
      await evaluateGuard("$$steps.b.outputs.exitCode == 0", ctx),
      false
    );
  });
});

// guardReferencesSteps: authoring-time detector for spec/test `if` that
// reference `$$steps.*` (only available at step scope) — used to warn that the
// guard will always fail closed at spec/test scope.
// Guards substitute $VAR environment variables before evaluating (ADR 01264),
// so a value exported with a step's `variables` in one test can gate a later
// test, step, or routing entry. `$$` runtime expressions are never touched.
describe("routing: evaluateGuard substitutes environment variables", function () {
  const ctx = buildConditionContext({ platform: "windows" });
  const saved = {};
  const setEnv = (k, v) => {
    if (!(k in saved)) saved[k] = process.env[k];
    process.env[k] = v;
  };
  afterEach(function () {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
      delete saved[k];
    }
  });

  it("a bare unset $VAR fails closed with word operators", async function () {
    delete process.env.DD_GUARD_MISSING;
    assert.equal(await evaluateGuard("$DD_GUARD_MISSING matches /.+/", ctx), false);
    assert.equal(await evaluateGuard("$DD_GUARD_MISSING contains 'D'", ctx), false);
  });
  it("an unset name like $constructor never reads an inherited property", async function () {
    assert.equal(Object.hasOwn(process.env, "constructor"), false);
    assert.equal(await evaluateGuard("$constructor", ctx), false);
  });
  it("one value that looks like a reference never pulls another value into code", async function () {
    setEnv("DD_GUARD_REF_A", "$$env.DD_GUARD_REF_B");
    setEnv("DD_GUARD_REF_B", '+(globalThis.__ddGuardChain=1)+');
    assert.equal(
      await evaluateGuard("$DD_GUARD_REF_A != $DD_GUARD_REF_B", ctx),
      true
    );
    assert.equal(globalThis.__ddGuardChain, undefined);
  });
  it("a lone $VAR holding a JSON object fails closed", async function () {
    setEnv("DD_GUARD_OBJ", '{"a":1}');
    assert.equal(await evaluateGuard("$DD_GUARD_OBJ", ctx), false);
  });
  it("a lone $VAR holding a JSON array fails closed", async function () {
    setEnv("DD_GUARD_ARR", "[]");
    assert.equal(await evaluateGuard("$DD_GUARD_ARR", ctx), false);
  });
  it("a self-referencing $VAR fails closed instead of throwing", async function () {
    setEnv("DD_GUARD_CYCLE", "$DD_GUARD_CYCLE");
    assert.equal(await evaluateGuard("$DD_GUARD_CYCLE == missing", ctx), false);
  });
  it("a quoted $VAR that's set but can't bind fails closed, not as literal text", async function () {
    setEnv("DD_GUARD_CYCLE", "$DD_GUARD_CYCLE");
    assert.equal(await evaluateGuard('"$DD_GUARD_CYCLE" != "missing"', ctx), false);
    setEnv("DD_GUARD_OBJ", '{"a":1}');
    assert.equal(await evaluateGuard('"$DD_GUARD_OBJ" != "missing"', ctx), false);
    // An unset quoted variable still compares as its literal text.
    delete process.env.DD_GUARD_NEVER;
    assert.equal(await evaluateGuard('"$DD_GUARD_NEVER" != "missing"', ctx), true);
  });
  it("a $VAR set to null compares as null", async function () {
    setEnv("DD_GUARD_NULL", "null");
    assert.equal(await evaluateGuard("$DD_GUARD_NULL == null", ctx), true);
  });
  it("$VAR resolves to its value -> true", async function () {
    setEnv("DD_GUARD_STATE", "missing");
    assert.equal(await evaluateGuard("$DD_GUARD_STATE == missing", ctx), true);
  });
  it("$VAR resolves to a different value -> false", async function () {
    setEnv("DD_GUARD_STATE", "present");
    assert.equal(await evaluateGuard("$DD_GUARD_STATE == missing", ctx), false);
  });
  it("string[] entries are each substituted", async function () {
    setEnv("DD_GUARD_STATE", "missing");
    assert.equal(
      await evaluateGuard(["$$platform == windows", "$DD_GUARD_STATE == missing"], ctx),
      true
    );
  });
  it("quoted $VAR with spaces compares as one string", async function () {
    setEnv("DD_GUARD_NAME", "Bayline Service Division");
    assert.equal(
      await evaluateGuard('"$DD_GUARD_NAME" == "Bayline Service Division"', ctx),
      true
    );
  });
  it("unset $VAR stays literal -> false (fail closed)", async function () {
    delete process.env.DD_GUARD_UNSET;
    assert.equal(await evaluateGuard("$DD_GUARD_UNSET == missing", ctx), false);
  });
  it("a value can't inject code into the expression", async function () {
    setEnv("DD_GUARD_STATE", '"+(globalThis.__ddGuardInjected=1)+"');
    delete globalThis.__ddGuardInjected;
    assert.equal(await evaluateGuard('"$DD_GUARD_STATE" == "missing"', ctx), false);
    assert.equal(await evaluateGuard("$DD_GUARD_STATE == missing", ctx), false);
    assert.equal(globalThis.__ddGuardInjected, undefined);
  });
  it("a value with quotes and backslashes compares as data", async function () {
    setEnv("DD_GUARD_NAME", 'O"Reilly \ Co');
    assert.equal(await evaluateGuard('$DD_GUARD_NAME == "O\\"Reilly \\ Co"', ctx), true);
  });
  it("$VAR inside a larger string literal isn't spliced into it", async function () {
    setEnv("DD_GUARD_STATE", '"+(globalThis.__ddGuardInjected=1)+"');
    delete globalThis.__ddGuardInjected;
    await evaluateGuard('"prefix $DD_GUARD_STATE" == "x"', ctx);
    assert.equal(globalThis.__ddGuardInjected, undefined);
  });
  it("a $VAR set to an empty string binds as empty", async function () {
    setEnv("DD_GUARD_STATE", "");
    assert.equal(await evaluateGuard('$DD_GUARD_STATE == ""', ctx), true);
    assert.equal(await evaluateGuard("$DD_GUARD_STATE", ctx), false);
  });
  it("a value with $& binds literally", async function () {
    setEnv("DD_GUARD_STATE", "a$&b");
    assert.equal(await evaluateGuard('$DD_GUARD_STATE == "a$&b"', ctx), true);
  });
  it("a lone $VAR whose value contains an operator doesn't run it", async function () {
    setEnv("DD_GUARD_STATE", "(globalThis.__ddGuardInjected = 1) == 1");
    delete globalThis.__ddGuardInjected;
    await evaluateGuard("$DD_GUARD_STATE", ctx);
    await evaluateGuard('"$DD_GUARD_STATE"', ctx);
    assert.equal(globalThis.__ddGuardInjected, undefined);
  });
  it("a lone $VAR set to true -> true", async function () {
    setEnv("DD_GUARD_FLAG", "true");
    assert.equal(await evaluateGuard("$DD_GUARD_FLAG", ctx), true);
  });
  it("a lone $VAR set to false -> false", async function () {
    setEnv("DD_GUARD_FLAG", "false");
    assert.equal(await evaluateGuard("$DD_GUARD_FLAG", ctx), false);
  });
  it("$$ expressions are not substituted even when a same-named env var exists", async function () {
    setEnv("platform", "linux");
    assert.equal(await evaluateGuard("$$platform == windows", ctx), true);
  });
});

describe("routing: guardReferencesSteps", function () {
  it("string referencing $$steps. -> true", function () {
    assert.equal(
      guardReferencesSteps("$$steps.a.outputs.exitCode == 0"),
      true
    );
  });
  it("array with a $$steps. entry -> true", function () {
    assert.equal(
      guardReferencesSteps(["$$platform == windows", "$$steps.a.outputs.x == 1"]),
      true
    );
  });
  it("string without $$steps. -> false", function () {
    assert.equal(guardReferencesSteps("$$platform == windows"), false);
  });
  it("array without $$steps. -> false", function () {
    assert.equal(
      guardReferencesSteps(["$$platform == windows", "$$outputs.x == 1"]),
      false
    );
  });
  it("undefined / non-string entries -> false", function () {
    assert.equal(guardReferencesSteps(undefined), false);
    assert.equal(guardReferencesSteps([{}, 1]), false);
  });
});

// A test guard that reads `$VAR` waits for the test to start; a platform-only
// guard stays at registration (it sizes the pool and warm-up).
describe("routing: guardReferencesEnv", function () {
  it("bare, quoted, and array `$VAR` -> true", function () {
    assert.equal(guardReferencesEnv("$FLAG"), true);
    assert.equal(guardReferencesEnv("'$NAME' == 'x'"), true);
    assert.equal(guardReferencesEnv(["$$platform == linux", "$N > 1"]), true);
  });
  it("meta values only, or no guard -> false", function () {
    assert.equal(guardReferencesEnv("$$platform == windows"), false);
    assert.equal(guardReferencesEnv(["$$env.X == 1", "true"]), false);
    assert.equal(guardReferencesEnv(undefined), false);
  });
});

describe("ADR 01264: unclosed quotes and self-referencing variables", function () {
  const ctx = buildConditionContext({ platform: "windows" });
  afterEach(function () {
    delete process.env.DD_GUARD_QUOTE;
    delete process.env.DD_GUARD_LOOP;
  });
  it("an unclosed quote around $VAR doesn't bind it", async function () {
    process.env.DD_GUARD_QUOTE = "true";
    assert.equal(await evaluateGuard('"$DD_GUARD_QUOTE', ctx), false);
    assert.equal(await evaluateGuard('"$DD_GUARD_QUOTE"', ctx), true);
  });
  it("runStep doesn't throw when a held condition names a self-referencing $VAR", async function () {
    const { runStep } = await import("../dist/core/tests.js");
    const { setConfig } = await import("../dist/core/config.js");
    process.env.DD_GUARD_LOOP = "$DD_GUARD_LOOP";
    const config = await setConfig({ config: { logLevel: "silent" } });
    const step = {
      runShell: { command: "echo hi" },
      onFail: [{ if: "$DD_GUARD_LOOP == x", action: "continue" }],
    };
    await runStep({ config, context: {}, step, driver: null });
    assert.equal(step.onFail[0].if, "$DD_GUARD_LOOP == x");
  });
});
