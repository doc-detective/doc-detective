// Combine a shard set's results into one report (ADR 01276). Pure: file
// reading, reporters, and the exit code stay in the `merge` command.
import path from "node:path";
import { shardRunKey } from "../core/utils.js";

const PREFIX = "Couldn't merge results:";
const LEVELS = ["specs", "tests", "contexts", "steps"] as const;
const COUNTS = ["pass", "fail", "warning", "skipped"] as const;

const isCount = (value: any) => Number.isInteger(value) && value >= 0;
const isShard = (shard: any) =>
  shard &&
  typeof shard === "object" &&
  [shard.index, shard.total, shard.specs, shard.runSpecs].every(isCount) &&
  [shard.specKeys, shard.specDigests].every(
    (list: any) => Array.isArray(list) && list.every((item: any) => typeof item === "string")
  ) &&
  shard.specDigests.length === shard.specKeys.length &&
  typeof shard.runKey === "string" &&
  typeof shard.configKey === "string";

function fail(message: string): never {
  throw new Error(`${PREFIX} ${message}`);
}

export interface MergeOptions {
  // Each report's source, named in error messages. Without it, reports are
  // named by position.
  paths?: string[];
  // Receives the warning when the shards' comparisons can't be combined.
  warn?: (message: string) => void;
  // The merged run's folder. Capture paths relative to each shard's `runDir`
  // are rewritten relative to it. A function is called once every check has
  // passed, so a caller can reserve the folder only for a merge that succeeds.
  runDir?: string | (() => string);
}

// A step's `autoScreenshotPath` and a context's `autoRecording.recordingPath`
// are relative to their run's `runDir`. Rewrite them relative to `to`, leaving
// absent or absolute paths alone. Returns copies; the input isn't changed.
function rebaseCaptures(spec: any, from: unknown, to?: string): any {
  // A run folder that isn't absolute here, such as a Windows shard's `C:/…`
  // on Linux, can't be resolved, so its paths stay as they are.
  if (!to || typeof from !== "string" || !path.isAbsolute(from) || !Array.isArray(spec?.tests)) return spec;
  const rebase = (p: any) =>
    // On Linux, `path.isAbsolute` misses a Windows path such as `C:/…` from a
    // Windows shard, so the drive-letter check keeps it from being rebased.
    typeof p === "string" && p.length > 0 && !path.isAbsolute(p) && !/^[A-Za-z]:/.test(p)
      ? path.relative(to, path.resolve(from, p)).split(path.sep).join("/")
      : p;
  const step = (s: any) => (s && "autoScreenshotPath" in s ? { ...s, autoScreenshotPath: rebase(s.autoScreenshotPath) } : s);
  const context = (c: any) => {
    if (!c || typeof c !== "object") return c;
    const out = { ...c };
    if (Array.isArray(c.steps)) out.steps = c.steps.map(step);
    if (c.autoRecording && "recordingPath" in c.autoRecording) {
      out.autoRecording = { ...c.autoRecording, recordingPath: rebase(c.autoRecording.recordingPath) };
    }
    return out;
  };
  return {
    ...spec,
    tests: spec.tests.map((test: any) =>
      Array.isArray(test?.contexts) ? { ...test, contexts: test.contexts.map(context) } : test
    ),
  };
}

// A test in a context is keyed as compareRuns keys it. One that failed on any
// shard isn't fixed, even where another shard passed it: the rule compareRuns
// applies within one report (ADR 01244). Changed contexts are copies; `summary`
// is lowered to match.
function unfixFailed(specs: any[], summary: { fixed: number }): any[] {
  const list = (value: any): any[] => (Array.isArray(value) ? value.filter(Boolean) : []);
  const key = (spec: any, test: any, context: any) => JSON.stringify([spec.specId, test.testId, context.contextId]);
  const failed = new Set<string>();
  for (const spec of specs)
    for (const test of list(spec.tests))
      for (const context of list(test.contexts)) if (context.result === "FAIL") failed.add(key(spec, test, context));
  const stale = (spec: any, test: any, context: any) => context?.failureStatus === "fixed" && failed.has(key(spec, test, context));
  return specs.map((spec) => {
    if (!list(spec.tests).some((test) => list(test.contexts).some((context) => stale(spec, test, context)))) return spec;
    return {
      ...spec,
      tests: spec.tests.map((test: any) =>
        !Array.isArray(test?.contexts)
          ? test
          : {
              ...test,
              contexts: test.contexts.map((context: any) => {
                if (!stale(spec, test, context)) return context;
                // A shard can under-report `fixed`; never go below 0.
                summary.fixed = Math.max(0, summary.fixed - 1);
                const { failureStatus, ...rest } = context;
                return rest;
              }),
            }
      ),
    };
  });
}

export function mergeShardResults(reports: any[], { paths, warn, runDir }: MergeOptions = {}): any {
  const name = (i: number) => (paths?.[i] ? `\`${paths[i]}\`` : `report ${i + 1}`);
  if (!Array.isArray(reports) || reports.length === 0) fail("there are no results to merge.");

  reports.forEach((report, i) => {
    if (!isShard(report?.shard) || !Array.isArray(report.specs)) fail(`${name(i)} isn't a sharded results file. Run with \`--shard\` to make one.`);
    const { index, total } = report.shard;
    if (total < 1 || index < 1 || index > total) {
      fail(
        `${name(i)} reports shard \`${index}/${total}\`, but a shard's index runs from 1 to its total, and the total is at least 1.`
      );
    }
    // A missing or null count is 0; anything else must be a whole number.
    const counts = [
      ...LEVELS.flatMap((level) => COUNTS.map((key) => [`summary.${level}.${key}`, report.summary?.[level]?.[key]])),
      ...["new", "existing", "fixed"].map((key) => [`comparison.summary.${key}`, report.comparison?.summary?.[key]]),
    ];
    for (const [field, value] of counts) {
      if (value != null && !isCount(value)) {
        fail(`${name(i)} has a \`${field}\` of \`${JSON.stringify(value)}\`, not a whole number.`);
      }
    }
    // Setup and teardown specs add to `specs`, but every key is a spec that ran.
    const keys = report.shard.specKeys.length;
    if (report.specs.length < keys) {
      fail(`${name(i)} holds ${report.specs.length} spec${report.specs.length === 1 ? "" : "s"}, but its \`shard.specKeys\` names ${keys}.`);
    }
    if (report.shard.specs !== keys) {
      fail(`${name(i)} reports \`shard.specs\` of ${report.shard.specs}, but its \`shard.specKeys\` has ${keys}.`);
    }
  });

  // The total most files agree on is the set's; the first file off it is named.
  const tally = new Map<number, number>();
  for (const report of reports) tally.set(report.shard.total, (tally.get(report.shard.total) ?? 0) + 1);
  const total = [...tally].sort((a, b) => b[1] - a[1])[0][0];
  const odd = reports.findIndex((report) => report.shard.total !== total);
  if (odd !== -1) {
    fail(`${name(odd)} is from a ${reports[odd].shard.total}-shard run, but the others are from a ${total}-shard run.`);
  }

  // Every shard of one run reports the same `runKey` (ADR 01275).
  const other = reports.findIndex((report) => report.shard.runKey !== reports[0].shard.runKey);
  if (other !== -1) {
    fail(`${name(0)} and ${name(other)} come from different runs (different specs or checkout).`);
  }
  // ...and the same `configKey` (ADR 01276).
  const configOdd = reports.findIndex((report) => report.shard.configKey !== reports[0].shard.configKey);
  if (configOdd !== -1) {
    fail(`${name(0)} and ${name(configOdd)} ran with different configs. Run every shard with the same config.`);
  }

  const byIndex = new Map<number, number>();
  reports.forEach((report, i) => {
    const index = report.shard.index;
    if (byIndex.has(index)) fail(`shard \`${index}/${total}\` appears twice, in ${name(byIndex.get(index)!)} and ${name(i)}.`);
    byIndex.set(index, i);
  });
  for (let index = 1; index <= total; index++) {
    if (!byIndex.has(index)) fail(`shard \`${index}/${total}\` is missing.`);
  }
  const ordered = [...reports].sort((a, b) => a.shard.index - b.shard.index);

  // Each main spec runs on exactly one shard. Setup and teardown specs have no
  // keys, so they're never mistaken for an overlap.
  const seen = new Map<string, number>();
  const digests: string[] = [];
  for (const report of ordered) {
    report.shard.specKeys.forEach((key: string, i: number) => {
      if (seen.has(key)) fail(`spec \`${key}\` ran in shards ${seen.get(key)} and ${report.shard.index}.`);
      seen.set(key, report.shard.index);
      digests.push(report.shard.specDigests[i]);
    });
  }
  // Together the shards ran exactly the run's specs, with the same content.
  if (shardRunKey([...seen.keys()], digests) !== reports[0].shard.runKey) {
    fail("the shards' specs don't add up to their run. Merge every shard's results from the same run.");
  }
  // The merged `runSpecs` is the key count, so every shard must agree with it.
  reports.forEach((report, i) => {
    if (report.shard.runSpecs !== seen.size) {
      fail(
        `${name(i)} reports \`shard.runSpecs\` of ${report.shard.runSpecs}, but the shards' \`shard.specKeys\` add up to ${seen.size}.`
      );
    }
  });
  const ran = ordered.filter((report) => report.specs.length > 0);

  const summary: any = {};
  for (const level of LEVELS) {
    summary[level] = {};
    for (const key of COUNTS) {
      summary[level][key] = ordered.reduce((n, report) => n + (report.summary?.[level]?.[key] ?? 0), 0);
    }
  }

  // A shard that ran nothing had nothing to compare.
  let comparison: any;
  if (ran.some((report) => report.comparison)) {
    // Two comparisons match only on a shared, non-empty `runId`.
    // Anchor on the first shard that ran. If it didn't compare, nothing combines:
    // a merged comparison must cover every shard that ran.
    const previous = ran[0].comparison?.previous;
    const runId = previous?.runId;
    const same =
      typeof runId === "string" &&
      runId.length > 0 &&
      ran.every((report) => report.comparison?.previous?.runId === runId);
    if (same) {
      comparison = { previous, summary: { new: 0, existing: 0, fixed: 0 } };
      for (const report of ran) {
        for (const key of ["new", "existing", "fixed"]) comparison.summary[key] += report.comparison.summary?.[key] ?? 0;
      }
    } else {
      warn?.("Warning: the shards' comparisons can't be combined, because they compared against different earlier runs or none, so the merged results have no comparison.");
    }
  }

  // Every check has passed.
  const target = typeof runDir === "function" ? runDir() : runDir;
  let specs = ordered.flatMap((report) =>
    report.specs.map((spec: any) => ({ ...rebaseCaptures(spec, report.runDir, target), shardIndex: report.shard.index }))
  );
  if (comparison) specs = unfixFailed(specs, comparison.summary);

  // Every shard makes the same selection (ADR 01295). It tells a run whose
  // change affected nothing from one with no specs, so the merge exits as the
  // shards did.
  const { affected } = ordered[0];
  const alike = ordered.every((report) => report.affected?.specs === affected?.specs && report.affected?.runSpecs === affected?.runSpecs);

  const durations = ordered.map((report) => report.durationMs).filter(isCount);
  return {
    startedAt: ordered.map((report) => report.startedAt).filter(Boolean).sort()[0],
    environment: ordered[0].environment,
    shards: { total, merged: ordered.map((report) => report.shard.index), runSpecs: seen.size },
    summary,
    ...(affected && alike && { affected }),
    ...(comparison && { comparison }),
    specs,
    ...(durations.length > 0 && { durationMs: Math.max(...durations) }),
  };
}
