import { getRunOutputDir, rollUpResults, runArchivesArtifacts } from "../dist/core/utils.js";
import { resolveTests, detectTests } from "../dist/core/index.js";
import { generateSpecId } from "../dist/core/detectTests.js";
import {
  resolveAutoScreenshot,
  resolveAutoRecord,
  buildAutoRecordStep,
  isSyntheticAutoRecordStart,
  mergeAutoRecording,
  contextResultSources,
  runContext,
  stopAllRecordings,
  runSpecs,
} from "../dist/core/tests.js";
import { getEnvironment } from "../dist/core/config.js";
import { registerEnvValue } from "../dist/core/masking.js";
import { reporters, outputResults } from "../dist/utils.js";
import { buildHtml } from "../dist/reporters/htmlReporter.js";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

before(async function () {
  const { expect } = await import("chai");
  global.expect = expect;
});

// Run folder uses the same ISO instant token as the debug dump's filenames.
// REST layout: the run id is the folder name directly under `.doc-detective/runs/`
// (no `run-` prefix). The optional `-<n>` tail covers the ordinal suffix
// getRunOutputDir appends on a same-millisecond collision (`<id>-2`, `<id>-3`,
// …), so directory-scan assertions still match a collided run folder.
// Module-scoped so every describe block can share it.
const RUN_ID_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(-\d+)?$/;

describe("getRunOutputDir", function () {
  let tempBase;

  beforeEach(function () {
    tempBase = fs.mkdtempSync(path.join(os.tmpdir(), "dd-run-artifacts-"));
  });

  afterEach(function () {
    fs.rmSync(tempBase, { recursive: true, force: true });
  });

  it("creates a .doc-detective/runs/<runId> folder under config.output", function () {
    const config = { output: tempBase };
    const dir = getRunOutputDir(config);
    expect(path.dirname(dir)).to.equal(
      path.resolve(tempBase, ".doc-detective", "runs")
    );
    expect(path.basename(dir)).to.match(RUN_ID_RE);
    expect(fs.existsSync(dir)).to.equal(true);
  });

  it("memoizes the run folder on the config object", function () {
    const config = { output: tempBase };
    const first = getRunOutputDir(config);
    const second = getRunOutputDir(config);
    expect(second).to.equal(first);
  });

  it("suffixes the folder when a same-instant run already created it", function () {
    const stamp = "2026-06-12T12-00-00-000Z";
    const first = getRunOutputDir({ output: tempBase, __runTimestamp: stamp });
    const second = getRunOutputDir({ output: tempBase, __runTimestamp: stamp });
    expect(path.basename(first)).to.equal(stamp);
    expect(path.basename(second)).to.equal(`${stamp}-2`);
  });

  it("creates the run folder next to a report-file output path", function () {
    const config = { output: path.join(tempBase, "results.json") };
    const dir = getRunOutputDir(config);
    expect(path.dirname(dir)).to.equal(
      path.resolve(tempBase, ".doc-detective", "runs")
    );
  });

  it("coerces a non-string output instead of throwing", function () {
    // A programmatic caller could hand a PathLike; the extension check and
    // path ops assume a string, so it must be coerced defensively.
    const config = { output: { toString: () => tempBase } };
    const dir = getRunOutputDir(config);
    expect(path.dirname(dir)).to.equal(
      path.resolve(tempBase, ".doc-detective", "runs")
    );
    expect(fs.existsSync(dir)).to.equal(true);
  });

  it("returns the run folder path without creating it when create is false", function () {
    const config = { output: tempBase };
    const dir = getRunOutputDir(config, { create: false });
    expect(path.dirname(dir)).to.equal(
      path.resolve(tempBase, ".doc-detective", "runs")
    );
    expect(path.basename(dir)).to.match(RUN_ID_RE);
    // No folder — not even the .doc-detective root — should touch disk.
    expect(fs.existsSync(path.resolve(tempBase, ".doc-detective"))).to.equal(
      false
    );
  });

  it("creates the memoized folder when a later create:true call writes", function () {
    const config = { output: tempBase };
    const lazy = getRunOutputDir(config, { create: false });
    expect(fs.existsSync(lazy)).to.equal(false);
    const eager = getRunOutputDir(config);
    expect(eager).to.equal(lazy);
    expect(fs.existsSync(eager)).to.equal(true);
  });
});

// Both auto-capture keys off, so a test isolates the reporter gate.
const OFF = { autoScreenshot: false, autoRecord: false };

describe("runArchivesArtifacts", function () {
  it("is true when reporters include runFolder (case-insensitive)", function () {
    expect(runArchivesArtifacts({ reporters: ["terminal", "runFolder"] })).to.equal(
      true
    );
    expect(runArchivesArtifacts({ reporters: ["RUNFOLDER"] })).to.equal(true);
  });

  it("is false when reporters are set but exclude runFolder", function () {
    expect(
      runArchivesArtifacts({ reporters: ["terminal", "json", "html"], ...OFF })
    ).to.equal(false);
  });

  it("is false for an empty reporters array, which means no reporters", function () {
    // outputResults runs no file reporter for an explicit empty list, as
    // when --json or --plain replaces the only reporter (ADR 01166).
    expect(runArchivesArtifacts({ reporters: [], ...OFF })).to.equal(false);
  });

  it("matches reporter tokens verbatim like outputResults (no trimming)", function () {
    // outputResults matches tokens as-is, so a padded `" runFolder "` runs no
    // reporter — the gate must agree, or it would reserve an empty folder.
    expect(runArchivesArtifacts({ reporters: [" runFolder "], ...OFF })).to.equal(false);
    expect(runArchivesArtifacts({ reporters: ["runFolder"], ...OFF })).to.equal(true);
    // A non-empty list with only blank/non-matching tokens is still an
    // override that excludes runFolder.
    expect(runArchivesArtifacts({ reporters: ["", "  "], ...OFF })).to.equal(false);
  });

  it("does not treat a function reporter as the runFolder reporter", function () {
    // outputResults runs function reporters as-is; none of them is the
    // runFolder reporter, so a function-only override must not gate a folder.
    expect(runArchivesArtifacts({ reporters: [() => {}], ...OFF })).to.equal(false);
  });

  it("recognizes the internal runFolderReporter key verbatim, not just the shorthand", function () {
    // outputResults resolves the exact `runFolderReporter` key via its default
    // branch, but only verbatim — a padded or mis-cased variant runs nothing.
    expect(runArchivesArtifacts({ reporters: ["runFolderReporter"], ...OFF })).to.equal(
      true
    );
    expect(
      runArchivesArtifacts({ reporters: ["terminal", " runFolderReporter "], ...OFF })
    ).to.equal(false);
  });

  it("is true when autoScreenshot is on even without the runFolder reporter", function () {
    expect(
      runArchivesArtifacts({ reporters: ["terminal"], autoScreenshot: true })
    ).to.equal(true);
  });

  it("is true when a spec enables autoScreenshot and runFolder is off", function () {
    expect(
      runArchivesArtifacts({ reporters: ["terminal"] }, [
        { autoScreenshot: true, tests: [{}] },
      ])
    ).to.equal(true);
  });

  it("is true when a test enables autoScreenshot and runFolder is off", function () {
    expect(
      runArchivesArtifacts({ reporters: ["terminal"] }, [
        { tests: [{ autoScreenshot: true }] },
      ])
    ).to.equal(true);
  });

  it("respects a test-level autoScreenshot:false override of a global true", function () {
    // resolveAutoScreenshot is test > spec > config, so a per-test false
    // disables screenshots even when config.autoScreenshot is true — the run
    // writes nothing, so it must not eagerly create the folder.
    expect(
      runArchivesArtifacts(
        { reporters: ["terminal"], autoScreenshot: true, autoRecord: false },
        [{ tests: [{ autoScreenshot: false }] }]
      )
    ).to.equal(false);
  });

  it("Boolean-coerces a truthy non-boolean autoScreenshot (API callers)", function () {
    expect(
      runArchivesArtifacts({ reporters: ["terminal"], autoScreenshot: "true" })
    ).to.equal(true);
    expect(
      runArchivesArtifacts({ reporters: ["terminal"] }, [
        { tests: [{ autoScreenshot: "yes" }] },
      ])
    ).to.equal(true);
  });

  it("is false only when every test turns both keys off and runFolder is off", function () {
    expect(
      runArchivesArtifacts({ reporters: ["terminal"] }, [
        { autoRecord: false, tests: [{ autoScreenshot: false }, { autoScreenshot: false }] },
      ])
    ).to.equal(false);
    // One test left unset still captures, so the run folder runs (ADR 01177).
    expect(
      runArchivesArtifacts({ reporters: ["terminal"] }, [
        { autoRecord: false, tests: [{ autoScreenshot: false }, {}] },
      ])
    ).to.equal(true);
  });

  // Unset means on (ADR 01177): the run folder runs even when `reporters`
  // leaves it out.
  it("is true when both keys are unset, even when reporters leave runFolder out", function () {
    expect(runArchivesArtifacts({ reporters: ["junit"] })).to.equal(true);
    expect(
      runArchivesArtifacts({ reporters: ["junit"] }, [{ tests: [{}] }])
    ).to.equal(true);
    expect(runArchivesArtifacts({ reporters: ["junit"], ...OFF })).to.equal(false);
  });

  // ADR 01231: downloads land in the run folder, so a test that checks one
  // reserves the folder even when nothing else writes to it.
  it("is true when a test checks a download, and false for a path check", function () {
    const off = { reporters: ["terminal"], ...OFF };
    const withStep = (checkFile) => [
      { tests: [{ contexts: [{ steps: [{ checkFile }] }] }] },
    ];
    expect(runArchivesArtifacts(off, withStep({ download: "*.csv" }))).to.equal(true);
    expect(runArchivesArtifacts(off, withStep({ path: "a.txt" }))).to.equal(false);
    expect(
      runArchivesArtifacts(off, [{ tests: [{ steps: [{ checkFile: { download: "*.csv" } }] }] }])
    ).to.equal(true);
  });

  it("is true when autoRecord is on even without the runFolder reporter", function () {
    // autoRecord videos land in the run folder, so it must be archived too.
    expect(
      runArchivesArtifacts({ reporters: ["terminal"], autoRecord: true })
    ).to.equal(true);
    expect(
      runArchivesArtifacts({ reporters: ["terminal"] }, [
        { autoRecord: true, tests: [{}] },
      ])
    ).to.equal(true);
    expect(
      runArchivesArtifacts({ reporters: ["terminal"] }, [
        { tests: [{ autoRecord: true }] },
      ])
    ).to.equal(true);
  });

  it("respects a test-level autoRecord:false override of a global true", function () {
    expect(
      runArchivesArtifacts(
        { reporters: ["terminal"], autoRecord: true, autoScreenshot: false },
        [{ tests: [{ autoRecord: false }] }]
      )
    ).to.equal(false);
  });

  it("is true when reporters are unset (the default set includes runFolder)", function () {
    expect(runArchivesArtifacts({})).to.equal(true);
    expect(runArchivesArtifacts()).to.equal(true);
  });
});

describe("runSpecs run-folder creation", function () {
  this.timeout(120000);
  let tempBase;

  beforeEach(function () {
    tempBase = fs.mkdtempSync(path.join(os.tmpdir(), "dd-run-create-"));
  });

  afterEach(function () {
    fs.rmSync(tempBase, { recursive: true, force: true });
  });

  // One spec / test / context with a single non-driver step so no browser or
  // Appium server is needed.
  function fixture(extraConfig = {}) {
    return {
      config: {
        logLevel: "silent",
        telemetry: { send: false },
        environment: getEnvironment(),
        concurrentRunners: 1,
        output: tempBase,
        ...extraConfig,
      },
      specs: [
        {
          specId: "spec-1",
          tests: [
            {
              testId: "spec-1-test-1",
              contexts: [
                {
                  contextId: "spec-1-test-1-context-1",
                  steps: [{ stepId: "s1", runShell: "echo hi" }],
                },
              ],
            },
          ],
        },
      ],
    };
  }

  it("does not create a run folder when the runFolder reporter is deselected and both keys are off", async function () {
    await runSpecs({
      resolvedTests: fixture({ reporters: ["terminal", "json"], ...OFF }),
    });
    expect(fs.existsSync(path.resolve(tempBase, ".doc-detective"))).to.equal(
      false
    );
  });

  it("creates a run folder when reporters leave runFolder out and the keys are unset", async function () {
    await runSpecs({
      resolvedTests: fixture({ reporters: ["junit"] }),
    });
    expect(
      fs.existsSync(path.resolve(tempBase, ".doc-detective", "runs"))
    ).to.equal(true);
  });

  it("creates a run folder when the runFolder reporter is active", async function () {
    await runSpecs({
      resolvedTests: fixture({ reporters: ["terminal", "json", "runFolder"] }),
    });
    const runsRoot = path.resolve(tempBase, ".doc-detective", "runs");
    expect(fs.existsSync(runsRoot)).to.equal(true);
    expect(
      fs.readdirSync(runsRoot).some((name) => RUN_ID_RE.test(name))
    ).to.equal(true);
  });

  it("does not create a run folder when a test disables autoScreenshot despite a global true", async function () {
    // config.autoScreenshot:true but the only test overrides to false → no
    // screenshots fire, and with runFolder off nothing should be archived.
    const resolved = fixture({
      reporters: ["terminal", "json"],
      autoScreenshot: true,
      autoRecord: false,
    });
    resolved.specs[0].tests[0].autoScreenshot = false;
    await runSpecs({ resolvedTests: resolved });
    expect(fs.existsSync(path.resolve(tempBase, ".doc-detective"))).to.equal(
      false
    );
  });

  it("creates the run folder when a test enables autoScreenshot but runFolder is off", async function () {
    // Per-spec/test autoScreenshot must still reserve the folder up front
    // (atomic creation), even when global config.autoScreenshot is unset and
    // the runFolder reporter is deselected.
    const resolved = fixture({ reporters: ["terminal", "json"], ...OFF });
    resolved.specs[0].tests[0].autoScreenshot = true;
    await runSpecs({ resolvedTests: resolved });
    const runsRoot = path.resolve(tempBase, ".doc-detective", "runs");
    expect(fs.existsSync(runsRoot)).to.equal(true);
    expect(
      fs.readdirSync(runsRoot).some((name) => RUN_ID_RE.test(name))
    ).to.equal(true);
  });
});

describe("runFolder reporter", function () {
  let tempBase;

  beforeEach(function () {
    tempBase = fs.mkdtempSync(path.join(os.tmpdir(), "dd-run-folder-"));
  });

  afterEach(function () {
    fs.rmSync(tempBase, { recursive: true, force: true });
  });

  it("writes testResults.json into the run folder stamped on the results", async function () {
    const runDir = path.join(
      tempBase,
      ".doc-detective",
      "runs",
      "20260612-130000"
    );
    // runSpecs creates the run folder before the reporter runs; the reporter's
    // confinement check resolves real paths, so the folder must exist on disk.
    fs.mkdirSync(runDir, { recursive: true });
    const results = { runId: "20260612-130000", runDir, summary: {}, specs: [] };
    const written = await reporters.runFolderReporter({}, tempBase, results, {
      command: "runTests",
    });
    expect(written).to.equal(path.resolve(runDir, "testResults.json"));
    const parsed = JSON.parse(fs.readFileSync(written, "utf8"));
    expect(parsed.runId).to.equal("20260612-130000");
  });

  it("rejects a stamped runDir that symlinks outside the .doc-detective/runs/ root", async function () {
    // A runDir that lives under .doc-detective/runs/ but is a symlink resolving
    // outside the output tree must not slip past the confinement check.
    const runsRoot = path.resolve(tempBase, ".doc-detective", "runs");
    fs.mkdirSync(runsRoot, { recursive: true });
    const outsideTarget = fs.mkdtempSync(path.join(os.tmpdir(), "dd-escape-"));
    const linkPath = path.join(runsRoot, "2026-06-12T13-00-00-000Z");
    let symlinkSupported = true;
    try {
      fs.symlinkSync(outsideTarget, linkPath, "junction");
    } catch {
      // Symlink creation can require privileges on some Windows setups; skip
      // rather than fail the suite where the OS won't allow it.
      symlinkSupported = false;
    }
    if (!symlinkSupported) {
      fs.rmSync(outsideTarget, { recursive: true, force: true });
      this.skip();
      return;
    }
    try {
      const written = await reporters.runFolderReporter(
        {},
        tempBase,
        { runDir: linkPath, summary: {}, specs: [] },
        { command: "runTests" }
      );
      // Wrote into a fresh in-tree folder, not the escaping symlink target.
      expect(fs.realpathSync(path.dirname(written))).to.not.equal(
        fs.realpathSync(outsideTarget)
      );
      expect(fs.readdirSync(outsideTarget)).to.have.lengthOf(0);
    } finally {
      fs.rmSync(outsideTarget, { recursive: true, force: true });
    }
  });

  it("rejects a stamped runDir from the old run-<id>/ layout (under .doc-detective/ but not runs/)", async function () {
    // The confinement root tightened from `.doc-detective/` to
    // `.doc-detective/runs/`. A legacy runDir stamped in the old flat layout
    // (`.doc-detective/run-<id>/`, a sibling of `runs/`, not a child of it)
    // must now be rejected and re-derived to a fresh in-tree `runs/<id>` folder
    // rather than written to beside the report it no longer matches.
    const oldLayoutDir = path.join(
      tempBase,
      ".doc-detective",
      "run-20260612-130000"
    );
    fs.mkdirSync(oldLayoutDir, { recursive: true });
    const written = await reporters.runFolderReporter(
      {},
      tempBase,
      { runDir: oldLayoutDir, summary: {}, specs: [] },
      { command: "runTests" }
    );
    // Not written into the old-layout folder…
    expect(path.dirname(written)).to.not.equal(oldLayoutDir);
    expect(fs.readdirSync(oldLayoutDir)).to.have.lengthOf(0);
    // …but into a fresh folder under the new `runs/` collection.
    expect(
      path.relative(path.resolve(tempBase, ".doc-detective", "runs"), written)
    ).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(-\d+)?[\\/]/);
  });

  it("rejects a stamped runDir equal to the runs/ collection root (must be a child)", async function () {
    // A stamped runDir that IS the `runs/` root (not a child run folder) would,
    // if accepted, archive to `.doc-detective/runs/testResults.json` and mix
    // every run's results into one file. The confinement requires a strict
    // child, so this is rejected and re-derived to a fresh `runs/<id>` folder.
    const runsRoot = path.resolve(tempBase, ".doc-detective", "runs");
    fs.mkdirSync(runsRoot, { recursive: true });
    const written = await reporters.runFolderReporter(
      {},
      tempBase,
      { runDir: runsRoot, summary: {}, specs: [] },
      { command: "runTests" }
    );
    // The archive is a child of runs/, never runs/testResults.json itself.
    expect(path.dirname(written)).to.not.equal(runsRoot);
    expect(path.basename(path.dirname(written))).to.match(RUN_ID_RE);
  });

  it("ignores a results.runDir outside the output's .doc-detective root", async function () {
    // Results can originate outside the local process (API runs); a garbled
    // or malicious runDir must not redirect the write outside the output.
    const evilDir = path.join(tempBase, "elsewhere", "run-x");
    const written = await reporters.runFolderReporter(
      {},
      tempBase,
      { runDir: evilDir, summary: {}, specs: [] },
      { command: "runTests" }
    );
    expect(written).to.not.include(path.join("elsewhere", "run-x"));
    expect(
      path.relative(path.resolve(tempBase, ".doc-detective", "runs"), written)
    ).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z[\\/]/);
    expect(fs.existsSync(evilDir)).to.equal(false);
  });

  it("derives a run folder from the output path when results carry none", async function () {
    const written = await reporters.runFolderReporter(
      {},
      tempBase,
      { summary: {}, specs: [] },
      { command: "runTests" }
    );
    expect(written).to.match(/testResults\.json$/);
    expect(
      path.relative(path.resolve(tempBase, ".doc-detective", "runs"), written)
    ).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z[\\/]/);
  });

  it("archives beside an existing file-path output, not inside it (any extension)", async function () {
    // The runFolder reporter accepts a file path — not just a directory — and
    // an existing file of any extension archives next to it, not inside a
    // directory named after it.
    const fileOutput = path.join(tempBase, "results.log");
    fs.writeFileSync(fileOutput, "x");
    const written = await reporters.runFolderReporter(
      {},
      fileOutput,
      { summary: {}, specs: [] },
      { command: "runTests" }
    );
    expect(
      path.relative(path.resolve(tempBase, ".doc-detective", "runs"), written)
    ).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z[\\/]/);
  });

  it("keeps a report-extension output beside its parent even if it exists as a directory", async function () {
    // A directory oddly named `reports.json` must resolve the same way
    // getRunOutputDir does (strip the extension → parent), so the reporter's
    // confinement root never diverges from the stamped runDir.
    const dirOutput = path.join(tempBase, "reports.json");
    fs.mkdirSync(dirOutput);
    const written = await reporters.runFolderReporter(
      {},
      dirOutput,
      { summary: {}, specs: [] },
      { command: "runTests" }
    );
    // Archived beside `reports.json`, i.e. under <tempBase>/.doc-detective.
    expect(
      path.relative(path.resolve(tempBase, ".doc-detective", "runs"), written)
    ).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z[\\/]/);
    expect(
      fs.existsSync(path.join(dirOutput, ".doc-detective"))
    ).to.equal(false);
  });

  it("treats a non-existent dotted output as a directory (matches getRunOutputDir)", async function () {
    // A not-yet-created path like `reports.v1` must stay a directory, so the
    // archive root agrees with the stamped runDir / autoScreenshot folder
    // instead of diverging to the parent.
    const dirOutput = path.join(tempBase, "reports.v1");
    const written = await reporters.runFolderReporter(
      {},
      dirOutput,
      { summary: {}, specs: [] },
      { command: "runTests" }
    );
    expect(
      path.relative(path.resolve(dirOutput, ".doc-detective", "runs"), written)
    ).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z[\\/]/);
  });

  it("also writes an HTML report beside the JSON in the run folder", async function () {
    const runDir = path.join(
      tempBase,
      ".doc-detective",
      "runs",
      "20260612-140000"
    );
    fs.mkdirSync(runDir, { recursive: true });
    const results = { runId: "20260612-140000", runDir, summary: {}, specs: [] };
    const written = await reporters.runFolderReporter({}, tempBase, results, {
      command: "runTests",
    });
    // Return value stays the JSON path; HTML is a side artifact.
    expect(written).to.equal(path.resolve(runDir, "testResults.json"));
    const htmlFile = path.resolve(runDir, "testResults.html");
    expect(fs.existsSync(htmlFile)).to.equal(true);
    const html = fs.readFileSync(htmlFile, "utf8");
    expect(html).to.include("<!DOCTYPE html>");
    expect(html).to.include("20260612-140000");
  });


  it("writes the HTML beside the JSON when the stamped runDir is rejected", async function () {
    // When the stamped runDir is outside the output tree, both artifacts must
    // land together in the fresh in-tree run folder.
    const evilDir = path.join(tempBase, "elsewhere", "run-x");
    const written = await reporters.runFolderReporter(
      {},
      tempBase,
      { runDir: evilDir, summary: {}, specs: [] },
      { command: "runTests" }
    );
    const htmlFile = path.resolve(path.dirname(written), "testResults.html");
    expect(fs.existsSync(htmlFile)).to.equal(true);
    expect(fs.existsSync(evilDir)).to.equal(false);
  });

  it("keeps the JSON archive when the HTML write fails (best-effort)", async function () {
    const runDir = path.join(
      tempBase,
      ".doc-detective",
      "runs",
      "20260612-160000"
    );
    fs.mkdirSync(runDir, { recursive: true });
    // Force only the HTML write to fail without mocking internals: occupy the
    // HTML path with a directory so fs.writeFileSync throws (EISDIR/EPERM),
    // while the JSON write to a different filename still succeeds. Validates
    // the inner try/catch — an HTML failure must not break the JSON archive.
    fs.mkdirSync(path.join(runDir, "testResults.html"));
    const results = { runId: "20260612-160000", runDir, summary: {}, specs: [] };
    const written = await reporters.runFolderReporter({}, tempBase, results, {
      command: "runTests",
    });
    // JSON still written and returned; the call did not throw.
    expect(written).to.equal(path.resolve(runDir, "testResults.json"));
    expect(JSON.parse(fs.readFileSync(written, "utf8")).runId).to.equal(
      "20260612-160000"
    );
    // The HTML path remains the pre-existing directory (the write never ran).
    expect(
      fs.statSync(path.join(runDir, "testResults.html")).isDirectory()
    ).to.equal(true);
  });

  it("exports buildHtml that embeds the report data", function () {
    const html = buildHtml({ runId: "abc123", summary: {}, specs: [] });
    expect(html).to.be.a("string");
    expect(html).to.include("<!DOCTYPE html>");
    expect(html).to.include("abc123");
  });
});

// ADR 01177, DA6: the runFolder reporter runs whenever the run archives
// artifacts — runSpecs reserved the run folder because autoScreenshot or
// autoRecord is on at some level — even when `reporters` leaves it out.
describe("outputResults adds the runFolder reporter", function () {
  let tempBase;
  beforeEach(function () {
    tempBase = fs.mkdtempSync(path.join(os.tmpdir(), "dd-add-runfolder-"));
  });
  afterEach(function () {
    fs.rmSync(tempBase, { recursive: true, force: true });
  });

  const run = (reserve) => {
    const runDir = path.join(tempBase, ".doc-detective", "runs", "20260612-130000");
    if (reserve) fs.mkdirSync(runDir, { recursive: true });
    return { runId: "20260612-130000", runDir, summary: {}, specs: [] };
  };

  it("runs it beside the listed reporters when the run reserved its folder", async function () {
    const results = run(true);
    const written = await outputResults(
      { reporters: ["json"], outputDir: tempBase, logLevel: "silent" },
      path.join(tempBase, "out.json"),
      results,
      { command: "runTests" }
    );
    expect(written).to.include(path.resolve(results.runDir, "testResults.json"));
  });

  it("leaves it out when the run reserved no folder", async function () {
    const results = run(false);
    const written = await outputResults(
      { reporters: ["json"], outputDir: tempBase, logLevel: "silent" },
      path.join(tempBase, "out.json"),
      results,
      { command: "runTests" }
    );
    expect(written.filter(Boolean).some((p) => String(p).endsWith("testResults.json"))).to.equal(false);
    expect(fs.existsSync(results.runDir)).to.equal(false);
  });

  it("doesn't run it twice when it's already listed", async function () {
    const results = run(true);
    const written = await outputResults(
      { reporters: ["runFolder"], outputDir: tempBase, logLevel: "silent" },
      tempBase,
      results,
      { command: "runTests" }
    );
    expect(written).to.have.lengthOf(1);
  });
});

// The synthetic ~autorecord start stays out of the automatic screenshots'
// numbering (ADR 01177). The runner's marker decides, not the stepId, so an
// authored step named like it still counts.
describe("isSyntheticAutoRecordStart", function () {
  it("matches the synthetic start by its marker, and nothing authored", function () {
    expect(
      isSyntheticAutoRecordStart({ stepId: "t~autorecord", record: { path: "x.mp4" }, __autoRecord: true })
    ).to.equal(true);
    expect(isSyntheticAutoRecordStart({ stepId: "login~autorecord", record: { path: "x.mp4" } })).to.equal(false);
    expect(isSyntheticAutoRecordStart({ stepId: "stop", stopRecord: true })).to.equal(false);
  });
});

// The automatic recording isn't a step: it's the context's autoRecording field
// (ADR 01179).
describe("a context's autoRecording", function () {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const MARKERS = /__autoRecord|~autorecord/;
  const RELATIVE_VIDEO = "specs/s/tests/t/contexts/c/recordings/c.mp4";
  let tempOutput;
  let config;
  let video;

  beforeEach(function () {
    tempOutput = fs.mkdtempSync(path.join(os.tmpdir(), "dd-auto-recording-"));
    config = { logLevel: "silent", output: tempOutput };
    video = path.join(getRunOutputDir(config), ...RELATIVE_VIDEO.split("/"));
    fs.mkdirSync(path.dirname(video), { recursive: true });
  });

  afterEach(function () {
    fs.rmSync(tempOutput, { recursive: true, force: true });
  });

  describe("the roll-up (DR1)", function () {
    const rollUp = (results, autoRecording) =>
      rollUpResults(contextResultSources({ steps: results.map((result) => ({ result })), autoRecording }));

    it("lets a FAIL or WARNING recording set the context's result", function () {
      expect(rollUp(["PASS"], { result: "FAIL" })).to.equal("FAIL");
      expect(rollUp(["SKIPPED"], { result: "FAIL" })).to.equal("FAIL");
      expect(rollUp(["PASS"], { result: "WARNING" })).to.equal("WARNING");
      expect(rollUp(["SKIPPED"], { result: "WARNING" })).to.equal("WARNING");
      // A step's FAIL still outranks a recording's WARNING.
      expect(rollUp(["FAIL"], { result: "WARNING" })).to.equal("FAIL");
    });

    it("doesn't let a PASS or SKIPPED recording change it", function () {
      expect(rollUp(["SKIPPED"], { result: "PASS" })).to.equal("SKIPPED");
      expect(rollUp(["SKIPPED"], { result: "SKIPPED" })).to.equal("SKIPPED");
      expect(rollUp(["PASS"], { result: "SKIPPED" })).to.equal("PASS");
      expect(rollUp(["WARNING"], { result: "PASS" })).to.equal("WARNING");
    });

    it("rolls up the steps alone when there's no recording", function () {
      expect(rollUp(["PASS", "SKIPPED"], undefined)).to.equal("PASS");
    });

    // A failed automatic stop on a dead session is a retryable failure, so the
    // end-of-context session probe reads the same list.
    it("gives the dead-session probe a failed recording to find", function () {
      const failed = (report) => contextResultSources(report).some((source) => source.result === "FAIL");
      expect(failed({ steps: [{ result: "PASS" }], autoRecording: { result: "FAIL" } })).to.equal(true);
      expect(failed({ steps: [{ result: "PASS" }], autoRecording: { result: "SKIPPED" } })).to.equal(false);
      expect(failed({ steps: [{ result: "PASS" }] })).to.equal(false);
    });
  });

  describe("the stop's merge (stopAllRecordings)", function () {
    const stop = async (recordings, contextReport = { steps: [] }) => {
      await stopAllRecordings({ config, context: {}, driver: { state: { recordings } }, contextReport });
      return contextReport;
    };
    // The device engine's stop writes the payload it's handed, with no browser
    // or ffmpeg. The probe can't read this payload, so there's no metadata.
    const savedHandle = (overrides = {}) => ({
      type: "appium",
      synthetic: true,
      targetPath: video,
      driver: { stopRecordingScreen: async () => Buffer.from("video").toString("base64") },
      ...overrides,
    });
    const unsavedHandle = (overrides = {}) => ({
      type: "appium-pending",
      synthetic: true,
      targetPath: video,
      startError: "Couldn't start the device recording: boom",
      ...overrides,
    });
    const throwingHandle = (message, overrides = {}) => ({
      synthetic: true,
      get type() {
        throw new Error(message);
      },
      ...overrides,
    });
    const startedAt = "2026-11-06T02:33:29.010Z";

    it("adds a saved file's path, relative to the run folder, and no step", async function () {
      const report = await stop([savedHandle()], { steps: [], autoRecording: { result: "PASS", startedAt } });
      expect(report.steps).to.deep.equal([]);
      expect(report.autoRecording).to.deep.equal({
        result: "PASS",
        startedAt,
        recordingPath: RELATIVE_VIDEO,
        format: "mp4",
      });
      expect(fs.existsSync(video)).to.equal(true);
    });

    it("lets a stop that fails win, with its description and no path", async function () {
      const report = await stop([unsavedHandle()], { steps: [], autoRecording: { result: "PASS", startedAt } });
      expect(report.steps).to.deep.equal([]);
      expect(report.autoRecording).to.deep.equal({
        result: "FAIL",
        resultDescription: "Couldn't start the device recording: boom",
        resultCode: "assertion",
        startedAt,
      });
    });

    it("never FAILs a defaulted recording's stop", async function () {
      const report = await stop([unsavedHandle({ defaulted: true })], { steps: [], autoRecording: { result: "PASS", startedAt } });
      expect(report.autoRecording.result).to.equal("SKIPPED");
      expect(report.autoRecording.resultDescription).to.equal(
        "Skipped: couldn't save the automatic recording: boom. Set `autoRecord: false` to turn it off."
      );
      expect(report.autoRecording).to.not.have.property("recordingPath");
    });

    it("records a stop that throws, and drains the handle", async function () {
      const handles = [throwingHandle("boom")];
      const report = await stop(handles, { steps: [], autoRecording: { result: "PASS", startedAt } });
      expect(handles).to.deep.equal([]);
      expect(report.steps).to.deep.equal([]);
      expect(report.autoRecording).to.deep.equal({
        result: "FAIL",
        resultDescription: "Couldn't stop recording. boom",
        resultCode: "assertion",
        startedAt,
      });
    });

    it("never FAILs a defaulted recording's stop that throws", async function () {
      const report = await stop([throwingHandle("boom", { defaulted: true })], { steps: [], autoRecording: { result: "PASS" } });
      expect(report.autoRecording).to.deep.equal({
        result: "SKIPPED",
        resultDescription:
          "Skipped: couldn't save the automatic recording: boom. Set `autoRecord: false` to turn it off.",
      });
    });

    it("lets a WARNING win over a PASS", async function () {
      // A stale span reports WARNING, with nothing saved.
      const stale = {
        type: "phantom",
        synthetic: true,
        targetPath: video,
        checkpoints: {
          entries: [{ fileName: "01.png", baselineMissing: true }],
          baselineDir: tempOutput,
          maxVariation: 0.05,
        },
      };
      const report = await stop([stale], { steps: [], autoRecording: { result: "PASS", startedAt } });
      expect(report.autoRecording.result).to.equal("WARNING");
      expect(report.autoRecording.resultDescription).to.match(/appears stale/);
    });

    it("keeps the worse result when the later one is better, and still adds the file", async function () {
      const earlier = { result: "WARNING", resultDescription: "Earlier warning." };
      const report = await stop([savedHandle()], { steps: [], autoRecording: earlier });
      expect(report.autoRecording).to.deep.equal({
        ...earlier,
        recordingPath: RELATIVE_VIDEO,
        format: "mp4",
      });
    });

    it("masks the merged description, on both paths", async function () {
      registerEnvValue("DD_R2A_SECRET", "s3cr3t-value");
      for (const handle of [
        unsavedHandle({ startError: "Couldn't start the device recording: s3cr3t-value" }),
        throwingHandle("s3cr3t-value"),
      ]) {
        const report = await stop([handle]);
        expect(report.autoRecording.resultDescription).to.include("***DD_R2A_SECRET***");
        expect(JSON.stringify(report)).to.not.include("s3cr3t-value");
      }
    });

    it("leaves your own recording's teardown stop as a step with its own ID", async function () {
      const own = unsavedHandle({ synthetic: undefined, startError: undefined });
      const report = await stop([savedHandle(), own], { steps: [], autoRecording: { result: "PASS", startedAt } });
      expect(report.steps).to.have.lengthOf(1);
      expect(report.steps[0].stopRecord).to.equal(true);
      expect(report.steps[0].result).to.equal("SKIPPED");
      expect(report.steps[0].stepId).to.match(UUID);
      expect(report.autoRecording.result).to.equal("PASS");
      expect(report.autoRecording.recordingPath).to.equal(RELATIVE_VIDEO);
    });
  });

  describe("the start (runContext)", function () {
    // No driver steps, so no browser starts: the synthetic start runs through
    // the real step loop, and fails or skips before it needs a driver.
    const runWith = (record, markers = {}, contextKeys = {}) => {
      const environment = getEnvironment();
      return runContext({
        config,
        spec: { specId: "s" },
        test: { testId: "t" },
        context: {
          contextId: "c",
          platform: environment.platform,
          ...contextKeys,
          steps: [
            {
              stepId: "t~autorecord",
              description: "Automatic full-context recording",
              record: { overwrite: "true", ...record },
              __autoRecord: true,
              ...markers,
            },
            { stepId: "shell", runShell: "node --version" },
          ],
        },
        runnerDetails: { environment, availableApps: [] },
        metaValues: { specs: { s: { tests: { t: { contexts: {} } } } } },
        installAttempts: new Map(),
        warmUpResults: new Map(),
      });
    };
    // A path whose variable isn't set fails the start before anything else.
    const unstartable = () => ({ path: path.join(path.dirname(video), "$DD_R2A_UNSET", "c.mp4") });
    const failedPreflight = {
      __recordingPreflight: { browser: { ok: false, reason: "ffmpeg isn't available (x)", fix: "run y" } },
    };

    // DR2: the start is the first step, so its failure stops the context.
    it("stops the context when a strict start fails", async function () {
      const report = await runWith(unstartable());
      expect(report.result).to.equal("FAIL");
      expect(Object.keys(report.autoRecording).sort()).to.deep.equal(["result", "resultCode", "resultDescription"]);
      expect(report.autoRecording.result).to.equal("FAIL");
      expect(report.autoRecording.resultDescription).to.match(/^Couldn't start the recording\./);
      expect(report.steps.map((s) => [s.stepId, s.result])).to.deep.equal([["shell", "SKIPPED"]]);
      expect(JSON.stringify(report)).to.not.match(MARKERS);
    });

    it("runs the steps when a defaulted start fails", async function () {
      const report = await runWith(unstartable(), { __autoRecordDefaulted: true });
      expect(report.result).to.equal("PASS");
      expect(report.autoRecording.result).to.equal("SKIPPED");
      expect(report.autoRecording.resultDescription).to.match(/^Skipped: couldn't start the automatic recording: /);
      expect(report.autoRecording.resultDescription).to.match(/Set `autoRecord: false` to turn it off\.$/);
      expect(report.steps.map((s) => [s.stepId, s.result])).to.deep.equal([["shell", "PASS"]]);
      expect(JSON.stringify(report)).to.not.match(MARKERS);
    });

    // DR3: strict `true` with a failed preflight reports why.
    it("reports a strict start's failed preflight as SKIPPED with its fix", async function () {
      const report = await runWith({ path: video, engine: "browser" }, {}, failedPreflight);
      expect(report.result).to.equal("PASS");
      expect(report.autoRecording).to.deep.equal({
        result: "SKIPPED",
        resultDescription: "Skipped: ffmpeg isn't available (x). To record, run y, and rerun.",
      });
      expect(report.steps.map((s) => s.stepId)).to.deep.equal(["shell"]);
    });

    // A context with no browser, app, or device session (shell and process
    // surfaces only) has nothing to own a started capture. An existing target
    // with checkpoints on hands back a handle without spawning ffmpeg, so the
    // no-session branch runs the same on every host (the fixture covers ffmpeg).
    for (const [label, markers] of [
      ["unset", { __autoRecordDefaulted: true }],
      ["strict", {}],
    ]) {
      it(`skips the automatic recording of a context with no session to record (${label})`, async function () {
        fs.mkdirSync(path.dirname(video), { recursive: true });
        fs.writeFileSync(video, "");
        const report = await runWith({ path: video, overwrite: "false", checkpoints: true }, markers);
        expect(report.result).to.equal("PASS");
        expect(report.autoRecording).to.deep.equal({
          result: "SKIPPED",
          resultDescription:
            "Skipped: the context has no browser, app, or device session to record. Set `autoRecord: false` to turn off automatic recording.",
        });
        expect(report.steps.map((s) => [s.stepId, s.result])).to.deep.equal([["shell", "PASS"]]);
      });
    }

    it("masks the start's description", async function () {
      registerEnvValue("DD_R2A_SECRET", "s3cr3t-value");
      const report = await runWith({ path: path.join(path.dirname(video), "s3cr3t-value", "$DD_R2A_UNSET", "c.mp4") });
      expect(report.autoRecording.resultDescription).to.include("***DD_R2A_SECRET***");
      expect(JSON.stringify(report)).to.not.include("s3cr3t-value");
    });
  });
});

describe("resolveAutoScreenshot precedence", function () {
  it("defers down the chain when levels are unset (test > spec > config)", function () {
    // Config only.
    expect(
      resolveAutoScreenshot({ config: { autoScreenshot: true }, spec: {}, test: {} })
    ).to.equal(true);
    // Unset at every level resolves to undefined; callers treat it as on.
    expect(resolveAutoScreenshot({ config: {}, spec: {}, test: {} })).to.equal(
      undefined
    );
    // Spec overrides config.
    expect(
      resolveAutoScreenshot({
        config: { autoScreenshot: false },
        spec: { autoScreenshot: true },
        test: {},
      })
    ).to.equal(true);
    expect(
      resolveAutoScreenshot({
        config: { autoScreenshot: true },
        spec: { autoScreenshot: false },
        test: {},
      })
    ).to.equal(false);
    // Test overrides spec and config.
    expect(
      resolveAutoScreenshot({
        config: { autoScreenshot: false },
        spec: { autoScreenshot: false },
        test: { autoScreenshot: true },
      })
    ).to.equal(true);
    expect(
      resolveAutoScreenshot({
        config: { autoScreenshot: true },
        spec: { autoScreenshot: true },
        test: { autoScreenshot: false },
      })
    ).to.equal(false);
  });
});

describe("resolveAutoRecord precedence", function () {
  it("defers down the chain when levels are unset (test > spec > config)", function () {
    expect(
      resolveAutoRecord({ config: { autoRecord: true }, spec: {}, test: {} })
    ).to.equal(true);
    expect(resolveAutoRecord({ config: {}, spec: {}, test: {} })).to.equal(undefined);
    // Spec overrides config.
    expect(
      resolveAutoRecord({
        config: { autoRecord: false },
        spec: { autoRecord: true },
        test: {},
      })
    ).to.equal(true);
    expect(
      resolveAutoRecord({
        config: { autoRecord: true },
        spec: { autoRecord: false },
        test: {},
      })
    ).to.equal(false);
    // Test overrides spec and config.
    expect(
      resolveAutoRecord({
        config: { autoRecord: false },
        spec: { autoRecord: false },
        test: { autoRecord: true },
      })
    ).to.equal(true);
    expect(
      resolveAutoRecord({
        config: { autoRecord: true },
        spec: { autoRecord: true },
        test: { autoRecord: false },
      })
    ).to.equal(false);
  });
});

describe("buildAutoRecordStep", function () {
  // getRunOutputDir() creates the run folder, so give it a temp output to keep
  // artifacts out of the repo CWD.
  let tempOutput;
  let config;
  const spec = { specId: "docs/guide.md" };
  const test = { testId: "docs/guide.md~abc123" };

  beforeEach(function () {
    tempOutput = fs.mkdtempSync(path.join(os.tmpdir(), "dd-auto-record-"));
    config = { logLevel: "silent", output: tempOutput };
  });

  afterEach(function () {
    fs.rmSync(tempOutput, { recursive: true, force: true });
  });

  it("builds a synthetic ffmpeg record step with a deterministic path for a driver context", function () {
    const context = {
      contextId: "windows-chrome",
      steps: [{ goTo: { url: "https://example.com" } }],
    };
    const step = buildAutoRecordStep({ config, spec, test, context });
    expect(step, "expected a synthetic step").to.not.equal(null);
    expect(step.record.engine).to.equal("ffmpeg");
    expect(step.record.overwrite).to.equal("true");
    expect(step.__autoRecord).to.equal(true);
    // Deterministic REST path ending in
    // specs/<spec>/tests/<test>/contexts/<context>/recordings/<context>.mp4.
    const normalized = step.record.path.split(path.sep).join("/");
    expect(normalized).to.match(
      /specs\/.+\/tests\/.+\/contexts\/windows-chrome\/recordings\/windows-chrome\.mp4$/
    );
  });

  it("caps an over-long id to 32 chars and stays collision-resistant", function () {
    // Two distinct specIds that share the same trailing chars must NOT collapse
    // into the same path segment, or one context could overwrite another's
    // artifacts. capPathSegment prepends a deterministic hash of the full id, so
    // the capped segments stay distinct (and stable across runs).
    const sharedTail = "x".repeat(40);
    const context = {
      contextId: "windows-chrome",
      steps: [{ goTo: { url: "https://example.com" } }],
    };
    const specSegmentOf = (specId) => {
      const step = buildAutoRecordStep({ config, spec: { specId }, test, context });
      return step.record.path
        .split(path.sep)
        .join("/")
        .split("/specs/")[1]
        .split("/tests/")[0];
    };
    const a = specSegmentOf(`alpha-prefix${sharedTail}`);
    const b = specSegmentOf(`bravo-prefix${sharedTail}`);
    // Each capped to the 32-char budget…
    expect(a).to.have.lengthOf(32);
    expect(b).to.have.lengthOf(32);
    // …yet distinct despite identical 32-char tails (no artifact collision)…
    expect(a).to.not.equal(b);
    // …and deterministic: the same id maps to the same segment every run.
    expect(specSegmentOf(`alpha-prefix${sharedTail}`)).to.equal(a);
  });

  it("returns null when the context has no driver-required steps", function () {
    const context = {
      contextId: "default",
      steps: [{ httpRequest: { url: "https://api.example.com" } }],
    };
    expect(buildAutoRecordStep({ config, spec, test, context })).to.equal(null);
  });

  it("omits the ffmpeg engine pin on mobile-platform contexts (device recording)", function () {
    // Pinning ffmpeg on an android/ios context would host-capture the
    // emulator window (or nothing, headless) — the device plan records the
    // device screen instead, and it resolves from the platform.
    for (const platform of ["android", "ios"]) {
      const context = {
        contextId: `${platform}-app`,
        platform,
        steps: [
          { startSurface: { app: "com.example.app" } },
          { find: { elementText: "Ready" } },
        ],
      };
      const step = buildAutoRecordStep({ config, spec, test, context });
      expect(step, platform).to.not.equal(null);
      expect(step.record.engine, platform).to.equal(undefined);
      expect(step.__autoRecord).to.equal(true);
    }
  });

  it("keeps the ffmpeg engine pin on desktop contexts", function () {
    const context = {
      contextId: "windows-app",
      platform: "windows",
      steps: [{ find: { elementText: "Ready" } }],
    };
    const step = buildAutoRecordStep({ config, spec, test, context });
    expect(step.record.engine).to.equal("ffmpeg");
  });

  // ADR 01177, DA2: headless Chrome records its tab with the browser engine;
  // everything else on a desktop records the screen with ffmpeg.
  describe("engine table", function () {
    const goTo = { goTo: { url: "https://example.com" } };
    const ctx = (browser, steps = [goTo]) => ({
      contextId: "c",
      platform: "windows",
      browser,
      steps,
    });

    it("records headless Chrome with the browser engine", function () {
      for (const browser of [{ name: "chrome", headless: true }, { name: "chrome" }]) {
        const step = buildAutoRecordStep({ config, spec, test, context: ctx(browser) });
        expect(step.record.engine, JSON.stringify(browser)).to.equal("browser");
      }
    });

    it("adds nothing to headless Chrome with an authored record: the author's recording wins", function () {
      const context = ctx({ name: "chrome", headless: true }, [goTo, { record: true }]);
      expect(buildAutoRecordStep({ config, spec, test, context })).to.equal(null);
    });

    // macOS gives frames to the first of two screen captures only, and the
    // automatic one starts first (ADR 01253).
    describe("beside an authored screen recording", function () {
      const firefox = { name: "firefox", headless: false };
      const chrome = { name: "chrome", headless: false };
      const on = (platform, browser, ...records) => ({ ...ctx(browser, [goTo, ...records]), platform });
      const build = (context, extra) =>
        buildAutoRecordStep({ config: { ...config, ...extra }, spec, test, context });

      it("adds nothing on macOS: the author's recording wins", function () {
        for (const extra of [{}, { autoRecord: true }]) {
          expect(build(on("mac", firefox, { record: true }), extra)).to.equal(null);
          expect(build(on("mac", chrome, { record: { engine: "ffmpeg" } }), extra)).to.equal(null);
          // The second of two overlapping browser recordings falls back to ffmpeg.
          expect(build(on("mac", chrome, { record: true }, { record: true }), extra)).to.equal(null);
        }
      });

      it("still records on macOS when the authored recording doesn't capture the screen", function () {
        expect(build(on("mac", firefox)).record.engine).to.equal("ffmpeg");
        expect(build(on("mac", firefox, { record: false })).record.engine).to.equal("ffmpeg");
        expect(build(on("mac", chrome, { record: true })).record.engine).to.equal("ffmpeg");
      });

      it("ignores the synthetic step of an earlier preparation", function () {
        const context = on("mac", firefox);
        context.steps = [build(context), ...context.steps];
        expect(build(context).record.engine).to.equal("ffmpeg");
      });

      it("records beside it on Windows and Linux", function () {
        for (const platform of ["windows", "linux"]) {
          expect(build(on(platform, firefox, { record: true })).record.engine, platform).to.equal("ffmpeg");
        }
      });
    });

    it("records headed Chrome, Firefox, and Safari with ffmpeg", function () {
      for (const browser of [
        { name: "chrome", headless: false },
        { name: "firefox", headless: false },
        { name: "firefox", headless: true },
        { name: "safari" },
      ]) {
        const step = buildAutoRecordStep({ config, spec, test, context: ctx(browser) });
        expect(step.record.engine, JSON.stringify(browser)).to.equal("ffmpeg");
      }
    });

    it("tags the step as defaulted when autoRecord is unset, and not when it's true", function () {
      const unset = buildAutoRecordStep({ config, spec, test, context: ctx({ name: "chrome" }) });
      expect(unset.__autoRecordDefaulted).to.equal(true);
      const strict = buildAutoRecordStep({
        config: { ...config, autoRecord: true },
        spec,
        test,
        context: ctx({ name: "chrome" }),
      });
      expect(strict.__autoRecordDefaulted).to.equal(undefined);
    });

    it("adds nothing when autoRecord is unset and the preflight failed for that engine", function () {
      const preflight = { ffmpeg: { ok: false, reason: "r", fix: "f" } };
      const firefox = ctx({ name: "firefox", headless: false });
      expect(
        buildAutoRecordStep({ config, spec, test, context: firefox, preflight })
      ).to.equal(null);
      // The browser engine needs only ffmpeg's transcode, checked separately.
      const chrome = ctx({ name: "chrome", headless: true });
      expect(
        buildAutoRecordStep({ config, spec, test, context: chrome, preflight }).record.engine
      ).to.equal("browser");
    });

    it("keeps Android's device recording when only the ffmpeg-based device check failed", function () {
      const preflight = { device: { ok: false, reason: "r", fix: "f" } };
      const mobile = (platform) => ({
        contextId: platform,
        platform,
        steps: [{ startSurface: { app: "com.example" } }, { find: { elementText: "Ready" } }],
      });
      expect(buildAutoRecordStep({ config, spec, test, context: mobile("android"), preflight })).to.not.equal(null);
      expect(buildAutoRecordStep({ config, spec, test, context: mobile("ios"), preflight })).to.equal(null);
    });

    it("still adds the step when autoRecord is true and the preflight failed (startRecording SKIPs it)", function () {
      const preflight = { ffmpeg: { ok: false, reason: "r", fix: "f" } };
      const step = buildAutoRecordStep({
        config: { ...config, autoRecord: true },
        spec,
        test,
        context: ctx({ name: "firefox", headless: false }),
        preflight,
      });
      expect(step.record.engine).to.equal("ffmpeg");
    });
  });
});

describe("deterministic resolved-test IDs", function () {
  const config = { logLevel: "silent" };

  function makeDetectedSpec() {
    return {
      specId: "docs/example.md",
      contentPath: "docs/example.md",
      tests: [
        {
          steps: [{ goTo: { url: "https://example.com" } }],
        },
        {
          testId: "explicit-test",
          steps: [{ runShell: { command: "echo hi" } }],
        },
      ],
    };
  }

  it("assigns content-hash testIds and stable contextIds", async function () {
    const resolved = await resolveTests({
      config,
      detectedTests: [makeDetectedSpec()],
    });
    const spec = resolved.specs[0];
    expect(spec.specId).to.equal("docs/example.md");
    expect(spec.tests[0].testId).to.match(
      /^docs\/example\.md~[0-9a-f]{8}$/
    );
    expect(spec.tests[1].testId).to.equal("explicit-test");
    expect(spec.tests[0].contexts[0].contextId).to.equal("default");
  });

  it("produces identical IDs across two resolutions of the same input", async function () {
    const first = await resolveTests({
      config,
      detectedTests: [makeDetectedSpec()],
    });
    const second = await resolveTests({
      config,
      detectedTests: [makeDetectedSpec()],
    });
    const ids = (resolved) =>
      resolved.specs.map((spec) => ({
        specId: spec.specId,
        tests: spec.tests.map((test) => ({
          testId: test.testId,
          contextIds: test.contexts.map((context) => context.contextId),
        })),
      }));
    expect(ids(first)).to.deep.equal(ids(second));
  });

  it("generateSpecId does not misclassify sibling paths sharing a cwd prefix", function () {
    // /repo vs /repo-other: a bare startsWith(cwd) check would relativize
    // the sibling into an unstable `../`-laden ID.
    const sibling = `${process.cwd()}-other${path.sep}spec.json`;
    const specId = generateSpecId(sibling);
    expect(specId).to.not.include("..");
    // Inside-cwd paths still relativize.
    expect(generateSpecId(path.join(process.cwd(), "docs", "a.md"))).to.equal(
      "docs/a.md"
    );
  });

  it("derives a specId from contentPath when none is declared", async function () {
    const spec = makeDetectedSpec();
    delete spec.specId;
    spec.contentPath = path.join(process.cwd(), "docs", "example spec.json");
    const resolved = await resolveTests({ config, detectedTests: [spec] });
    expect(resolved.specs[0].specId).to.equal("docs/example_spec.json");
  });

  it("derives contextIds from platform and browser when declared via runOn", async function () {
    const spec = makeDetectedSpec();
    spec.runOn = [{ platforms: ["windows"], browsers: ["chrome"] }];
    const resolved = await resolveTests({ config, detectedTests: [spec] });
    // First test needs a browser → platform-browser context.
    expect(resolved.specs[0].tests[0].contexts[0].contextId).to.equal(
      "windows-chrome"
    );
    // Second test is shell-only → platform-only context.
    expect(resolved.specs[0].tests[1].contexts[0].contextId).to.equal(
      "windows"
    );
  });

  it("suffixes an explicit contextId that expands across platforms/browsers", async function () {
    // One authored context with an explicit contextId + multiple browsers
    // expands into several contexts; they can't all keep the same id or
    // they'd collide in contextId-keyed structures, so 2nd+ get suffixed.
    const spec = makeDetectedSpec();
    spec.runOn = [
      {
        contextId: "my-ctx",
        platforms: ["windows"],
        browsers: ["chrome", "firefox"],
      },
    ];
    const resolved = await resolveTests({ config, detectedTests: [spec] });
    const contextIds = resolved.specs[0].tests[0].contexts.map(
      (context) => context.contextId
    );
    expect(contextIds).to.deep.equal(["my-ctx", "my-ctx-2"]);
  });

  it("suffixes derived contextIds on platform/browser collisions", async function () {
    const spec = makeDetectedSpec();
    spec.runOn = [
      {
        platforms: ["windows"],
        browsers: [
          { name: "chrome", headless: true },
          { name: "chrome", headless: false },
        ],
      },
    ];
    const resolved = await resolveTests({ config, detectedTests: [spec] });
    const contextIds = resolved.specs[0].tests[0].contexts.map(
      (context) => context.contextId
    );
    expect(contextIds).to.deep.equal(["windows-chrome", "windows-chrome-2"]);
  });
});

describe("detected spec/test IDs from files", function () {
  // detectTests compiles the full config_v3 schema on first use; the compile
  // has outgrown mocha's 2 s default as the schema grew (step surface
  // branches, app phases).
  this.timeout(10000);
  let tempDir;

  beforeEach(function () {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-detect-ids-"));
  });

  afterEach(function () {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("assigns path-derived specIds and hash testIds to JSON spec files", async function () {
    const specPath = path.join(tempDir, "sample.spec.json");
    fs.writeFileSync(
      specPath,
      JSON.stringify({
        tests: [{ steps: [{ runShell: { command: "echo hi" } }] }],
      })
    );
    const config = {
      input: [specPath],
      logLevel: "silent",
      recursive: false,
      fileTypes: [],
      relativePathBase: "file",
    };
    const detectOnce = async () => {
      const specs = await detectTests({ config: { ...config } });
      return specs[0];
    };
    const first = await detectOnce();
    const second = await detectOnce();
    expect(first.specId).to.be.a("string");
    expect(first.specId).to.not.match(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    );
    expect(first.tests[0].testId).to.match(/~[0-9a-f]{8}$/);
    expect(second.specId).to.equal(first.specId);
    expect(second.tests[0].testId).to.equal(first.tests[0].testId);
  });
});

// The worse result wins with its own description (ADR 01179).
describe("mergeAutoRecording", function () {
  it("doesn't let a worse result keep a milder result's description", function () {
    const context = { autoRecording: { result: "SKIPPED", resultDescription: "Skipped: no display." } };
    mergeAutoRecording(context, { result: "FAIL" });
    expect(context.autoRecording).to.deep.equal({ result: "FAIL", resultCode: "assertion" });
  });

  it("gives a worse result its own description", function () {
    const context = { autoRecording: { result: "SKIPPED", resultDescription: "Skipped: no display." } };
    mergeAutoRecording(context, { result: "FAIL", resultDescription: "Couldn't save the recording." });
    expect(context.autoRecording).to.deep.equal({
      result: "FAIL",
      resultDescription: "Couldn't save the recording.",
      resultCode: "assertion",
    });
  });

  it("keeps the worse result and its description when a milder one follows, and adds the fields", function () {
    const context = { autoRecording: { result: "FAIL", resultDescription: "Couldn't start the recording." } };
    mergeAutoRecording(context, { result: "PASS", resultDescription: "Stopped.", duration: 3 });
    expect(context.autoRecording).to.deep.equal({
      result: "FAIL",
      resultDescription: "Couldn't start the recording.",
      resultCode: "assertion",
      duration: 3,
    });
  });

  // ADR 01194, as ADR 01179 committed: a FAIL recording carries the step fields.
  it("classifies a FAIL recording, and drops the code when a FAIL is replaced", function () {
    const context = {};
    mergeAutoRecording(context, { result: "FAIL", resultDescription: "invalid session id" });
    expect(context.autoRecording).to.deep.equal({
      result: "FAIL",
      resultDescription: "invalid session id",
      resultCode: "environment",
    });
    const warned = { autoRecording: { result: "WARNING", resultDescription: "Short video." } };
    mergeAutoRecording(warned, { result: "PASS" });
    expect(warned.autoRecording).to.not.have.property("resultCode");
  });

  it("leaves a first PASS with no description", function () {
    const context = {};
    mergeAutoRecording(context, { result: "PASS", resultDescription: "Started.", startedAt: "2026-11-09T00:00:00.000Z" });
    expect(context.autoRecording).to.deep.equal({ result: "PASS", startedAt: "2026-11-09T00:00:00.000Z" });
  });
});

describe("contextResultSources", function () {
  for (const result of ["PASS", "SKIPPED", "FAIL", "WARNING"]) {
    it(`never hands back the report's own step list, with a ${result} recording`, function () {
      const report = { steps: [{ result: "PASS" }], autoRecording: { result } };
      contextResultSources(report).push({ result: "FAIL" });
      expect(report.steps).to.have.lengthOf(1);
    });
  }
});
