// Run control for the Inspector (ADR 01284): the next step, breakpoints, and
// results of one test, with Run, Step, Pause, Stop, and seek, and where new
// steps go. The window's server and the --stdio session both drive it; a host
// supplies the steps and how to run one.

export interface RunState {
  /** The step that runs next, or null when no run is underway. */
  next: number | null;
  /** Whether a step is running now. */
  running: boolean;
  breakpoints: number[];
  /** "pass" or "fail" for each step this run ran. */
  results: Record<number, "pass" | "fail">;
}

export interface StepOutcome {
  status: string;
  message?: string;
}

export interface Ran {
  index: number;
  status: string;
  message?: string;
}

export interface RunResult {
  status: "paused" | "failed" | "done";
  next: number | null;
  ran: Ran[];
}

export interface RunControlOptions {
  steps: () => any[];
  runStep: (step: any, index: number) => Promise<StepOutcome>;
  onChange?: (state: RunState) => void;
}

/** How many `goTo` and `startSurface` steps a test starts with: they run when the window opens it. */
export function openingSteps(steps: any[]): number {
  let n = 0;
  while (n < steps.length && steps[n] && (steps[n].goTo !== undefined || steps[n].startSurface !== undefined)) n++;
  return n;
}

// Self-contained, with no imports or module names: the Recorder page gets its source as a global (server.ts).
export function createRunControl({ steps, runStep, onChange }: RunControlOptions) {
  const fail = (op: string, why: string) => new Error(`Couldn't run \`${op}\`: ${why}.`);
  let next: number | null = null;
  let running = false;
  let breakpoints: number[] = [];
  let results: Record<number, "pass" | "fail"> = {};
  let pauseAsked = false;
  let stopAsked = false;

  const state = (): RunState => ({ next, running, breakpoints: [...breakpoints], results: { ...results } });
  const changed = () => onChange?.(state());
  const check = (op: string, index: number) => {
    if (!Number.isInteger(index) || index < 0 || index >= steps().length) throw fail(op, `the test has no step ${index}`);
  };
  // Moves every mark that points at a step to where the step went; `where` returns -1 for a removed step.
  const remap = (where: (i: number) => number) => {
    breakpoints = breakpoints.map(where).filter((i) => i >= 0).sort((a, b) => a - b);
    results = Object.fromEntries(
      Object.entries(results)
        .map(([i, r]) => [where(Number(i)), r] as const)
        .filter(([i]) => i >= 0)
    );
  };

  async function go(op: string, { to, single = false }: { to?: number; single?: boolean }): Promise<RunResult> {
    if (running) throw fail(op, "a run is already running");
    if (to !== undefined) check(op, to);
    if (next === null) {
      next = 0;
      results = {};
    }
    pauseAsked = stopAsked = false;
    running = true;
    const ran: Ran[] = [];
    const end = (status: RunResult["status"]): RunResult => {
      running = false;
      if (status === "done" || stopAsked) {
        if (stopAsked) results = {};
        next = null;
      }
      changed();
      return { status: stopAsked ? "done" : status, next, ran };
    };
    let first = true;
    while ((next as number) < steps().length) {
      const i = next as number;
      if (to !== undefined && i >= to) return end("paused");
      if (!first && (single || pauseAsked || stopAsked || breakpoints.includes(i))) return end("paused");
      first = false;
      changed();
      let outcome: StepOutcome;
      try {
        outcome = await runStep(steps()[i], i);
      } catch (error: any) {
        outcome = { status: "FAIL", message: String(error?.message || error) };
      }
      const entry: Ran = { index: i, status: outcome.status };
      if (outcome.message && outcome.status === "FAIL") entry.message = outcome.message;
      ran.push(entry);
      if (outcome.status === "FAIL") {
        results[i] = "fail";
        return end("failed");
      }
      results[i] = "pass";
      next = i + 1;
    }
    return end("done");
  }

  return {
    state,
    run: (options: { to?: number } = {}) => go("run", options),
    step: () => go("step", { single: true }),
    /** Pauses after the step that's running. */
    pause() {
      pauseAsked = true;
    },
    /** Ends the run. The page or app stays as the steps left it. */
    stop() {
      if (running) {
        stopAsked = true;
        return;
      }
      next = null;
      results = {};
      changed();
    },
    /** Makes `index` the next step without running anything; null stops. */
    seek(index: number | null) {
      if (index === null) return this.stop();
      if (running) throw fail("seek", "a run is already running");
      check("seek", index);
      next = index;
      changed();
    },
    /** The first `count` steps already happened, such as `--app`'s own startSurface: they're marked passed, and the step after them is next. */
    ranAlready(count: number) {
      if (running) throw fail("ranAlready", "a run is already running");
      check("ranAlready", count - 1);
      next = count;
      results = {};
      for (let i = 0; i < count; i++) results[i] = "pass";
      changed();
    },
    setBreakpoints(list: number[]) {
      for (const i of list) check("breakpoints", i);
      breakpoints = [...new Set(list)].sort((a, b) => a - b);
      changed();
      return [...breakpoints];
    },
    toggleBreakpoint(index: number) {
      check("breakpoints", index);
      const on = breakpoints.includes(index);
      return this.setBreakpoints(on ? breakpoints.filter((i) => i !== index) : [...breakpoints, index]);
    },
    /** Where a new step goes: before the next step during a run, else after the open step, else at the end. */
    insertionIndex(open?: number | null) {
      if (next !== null) return next;
      if (open !== undefined && open !== null) return open + 1;
      return steps().length;
    },
    /** A step was inserted at `at`. One that `ran` already happened, so the next step stays next. */
    inserted(at: number, { ran = false }: { ran?: boolean } = {}) {
      remap((i) => (i >= at ? i + 1 : i));
      if (next !== null && (at < next || (at === next && ran))) next++;
      if (ran) results[at] = "pass";
      changed();
    },
    removed(at: number) {
      remap((i) => (i === at ? -1 : i > at ? i - 1 : i));
      if (next !== null && at < next) next--;
      changed();
    },
    /** A step moved from `from` to `to`, as splice would move it. */
    moved(from: number, to: number) {
      const where = (i: number) => (i === from ? to : from < to && i > from && i <= to ? i - 1 : to < from && i >= to && i < from ? i + 1 : i);
      remap(where);
      if (next !== null) next = where(next);
      changed();
    },
  };
}

export type RunControl = ReturnType<typeof createRunControl>;
