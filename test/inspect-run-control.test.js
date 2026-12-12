// Run control for the Inspector (ADR 01284): next step, breakpoints, results,
// Run, Step, Pause, Stop, seek, and the insertion point.
import assert from "node:assert/strict";

let createRunControl, openingSteps;

before(async function () {
  ({ createRunControl, openingSteps } = await import("../dist/recorder/runControl.js"));
});

// Steps whose `fail` key makes them fail, and a log of what ran.
function setup(steps, opts = {}) {
  const list = steps.map((s) => ({ ...s }));
  const ran = [];
  const control = createRunControl({
    steps: () => list,
    runStep: async (step, index) => {
      ran.push(index);
      if (opts.during) await opts.during(index, control);
      return step.fail ? { status: "FAIL", message: `Couldn't do step ${index + 1}.` } : { status: "PASS" };
    },
  });
  return { list, ran, control };
}
const S = (n) => Array.from({ length: n }, (_, i) => ({ wait: i }));

describe("inspect run control", function () {
  it("starts with no run underway", function () {
    const { control } = setup(S(3));
    assert.deepEqual(control.state(), { next: null, running: false, breakpoints: [], results: {} });
  });

  it("runs to the end, then ends the run and keeps the results", async function () {
    const { control, ran } = setup(S(3));
    const out = await control.run();
    assert.deepEqual(ran, [0, 1, 2]);
    assert.deepEqual(out, { status: "done", next: null, ran: [{ index: 0, status: "PASS" }, { index: 1, status: "PASS" }, { index: 2, status: "PASS" }] });
    assert.deepEqual(control.state().results, { 0: "pass", 1: "pass", 2: "pass" });
  });

  it("steps one at a time, pausing before the next", async function () {
    const { control, ran } = setup(S(3));
    assert.deepEqual(await control.step(), { status: "paused", next: 1, ran: [{ index: 0, status: "PASS" }] });
    assert.deepEqual(await control.step(), { status: "paused", next: 2, ran: [{ index: 1, status: "PASS" }] });
    assert.deepEqual(ran, [0, 1]);
    assert.equal((await control.step()).status, "done");
  });

  it("pauses before a breakpoint, and continues past it", async function () {
    const { control } = setup(S(4));
    control.setBreakpoints([2]);
    assert.deepEqual(await control.run(), { status: "paused", next: 2, ran: [{ index: 0, status: "PASS" }, { index: 1, status: "PASS" }] });
    // Continue runs the breakpoint's own step.
    assert.equal((await control.run()).status, "done");
  });

  it("runs to a step, pausing before it", async function () {
    const { control, ran } = setup(S(5));
    assert.deepEqual((await control.run({ to: 3 })).next, 3);
    assert.deepEqual(ran, [0, 1, 2]);
  });

  it("pauses on a failure, with its message, and retries it on the next step", async function () {
    const { control, list, ran } = setup([{ wait: 0 }, { fail: true }, { wait: 2 }]);
    assert.deepEqual(await control.run(), {
      status: "failed",
      next: 1,
      ran: [{ index: 0, status: "PASS" }, { index: 1, status: "FAIL", message: "Couldn't do step 2." }],
    });
    assert.deepEqual(control.state().results, { 0: "pass", 1: "fail" });
    delete list[1].fail;
    assert.equal((await control.step()).status, "paused");
    assert.deepEqual(ran, [0, 1, 1]);
    assert.equal(control.state().results[1], "pass");
  });

  it("pauses after the running step when asked", async function () {
    const { control, ran } = setup(S(4), { during: (i, c) => i === 1 && c.pause() });
    assert.deepEqual((await control.run()).next, 2);
    assert.deepEqual(ran, [0, 1]);
  });

  it("stops: no run underway, results cleared, the page left as it is", async function () {
    const { control } = setup(S(3));
    await control.step();
    control.stop();
    assert.deepEqual(control.state(), { next: null, running: false, breakpoints: [], results: {} });
  });

  it("seeks without running, and seek(null) stops", async function () {
    const { control, ran } = setup(S(4));
    control.seek(2);
    assert.equal(control.state().next, 2);
    await control.step();
    assert.deepEqual(ran, [2]);
    control.seek(null);
    assert.equal(control.state().next, null);
    assert.throws(() => control.seek(9), /Couldn't run `seek`: the test has no step 9\./);
  });

  it("refuses a second run while one runs", async function () {
    let release;
    const gate = new Promise((r) => (release = r));
    const { control } = setup(S(2), { during: () => gate });
    const first = control.run();
    await assert.rejects(control.step(), /Couldn't run `step`: a run is already running\./);
    release();
    await first;
  });

  it("puts new steps at the insertion point", async function () {
    const { control } = setup(S(4));
    // No run, no open step: the end. An open step: after it.
    assert.equal(control.insertionIndex(), 4);
    assert.equal(control.insertionIndex(1), 2);
    // During a run: before the next step, whatever is open.
    await control.step();
    await control.step();
    assert.equal(control.insertionIndex(), 2);
    assert.equal(control.insertionIndex(0), 2);
  });

  it("keeps the next step, breakpoints, and results on the same steps as steps are inserted and removed", async function () {
    const { control, list } = setup(S(4));
    control.setBreakpoints([3]);
    await control.step(); // next 1
    // A step that already happened goes before the next step, which stays next.
    list.splice(1, 0, { wait: "new" });
    control.inserted(1, { ran: true });
    assert.deepEqual(control.state(), { next: 2, running: false, breakpoints: [4], results: { 0: "pass", 1: "pass" } });
    // A step that hasn't run becomes the next step.
    list.splice(2, 0, { wait: "added" });
    control.inserted(2, { ran: false });
    assert.deepEqual(control.state(), { next: 2, running: false, breakpoints: [5], results: { 0: "pass", 1: "pass" } });
    // Removing a step before the next one moves everything back.
    list.splice(0, 1);
    control.removed(0);
    assert.deepEqual(control.state(), { next: 1, running: false, breakpoints: [4], results: { 0: "pass" } });
    // Removing a breakpoint's step drops the breakpoint.
    list.splice(4, 1);
    control.removed(4);
    assert.deepEqual(control.state().breakpoints, []);
    // Moving steps carries their marks.
    control.setBreakpoints([0]);
    [list[0], list[1]] = [list[1], list[0]];
    control.moved(0, 1);
    assert.deepEqual(control.state().breakpoints, [1]);
  });

  it("toggles a breakpoint, and keeps breakpoints sorted and unique", function () {
    const { control } = setup(S(4));
    control.toggleBreakpoint(2);
    control.toggleBreakpoint(0);
    assert.deepEqual(control.state().breakpoints, [0, 2]);
    control.toggleBreakpoint(2);
    assert.deepEqual(control.state().breakpoints, [0]);
    assert.deepEqual(control.setBreakpoints([3, 1, 3]), [1, 3]);
    assert.throws(() => control.setBreakpoints([7]), /Couldn't run `breakpoints`: the test has no step 7\./);
  });

  it("tells listeners when the state changes", async function () {
    const states = [];
    const control = createRunControl({ steps: () => S(2), runStep: async () => ({ status: "PASS" }), onChange: (s) => states.push(s) });
    await control.step();
    assert.deepEqual(states.map((s) => [s.next, s.running]), [[0, true], [1, false]]);
  });

  it("starts paused after steps that already happened, marked passed (ADR 01284, --app's startSurface)", async function () {
    const { control, ran } = setup(S(3));
    control.ranAlready(1);
    assert.deepEqual(control.state(), { next: 1, running: false, breakpoints: [], results: { 0: "pass" } });
    await control.run();
    assert.deepEqual(ran, [1, 2]);
    assert.throws(() => control.ranAlready(4), /Couldn't run `ranAlready`: the test has no step 3\./);
  });
});

describe("opening steps", function () {
  it("counts the goTo and startSurface steps a test starts with", function () {
    assert.equal(openingSteps([{ goTo: "https://a.test" }, { startSurface: { app: "x" } }, { click: "Go" }, { goTo: "b" }]), 2);
    assert.equal(openingSteps([{ click: "Go" }, { goTo: "b" }]), 0);
    assert.equal(openingSteps([]), 0);
    // Shared step keys don't count.
    assert.equal(openingSteps([{ stepId: "open", goTo: "https://a.test" }]), 1);
  });
});
