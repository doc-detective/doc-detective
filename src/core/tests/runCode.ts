import { validate } from "../../common/src/validate.js";
import { spawnCommand, log, invalidStepMessage } from "../utils.js";
import { runShell, TIMED_OUT } from "./runShell.js";
import { shellKind, surfaceName } from "./liveShell.js";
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
import {
  MISE_FALLBACKS,
  PLACEHOLDER_TOOLCHAINS,
  resolveToolchain as defaultResolveToolchain,
  ToolchainError,
} from "../../runtime/toolchains.js";
import { miseEnv as defaultMiseEnv } from "../../runtime/mise.js";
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
async function findTool(alternatives: string[], env?: Record<string, string>): Promise<string | undefined> {
  for (const command of alternatives) {
    if (command === "node" && !env && pathNodeIsCurrentNode()) return command;
    const probe = await spawnCommand(command, PROBE_ARGS[command] ?? ["--version"], { env });
    if (probe.exitCode === 0) return command;
  }
  return undefined;
}

// What `<tool> --version` prints, or "" when it doesn't run.
async function toolVersion(command: string, env?: Record<string, string>): Promise<string> {
  const probe = await spawnCommand(command, ["--version"], { env });
  return probe.exitCode === 0 ? probe.stdout.trim().split("\n")[0].trim() : "";
}

type RunCodeDeps = {
  findTool: typeof findTool;
  toolVersion: typeof toolVersion;
  resolveToolchain: typeof defaultResolveToolchain;
  miseEnv: typeof defaultMiseEnv;
};

// Toolchain folders and variables gathered for one step. PATH entries are
// kept apart, so each new one can go first.
class StepEnv {
  binDirs: string[] = [];
  vars: Record<string, string> = {};
  add(binDirs: string[], vars: Record<string, string>) {
    this.binDirs.unshift(...binDirs);
    Object.assign(this.vars, vars);
  }
  // The env for runShell: the step's toolchains, then the test's (`requires`).
  merged(outer?: Record<string, string>): Record<string, string> | undefined {
    if (!this.binDirs.length && !Object.keys(this.vars).length) return outer;
    const env: Record<string, string> = { ...outer, ...this.vars };
    const pathKey = Object.keys(outer ?? {}).find((k) => k.toUpperCase() === "PATH");
    const outerPath = pathKey ? outer![pathKey] : undefined;
    if (pathKey) delete env[pathKey];
    const entries = [...this.binDirs, ...(outerPath ? [outerPath] : [])];
    if (entries.length) env.PATH = entries.join(path.delimiter);
    return env;
  }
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
  env,
  deps = {},
}: {
  config: any;
  step: any;
  driver?: any;
  processRegistry?: Map<string, any>;
  // Internal: the test's toolchain env, from `requires` (ADR 01260).
  env?: Record<string, string>;
  deps?: Partial<RunCodeDeps>;
}) {
  const d: RunCodeDeps = {
    findTool,
    toolVersion,
    resolveToolchain: defaultResolveToolchain,
    miseEnv: defaultMiseEnv,
    ...deps,
  };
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

  // A live shell surface (ADR 01265). Bash code in an sh shell, or PowerShell
  // code in a PowerShell shell, runs inside that shell, so what it changes
  // stays. Other languages run their commands in the shell below.
  const liveKind =
    code.surface === undefined
      ? null
      : shellKind(
          processRegistry?.get(surfaceName(code.surface))
            ?.command ?? ""
        );
  // A built-in language a config overrides runs through its own commands.
  const override = config?.codeLanguages?.[language.name];
  const overridden = override?.run !== undefined || override?.compile !== undefined;
  if (
    !overridden &&
    ((language.name === "bash" && liveKind === "sh") ||
      (language.name === "powershell" && liveKind === "powershell") ||
      (language.name === "python" && (liveKind === "ipython" || liveKind === "python")))
  ) {
    // Plain Python can't parse IPython's `%` magics or `!` commands (ADR 01313).
    // ponytail: a line inside a multi-line string that starts with `%` or `!` counts too.
    const ipythonLine = liveKind === "python" ? code.code.split(/\r?\n/).findIndex((line: string) => /^\s*[%!]/.test(line)) : -1;
    if (ipythonLine >= 0) {
      const name = surfaceName(code.surface);
      result.status = "FAIL";
      result.description = `Couldn't run the code in \`${name}\`, because line ${ipythonLine + 1} uses IPython syntax (a \`%\` magic or a \`!\` command), and \`${name}\` runs plain Python. Install IPython (\`pip install ipython\`) to run it.`;
      return result;
    }
    const liveStep: any = {
      command: language.name,
      surface: code.surface,
      exitCodes: code.exitCodes,
      timeout: code.timeout,
      maxVariation: code.maxVariation,
      overwrite: code.overwrite,
    };
    if (code.workingDirectory !== undefined) liveStep.workingDirectory = code.workingDirectory;
    if (code.stdio !== undefined) liveStep.stdio = code.stdio;
    if (code.path !== undefined)
      liveStep.path = code.directory && !path.isAbsolute(code.path) ? path.join(code.directory, code.path) : code.path;
    const live = await runShell({
      config,
      step: { runShell: liveStep },
      driver,
      processRegistry,
      env,
      liveScript: { script: code.code, args: code.args, extension: liveKind === "sh" ? ".sh" : liveKind === "powershell" ? ".ps1" : ".py" },
    });
    result.status = live.status;
    result.description = live.description;
    result.outputs = { ...live.outputs };
    if (live.assertions !== undefined) result.assertions = live.assertions;
    return result;
  }

  // Find each tool the language needs (ADR 01260). Downloads happen here,
  // before runShell, so they don't count toward the step's `timeout`.
  // TypeScript runs on this Node.
  const mode = config?.codeToolchains ?? "auto";
  const stepEnv = new StepEnv();
  const toolchainOptions = {
    cacheDir: config?.cacheDir,
    deps: { logger: (message: string, level?: any) => log(config, level ?? "info", message) },
  };
  const tools: Record<string, string> = { node: process.execPath };
  try {
    // codeLanguages `tools` lead PATH. The language's own tools then come from
    // PATH, where mise's copies are now first.
    const pathOnly = mode === "installed" || Boolean(language.miseTools);
    if (mode !== "installed" && language.miseTools) {
      const mise = await d.miseEnv(language.miseTools, toolchainOptions);
      stepEnv.add(mise.binDirs, mise.env);
    }
    for (const [key, alternatives] of Object.entries(language.tools)) {
      const probeEnv = () => stepEnv.merged(env);
      let found = mode === "managed" && !pathOnly ? undefined : await d.findTool(alternatives, probeEnv());
      let tooOld = "";
      const min = language.minVersion?.[key];
      if (found && min !== undefined) {
        const version = await d.toolVersion(found, probeEnv());
        if (!(majorVersion(version) >= min)) {
          tooOld = version || "an unknown version";
          if (pathOnly) {
            result.status = "FAIL";
            result.description = `Couldn't run \`${language.name}\` code. It needs ${TOOL_NAMES[key] ?? key} ${min} or later, and \`${found}\` is ${tooOld}. Update it${mode === "installed" ? ", or set \`codeToolchains\` to \`auto\`" : ""}.`;
            return result;
          }
          found = undefined;
        }
      }
      if (!found && key === "node" && mode === "managed") found = process.execPath;
      if (!found && !pathOnly && PLACEHOLDER_TOOLCHAINS[key]) {
        const tool = PLACEHOLDER_TOOLCHAINS[key];
        try {
          const toolchain = await d.resolveToolchain(tool, { ...toolchainOptions, command: alternatives[0] });
          stepEnv.add(toolchain.binDirs, toolchain.env);
          found = toolchain.commands[key];
        } catch (error: any) {
          // No pin for this platform: mise at a version we set, else PATH,
          // which `managed` rules out unless the OS ships the tool, as
          // Windows ships PowerShell.
          const fallback = MISE_FALLBACKS[tool];
          const osShips = tool === "powershell" && platform === "win32";
          if (error?.code !== "NO_PIN" || (!fallback && mode === "managed" && !osShips)) throw error;
          if (fallback) {
            const mise = await d.miseEnv([fallback], toolchainOptions);
            stepEnv.add(mise.binDirs, mise.env);
          }
          // `managed` takes the OS's own copy by its path, never one from PATH.
          found = osShips && mode === "managed"
            ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
            : await d.findTool(alternatives, probeEnv());
        }
      }
      if (!found) {
        result.status = "FAIL";
        result.description = `Couldn't find ${orList(alternatives)}, which \`${language.name}\` code needs. Install ${TOOL_NAMES[key] ?? key} and add it to your PATH${mode === "installed" ? ", or set \`codeToolchains\` to \`auto\` to let Doc Detective download it" : ""}.`;
        return result;
      }
      tools[key] = found;
    }
  } catch (error: any) {
    // A ToolchainError's message already says what failed and what to do.
    result.status = "FAIL";
    result.description = error instanceof ToolchainError ? error.message : `Couldn't get a toolchain for \`${language.name}\` code: ${error?.message}`;
    return result;
  }
  const shellEnv = stepEnv.merged(env);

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

    // With `surface`, the commands run in that live shell, where PowerShell
    // needs `&` before a quoted program path.
    const shellOptions: any =
      code.surface === undefined
        ? { shell, timeout: code.timeout, workingDirectory: code.workingDirectory }
        : { surface: code.surface, timeout: code.timeout, workingDirectory: code.workingDirectory };
    // Only a template that starts with a program path (a placeholder or a
    // quoted path) gets it,
    // so a custom one that calls a cmdlet still parses.
    const call = (template: string) => (liveKind === "powershell" && /^["'{]/.test(template) ? "& " : "");

    let compiled: any;
    if (language.compile) {
      const compileResult = await runShell({
        config,
        step: {
          runShell: {
            ...shellOptions,
            command: call(language.compile) + expandCommand(language.compile, values, platform),
            exitCodes: [0],
          },
        },
        driver,
        processRegistry,
        env: shellEnv,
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
      command: call(language.run) + expandCommand(language.run, values, platform),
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
      env: shellEnv,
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
