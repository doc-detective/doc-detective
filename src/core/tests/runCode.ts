import { validate } from "../../common/src/validate.js";
import { spawnCommand, log, invalidStepMessage } from "../utils.js";
import { runShell, TIMED_OUT } from "./runShell.js";
import { buildConditionContext, evaluateImplicitAssertions } from "../routing.js";
import {
  BUILT_IN_LANGUAGES,
  TOOL_NAMES,
  PROBE_ARGS,
  resolveLanguage,
  expandCommand,
  prepareSource,
  majorVersion,
} from "./runCodeLanguages.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export { runCode, pathNodeIsCurrentNode };

// Whether the `node` that `spawnCommand("node", ...)` would run (via cmd.exe
// or /bin/sh, with this process's env) is the Node running Doc Detective. If
// so, its `--version` probe can only succeed, so runCode skips that spawn.
// Mirrors the shells' lookup: cmd.exe tries the current directory first, then
// each PATH entry (quotes stripped) with each PATHEXT extension; sh tries each
// PATH entry, an empty one meaning the current directory, and needs the
// execute bit. Anything else, or any error, answers false: probe as before.
function pathNodeIsCurrentNode(
  deps: {
    env?: Record<string, string | undefined>;
    platform?: string;
    cwd?: string;
    execPath?: string;
    isFile?: (p: string) => boolean;
    realpath?: (p: string) => string;
  } = {}
): boolean {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  const cwd = deps.cwd ?? process.cwd();
  const win = platform === "win32";
  const p = win ? path.win32 : path.posix;
  const isFile =
    deps.isFile ??
    ((f: string) => {
      try {
        if (!fs.statSync(f).isFile()) return false;
        if (!win) fs.accessSync(f, fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
  const realpath = deps.realpath ?? ((f: string) => fs.realpathSync.native(f));
  const entries = (env.PATH ?? env.Path ?? "").split(p.delimiter);
  // Relative entries resolve against the current directory, as in the shell.
  const dirs = win
    ? [cwd, ...entries.map((d) => d.replace(/"/g, "")).filter(Boolean)].map((d) => p.resolve(cwd, d))
    : entries.map((d) => p.resolve(cwd, d || "."));
  const exts = win
    ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
    : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = p.join(dir, `node${ext}`);
      if (!isFile(candidate)) continue;
      try {
        const found = realpath(candidate);
        const current = realpath(deps.execPath ?? process.execPath);
        return win ? found.toLowerCase() === current.toLowerCase() : found === current;
      } catch {
        return false;
      }
    }
  }
  return false;
}

// The first of a tool's commands that runs, or undefined. A `node` that is
// the running Node needs no probe.
async function findTool(alternatives: string[]): Promise<string | undefined> {
  for (const command of alternatives) {
    if (command === "node" && pathNodeIsCurrentNode()) return command;
    const probe = await spawnCommand(command, PROBE_ARGS[command] ?? ["--version"]);
    if (probe.exitCode === 0) return command;
  }
  return undefined;
}

function orList(items: string[]): string {
  const quoted = items.map((item) => `\`${item}\``);
  if (quoted.length < 3) return quoted.join(" or ");
  return `${quoted.slice(0, -1).join(", ")}, or ${quoted.at(-1)}`;
}

// Write the step's code to its own temp folder, compile it if the language
// compiles, then run it through runShell (ADR 01259). When
// `step.runCode.background` is set, the program starts as a background process
// and its folder is kept until teardown (closeSurface or the run-end sweep).
async function runCode({
  config,
  step,
  driver,
  processRegistry,
}: {
  config: any;
  step: any;
  driver?: any;
  processRegistry?: Map<string, any>;
}) {
  const result: any = {
    status: "PASS",
    description: "Executed code.",
    outputs: {},
  };

  // Validate step object
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  // The effective step: defaults filled (ADR 01167).
  step = isValidStep.object;
  const code = step.runCode;
  const platform = os.platform();

  const language = resolveLanguage(code.language, config?.codeLanguages, platform);
  if (!language) {
    result.status = "FAIL";
    result.description = `Couldn't run \`${code.language}\` code. Use a built-in language (${BUILT_IN_LANGUAGES.map((name) => `\`${name}\``).join(", ")}) or define \`${code.language}\` in \`codeLanguages\`.`;
    return result;
  }

  // Find each tool the language needs. TypeScript runs on this Node.
  const tools: Record<string, string> = { node: process.execPath };
  for (const [key, alternatives] of Object.entries(language.tools)) {
    const found = await findTool(alternatives);
    if (!found) {
      result.status = "FAIL";
      result.description = `Couldn't find ${orList(alternatives)}, which \`${language.name}\` code needs. Install ${TOOL_NAMES[key] ?? key} and add it to your PATH.`;
      return result;
    }
    tools[key] = found;
  }
  for (const [key, min] of Object.entries(language.minVersion ?? {})) {
    const probe = await spawnCommand(tools[key], ["--version"]);
    const version = probe.exitCode === 0 ? probe.stdout.trim().split("\n")[0].trim() : "";
    if (!(majorVersion(version) >= min)) {
      result.status = "FAIL";
      result.description = `Couldn't run \`${language.name}\` code. It needs ${TOOL_NAMES[key] ?? key} ${min} or later, and \`${tools[key]}\` is ${version || "an unknown version"}. Update it.`;
      return result;
    }
  }

  const shell = language.shell === "bash" || platform !== "win32" ? "bash" : "cmd";
  let dir: string | undefined;
  // A background program still runs after this returns, so teardown removes
  // its folder instead.
  let deferTempCleanup = false;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "doc-detective-"));
    const source = prepareSource(language, code.code);
    const values: Record<string, string> = {
      ...tools,
      file: path.join(dir, source.file),
      dir,
      output: path.join(dir, platform === "win32" ? "main.exe" : "main"),
      // Internal to the built-in Kotlin and Java commands; not documented placeholders.
      jar: path.join(dir, "main.jar"),
      ...(source.main ? { main: source.main } : {}),
    };
    fs.writeFileSync(values.file, source.code);
    log(config, "debug", `Wrote the ${language.name} code to ${values.file}`);

    const shellOptions = {
      shell,
      timeout: code.timeout,
      workingDirectory: code.workingDirectory,
    };

    let compiled: any;
    if (language.compile) {
      const compileResult = await runShell({
        config,
        step: {
          runShell: {
            ...shellOptions,
            command: expandCommand(language.compile, values, platform),
            exitCodes: [0],
          },
        },
      });
      if (compileResult.status !== "PASS") {
        // Only the tools are filled in: `{file}` and `{output}` stay as
        // placeholders, so the message doesn't carry long temp paths.
        const shown = expandCommand(language.compile, tools, platform);
        result.status = "FAIL";
        result.outputs = { compiled: false, exitCode: compileResult.outputs.exitCode, stdio: compileResult.outputs.stdio };
        result.description = String(compileResult.description).startsWith(TIMED_OUT)
          ? `Couldn't compile the \`${language.name}\` code within ${code.timeout} ms. To allow more time, raise \`timeout\`.`
          : typeof compileResult.outputs.exitCode === "number"
          ? `Couldn't compile the \`${language.name}\` code. \`${shown}\` returned exit code ${compileResult.outputs.exitCode}. Its output is in \`outputs.stdio\`.`
          : compileResult.description;
        const specs: any[] = [
          { statement: "$$outputs.compiled == true", severity: "fail" },
          { statement: `$$outputs.exitCode oneOf ${JSON.stringify(code.exitCodes)}`, severity: "fail" },
        ];
        if (code.stdio) specs.push({ statement: "$$outputs.stdioMatches == true", severity: "fail" });
        const evaluated = await evaluateImplicitAssertions(specs, buildConditionContext({ outputs: result.outputs }));
        result.assertions = evaluated.assertions;
        return result;
      }
      compiled = await evaluateImplicitAssertions(
        [{ statement: "$$outputs.compiled == true", severity: "fail" }],
        buildConditionContext({ outputs: { compiled: true } })
      );
    }

    // Forward every option runShell honors. Spec path resolution already made
    // `path` absolute; a relative one (programmatic runStep) joins `directory`.
    const runShellOptions: any = {
      ...shellOptions,
      command: expandCommand(language.run, values, platform),
      args: code.args,
      exitCodes: code.exitCodes,
      maxVariation: code.maxVariation,
      overwrite: code.overwrite,
    };
    if (typeof code.stdio !== "undefined") runShellOptions.stdio = code.stdio;
    if (typeof code.path !== "undefined")
      runShellOptions.path =
        code.directory && !path.isAbsolute(code.path)
          ? path.join(code.directory, code.path)
          : code.path;
    if (code.background) runShellOptions.background = code.background;

    const shellResult = await runShell({
      config,
      step: { runShell: runShellOptions },
      driver,
      processRegistry,
    });

    result.status = shellResult.status;
    result.description = shellResult.description;
    // `compiled` holds the compile assertions, set only when there was a compile step.
    result.outputs = { ...(compiled ? { compiled: true } : {}), ...shellResult.outputs };
    if (compiled || typeof shellResult.assertions !== "undefined")
      result.assertions = [...(compiled?.assertions ?? []), ...(shellResult.assertions ?? [])];

    if (code.background && shellResult.status === "PASS") {
      deferTempCleanup = true;
      const entry = processRegistry?.get(code.background.name);
      if (entry) entry.tempPath = dir;
    }
    // runShell reports its own failures as a FAIL result, so this guards only
    // against an unexpected throw, such as a temp folder that can't be written.
  } catch (error: any) {
    result.status = "FAIL";
    result.description = `Couldn't run the \`${language.name}\` code: ${error.message}`;
  } finally {
    if (dir && !deferTempCleanup) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        log(config, "warning", `Couldn't remove the temporary folder ${dir}.`);
      }
    }
  }

  return result;
}
