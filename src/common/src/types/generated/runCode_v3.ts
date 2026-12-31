/* eslint-disable */
/**
 * Auto-generated from runCode_v3.schema.json
 * Do not edit manually
 */

/**
 * Assemble and run code.
 */
export type RunCode = RunCodeDetailed;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName = string;

export interface RunCodeDetailed {
  /**
   * Language of the code to run: a built-in language or a key in the config's `codeLanguages`. `py`, `js`, `ts`, `cs`, `rb`, `rs`, `pwsh`, `kt`, and `c++` are short names.
   */
  language: (
    | (
        | "bash"
        | "c"
        | "c++"
        | "cpp"
        | "cs"
        | "csharp"
        | "go"
        | "java"
        | "javascript"
        | "js"
        | "kotlin"
        | "kt"
        | "php"
        | "powershell"
        | "pwsh"
        | "py"
        | "python"
        | "rb"
        | "rs"
        | "ruby"
        | "rust"
        | "ts"
        | "typescript"
      )
    | string
  ) &
    string;
  /**
   * Code to run.
   */
  code: string;
  /**
   * Arguments for the command.
   */
  args?: string[];
  /**
   * Folder to run the code in. Omit to run in the folder you ran Doc Detective from. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead.
   */
  workingDirectory?: string;
  /**
   * Expected exit codes of the command. If the command's actual exit code isn't in this list, the step fails.
   */
  exitCodes?: number[];
  /**
   * Content expected in the command's output. If the expected content can't be found in the command's output (either stdout or stderr), the step fails. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/^hello-world.* /`.
   */
  stdio?: string;
  /**
   * File path to save the command's output, relative to `directory`.
   */
  path?: string;
  /**
   * Folder that `path` is relative to. Doc Detective creates it if it doesn't exist. Omit to resolve `path` against the spec file, or against the current directory when `relativePathBase` is `cwd`.
   */
  directory?: string;
  /**
   * Allowed variation as a fraction (0 to 1) of text different between the current output and previously saved output. For example, 0.1 means 10%. If the difference between the current output and the previous output is greater than `maxVariation`, the step returns a warning. If output doesn't exist at `path`, this value is ignored.
   */
  maxVariation?: number;
  /**
   * If `true`, overwrites the existing output at `path` if it exists.
   * If `aboveVariation`, overwrites the existing output at `path` if the difference between the new output and the existing output is greater than `maxVariation`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  /**
   * Max time in milliseconds the command is allowed to run. If the command runs longer than this, Doc Detective stops it and the step fails. On Windows, a process that outlives the command's shell, such as one started with `&`, keeps running. When the language has a compile step, compiling and running each get this long. When `background` is set, this is instead the max time to wait for `background.waitUntil` to be satisfied before the step fails.
   */
  timeout?: number;
  /**
   * Start the code as a long-running background process and return as soon as it is ready, instead of waiting for it to exit. When set, `exitCodes`, `stdio`, and output saving (`path`, `directory`, `maxVariation`, `overwrite`) are ignored, and `timeout` is the max time to wait for `waitUntil`. The process is owned by the run and is stopped by a `closeSurface` step or automatically when the run finishes.
   */
  background?: {
    /**
     * Unique identifier for this background process within the run. Reference it from a `closeSurface` step to stop it.
     */
    name: string;
    /**
     * Conditions that must all be met before the process is considered ready and the step proceeds. Omit to consider the process ready as soon as it is spawned. Specify any combination; every condition given must pass before `timeout` elapses. Note: a process that forks a daemon and then exits (common for some Docker images and databases) is treated as having exited before becoming ready and the step fails — use `port`, `httpGet`, or `delayMs` for those rather than a condition that depends on the foreground process staying alive.
     */
    waitUntil?: {
      /**
       * Wait until this TCP port accepts connections on localhost.
       */
      port?: number;
      /**
       * Wait until the process's output contains this content. Searches both stdout and stderr. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/ready on \d+/`.
       */
      stdio?: string;
      /**
       * Wait until an HTTP GET request to this URL returns a 2xx status.
       */
      httpGet?: string;
      /**
       * Wait at least this many milliseconds.
       */
      delayMs?: number;
    };
    /**
     * Run the process in a pseudo-terminal (PTY) instead of a pipe, so full-screen/interactive TUIs (those that check `isTTY`) render and accept keystrokes. `true` or `{}` uses a terminal 120 columns wide by 30 rows tall. An object with `cols` and `rows` sets the size, for TUIs whose layout depends on the width. Requires the PTY backend `@homebridge/node-pty-prebuilt-multiarch` to be installed (`npm install @homebridge/node-pty-prebuilt-multiarch`); it is not bundled, and if it is unavailable the step is skipped. `stdout` and `stderr` are merged into one stream in PTY mode. PTY output includes raw ANSI escape sequences (colors, cursor movement); `waitUntil.stdio` patterns should target text that renders without interleaved control codes, or use a regex that tolerates them.
     */
    tty?:
      | boolean
      | {
          /**
           * Terminal width in columns (what the process reads as `process.stdout.columns`).
           */
          cols?: number;
          /**
           * Terminal height in rows (what the process reads as `process.stdout.rows`).
           */
          rows?: number;
        };
  };
  /**
   * Run the code in a live shell: a process surface started without `tty` by `startSurface` or a `background` step, whose command is `bash`, `sh`, `zsh`, `dash`, `ksh`, `powershell`, `pwsh`, `cmd`, `ipython` (or `python -m IPython`), or an interactive `python -i`. `bash` code in an sh-family shell, `powershell` code in a PowerShell shell, and `python` code in IPython or `python -i` run inside the shell itself, so their folder, variables, and functions stay for later steps. Python code in IPython or `python -i` runs as a notebook cell: a last expression's value prints, and a cell that raises exits with code 1. `python -i` can't run IPython's `%` magics or `!` commands. Other languages run as a program the shell starts, in its folder and with its variables, except in IPython and `python -i`, which run only `python` code. Each run still gets its own exit code, stdout, and stderr. With `surface`, Doc Detective doesn't replace `$NAME` in `code` or `args`. In `cmd`, the compile and run commands run as a batch file. Can't be combined with `background`.
   */
  surface?: SurfaceByName | ProcessSurface;
}
export interface ProcessSurface {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
