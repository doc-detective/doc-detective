// Combine a shard set's results into one report (ADR 01276). Pure: file
// reading, reporters, and the exit code stay in the `merge` command.

const PREFIX = "Couldn't merge results:";
const LEVELS = ["specs", "tests", "contexts", "steps"] as const;
const COUNTS = ["pass", "fail", "warning", "skipped"] as const;

const isCount = (value: any) => Number.isInteger(value) && value >= 0;
const isShard = (shard: any) =>
  shard && typeof shard === "object" && [shard.index, shard.total, shard.specs, shard.runSpecs].every(isCount);

function fail(message: string): never {
  throw new Error(`${PREFIX} ${message}`);
}

export interface MergeOptions {
  // Each report's source, named in error messages. Without it, reports are
  // named by position.
  paths?: string[];
  // Receives the warning when the shards' comparisons can't be combined.
  warn?: (message: string) => void;
}

export function mergeShardResults(reports: any[], { paths, warn }: MergeOptions = {}): any {
  const name = (i: number) => (paths?.[i] ? `\`${paths[i]}\`` : `report ${i + 1}`);
  if (!Array.isArray(reports) || reports.length === 0) fail("there are no results to merge.");

  reports.forEach((report, i) => {
    if (!isShard(report?.shard)) fail(`${name(i)} isn't a sharded results file. Run with \`--shard\` to make one.`);
  });

  // The total most files agree on is the set's; the first file off it is named.
  const tally = new Map<number, number>();
  for (const report of reports) tally.set(report.shard.total, (tally.get(report.shard.total) ?? 0) + 1);
  const total = [...tally].sort((a, b) => b[1] - a[1])[0][0];
  const odd = reports.findIndex((report) => report.shard.total !== total);
  if (odd !== -1) {
    fail(`${name(odd)} is from a ${reports[odd].shard.total}-shard run, but the others are from a ${total}-shard run.`);
  }

  const runSpecs = [...new Set(reports.map((report) => report.shard.runSpecs))];
  if (runSpecs.length > 1) {
    fail(
      `the shards report ${runSpecs[0]} and ${runSpecs[1]} specs for the whole run, so they ran on different checkouts or configs.`
    );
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
  const ids = (report: any) => new Set<string>((report.specs ?? []).map((spec: any) => spec?.specId));

  // Results don't mark a spec's phase, so a spec in every shard that ran
  // anything is taken as `beforeAll` or `afterAll`, which run on every shard.
  // ponytail: a main spec duplicated into every shard slips past this check;
  // stamp the phase on each spec's results if that needs catching.
  const ran = ordered.filter((report) => report.specs?.length > 0);
  const everywhere = ran.length > 1 ? [...ids(ran[0])].filter((id) => ran.every((r) => ids(r).has(id))) : [];
  const seen = new Map<string, number>();
  for (const report of ran) {
    for (const id of ids(report)) {
      if (everywhere.includes(id)) continue;
      if (seen.has(id)) fail(`spec \`${id}\` ran in shards ${seen.get(id)} and ${report.shard.index}.`);
      seen.set(id, report.shard.index);
    }
  }

  const sum = ordered.reduce((n, report) => n + report.shard.specs, 0);
  if (sum !== runSpecs[0]) {
    fail(`the shards ran ${sum} spec${sum === 1 ? "" : "s"}, but the run has ${runSpecs[0]}.`);
  }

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
    const previous = ran[0].comparison?.previous;
    const same = ran.every((report) => report.comparison && report.comparison.previous?.runId === previous?.runId);
    if (same) {
      comparison = { previous, summary: { new: 0, existing: 0, fixed: 0 } };
      for (const report of ran) {
        for (const key of ["new", "existing", "fixed"]) comparison.summary[key] += report.comparison.summary?.[key] ?? 0;
      }
    } else {
      warn?.("Warning: the shards compared against different earlier runs, so the merged results have no comparison.");
    }
  }

  const durations = ordered.map((report) => report.durationMs).filter(isCount);
  return {
    startedAt: ordered.map((report) => report.startedAt).filter(Boolean).sort()[0],
    environment: ordered[0].environment,
    shards: { total, merged: ordered.map((report) => report.shard.index), runSpecs: runSpecs[0] },
    summary,
    ...(comparison && { comparison }),
    specs: ordered.flatMap((report) =>
      (report.specs ?? []).map((spec: any) => ({ ...spec, shardIndex: report.shard.index }))
    ),
    ...(durations.length > 0 && { durationMs: Math.max(...durations) }),
  };
}
