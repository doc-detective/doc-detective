// `doc-detective merge` (ADR 01276): read every shard's results, merge them,
// and finish the merged result the way a run finishes its own.
import fs from "node:fs";
import path from "node:path";
import { mergeShardResults } from "./mergeShardResults.js";
import { getRunOutputDir } from "../core/utils.js";
import { setConfig, discoverConfigPath, loadProjectEnv, log, logLevelEnabled } from "../utils.js";
import { diag } from "../cliOutput.js";
import { finishRun, publishResults } from "../finishRun.js";

// A file system error's cause, in words.
const READ_CAUSES: Record<string, string> = {
  EISDIR: "it's a folder, not a file",
  EACCES: "permission was denied",
  EPERM: "permission was denied",
  ENOENT: "it doesn't exist",
  EMFILE: "too many files are open",
};

function readError(file: string, error: any): Error {
  const cause = READ_CAUSES[error?.code] ?? "the file system refused to read it";
  return new Error(`Couldn't read \`${file}\`: ${cause}.`);
}

// Each argument is a results file or a folder of them (not recursive). An
// earlier merge can leave its own results in the folder, so those are skipped
// there. A merged file named directly still fails the shard check.
function readReports(paths: string[], skipped: (file: string) => void): { file: string; report: any }[] {
  return paths.flatMap((given) => {
    const file = path.resolve(given);
    let names: string[] | undefined;
    try {
      if (fs.statSync(file).isDirectory()) names = fs.readdirSync(file);
    } catch (error: any) {
      throw readError(file, error);
    }
    if (!names) return [{ file, report: readResults(file) }];
    const found = names
      .filter((name) => name.toLowerCase().endsWith(".json"))
      .sort()
      .map((name) => path.join(file, name));
    if (found.length === 0) throw new Error(`Couldn't merge results: \`${file}\` has no \`.json\` files.`);
    const reports = found.map((file) => ({ file, report: readResults(file) }));
    const shards = reports.filter(({ report }) => !isMerged(report));
    if (shards.length === 0) throw new Error(`Couldn't merge results: \`${file}\` has only results that are already merged.`);
    reports.filter(({ report }) => isMerged(report)).forEach(({ file }) => skipped(file));
    return shards;
  });
}

function readResults(file: string): any {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error: any) {
    throw readError(file, error);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Couldn't read \`${file}\`: it isn't valid JSON.`);
  }
}

// Only a merge writes `shards`; a sharded run writes `shard`.
const isMerged = (report: any) => Boolean(report?.shards) && !report.shard;

function countLine(summary: any): string {
  const s = summary?.specs ?? {};
  const total = (s.pass ?? 0) + (s.fail ?? 0) + (s.warning ?? 0) + (s.skipped ?? 0);
  const parts = [
    s.pass > 0 && `${s.pass} passed`,
    s.fail > 0 && `${s.fail} failed`,
    s.warning > 0 && `${s.warning} with warnings`,
    s.skipped > 0 && `${s.skipped} skipped`,
  ].filter(Boolean);
  return [`${total} spec${total === 1 ? "" : "s"}`, ...parts].join(", ");
}

export async function mergeHandler(paths: string[], argv: Record<string, any>) {
  // `merge` takes no `--input`; the global `--no-input` would otherwise leave
  // `input: true` for setConfig to read as a path list.
  const args: any = { ...argv, input: undefined };
  await loadProjectEnv(args);
  const config: any = await setConfig({ configPath: discoverConfigPath(args), args });
  // A failed check throws, so nothing is written; the CLI prints it and exits 2.
  const reports = readReports(paths, (file) => log(`Skipped \`${file}\`: its results are already merged.`, "debug", config));
  // Reserved only once every check passes, exclusively, as a run reserves its
  // folder: a merge in the same millisecond takes the next suffix. The run
  // folder reporter then archives into this same folder, named in `runDir`.
  let runDir = "";
  const merged = mergeShardResults(reports.map(({ report }) => report), {
    paths: reports.map(({ file }) => file),
    // Shown at `error` too: under `--fail-on new` it explains why the gate
    // changed, as finishRun keeps its all-skipped message.
    warn: (message) => {
      if (logLevelEnabled("error", config)) diag(message);
    },
    runDir: () => (runDir = getRunOutputDir(config)),
  });
  const results = { runId: path.basename(runDir), runDir, ...merged };
  const { total } = results.shards;
  log(`Merged ${total} of ${total} shards: ${countLine(results.summary)}.`, "info", config);

  // Named as a run names its results, so the run folder holds
  // `testResults.json`, which `--compare-to` and `previous` read.
  // "runTests" names the files as a run's (`testResults.json`), which
  // `--compare-to` reads (ADR 01276).
  await publishResults(config, results, "runTests");
  finishRun(config, results);
}
