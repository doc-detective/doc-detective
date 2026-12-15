import { styleText } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { isSecretValue } from "./debug/redact.js";
import { envFlag } from "./envFlag.js";
import { maskString } from "./core/masking.js";
import type { EventEmitter } from "node:events";

const CODES = {
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  italic: "\x1b[3m",
  dim: "\x1b[2m",
};

// Node decides this: piping, NO_COLOR, FORCE_COLOR, and TERM=dumb all count.
export function colorEnabled(stream: NodeJS.WriteStream): boolean {
  return styleText("red", "x", { stream }) !== "x";
}

// Escape codes for a stream, or empty strings where color is off.
export function palette(stream: NodeJS.WriteStream): typeof CODES {
  if (colorEnabled(stream)) return CODES;
  return Object.fromEntries(Object.keys(CODES).map((key) => [key, ""])) as typeof CODES;
}

// Apply --no-color and --color before anything prints. Both work through the
// environment, which styleText reads on each call. NO_COLOR alone loses to
// FORCE_COLOR, so turning color off clears it.
export function applyColorFlags(argv: string[], env: NodeJS.ProcessEnv = process.env) {
  if (argv.includes("--no-color") || envFlag("DOC_DETECTIVE_NO_COLOR", env)) {
    env.NO_COLOR = "1";
    delete env.FORCE_COLOR;
  } else if (argv.includes("--color")) {
    env.FORCE_COLOR = "1";
  }
}

// Commander would read --no-input as negating --input, so it's taken out of argv
// before parsing and kept in the environment, where child processes see it too.
// `lsp` and `runner` take no global flags, so it stays for commander to reject
// there (ADR 01193).
export function applyInputFlag(argv: string[], env: NodeJS.ProcessEnv = process.env): string[] {
  // argv[2] is the subcommand only when no global flag precedes it.
  if (!argv.includes("--no-input") || ["lsp", "runner"].includes(argv[2])) return argv;
  env.DOC_DETECTIVE_NO_INPUT = "1";
  return argv.filter((arg) => arg !== "--no-input");
}

// Whether it's OK to prompt.
export function isInteractive(
  stdin: { isTTY?: boolean } = process.stdin,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return Boolean(stdin.isTTY) && !envFlag("DOC_DETECTIVE_NO_INPUT", env);
}

// A path as a person wants to read it: relative to where they ran the command.
export function displayPath(file: string): string {
  return path.relative(process.cwd(), file) || ".";
}

// The spinner currently on screen, if any, so log lines can print above it.
let activeSpinner: { clear: () => unknown; stop: () => unknown } | null = null;

export function clearSpinner() {
  activeSpinner?.clear();
}

// Take the spinner off the screen for good, such as when a run is interrupted.
export function stopSpinner() {
  (activeSpinner as { stop?: () => unknown } | null)?.stop?.();
  activeSpinner = null;
}

// Write one diagnostic line to stderr. stdout is reserved for results.
// Environment variable values are masked (ADR 01178).
export function diag(line: string) {
  clearSpinner();
  console.error(maskString(line));
}

// A spinner on stderr for an interactive shell. Returns a stop function. Loaded
// here rather than at startup, since most runs aren't on a TTY.
export async function startSpinner(text: string, stream: NodeJS.WriteStream = process.stderr) {
  if (!stream.isTTY || process.env.TERM === "dumb") return { stop: () => {}, update: () => {} };
  const { default: ora } = await import("ora");
  // ora's color support doesn't follow NO_COLOR, so decide for it.
  const spinner = ora({
    text,
    stream,
    discardStdin: false,
    color: colorEnabled(stream) ? "cyan" : false,
  }).start();
  activeSpinner = spinner;
  return {
    update: (next: string) => {
      spinner.text = next;
    },
    stop: () => {
      spinner.stop();
      activeSpinner = null;
    },
  };
}

interface ContextDone {
  specId?: string;
  testId?: string;
  result?: string;
  platform?: string;
  browser?: string;
}

const HEARTBEAT_MS = 10_000;

// Show a run's progress on stderr: a spinner in an interactive shell, and plain
// lines elsewhere, so CI logs stay readable and concurrent runners can't
// interleave. Returns a stop function.
export async function showRunProgress(
  events: EventEmitter,
  { stream = process.stderr, heartbeatMs = HEARTBEAT_MS }: { stream?: NodeJS.WriteStream; heartbeatMs?: number } = {}
) {
  const started = Date.now();
  const elapsed = () => `${Math.round((Date.now() - started) / 1000)}s`;
  let done = 0;
  const spinner = await startSpinner("Running tests", stream);
  const onContext = ({ specId, testId, result, platform, browser }: ContextDone) => {
    done += 1;
    const where = [platform, browser].filter(Boolean).join("/");
    diag(`${result ?? "DONE"} ${specId}/${testId}${where ? ` (${where})` : ""}`);
    spinner.update(`Running tests: ${done} finished (${elapsed()})`);
  };
  events.on("context", onContext);
  const heartbeat = stream.isTTY
    ? null
    : setInterval(() => diag(`Still running (${elapsed()}, ${done} finished)`), heartbeatMs);
  heartbeat?.unref();
  return () => {
    events.off("context", onContext);
    if (heartbeat) clearInterval(heartbeat);
    spinner.stop();
  };
}

// Mask credentials in text bound for a file someone might attach to an issue.
function scrubSecrets(text: string): string {
  return text
    .replace(/:\/\/[^/\s:@]+:[^@\s]+@/g, "://***:***@")
    .replace(/\S+/g, (word) => (isSecretValue(word) ? "***redacted***" : word));
}

// For a bug, not a mistake in a command: write the details somewhere they can be
// attached, and make reporting it easy.
export function reportCrash(
  error: any,
  {
    dir = process.cwd(),
    print = (line: string) => console.error(line),
    version = "unknown",
  }: { dir?: string; print?: (line: string) => void; version?: string } = {}
) {
  const message = maskString(error?.message ?? String(error));
  print(`Unexpected error: ${message}`);
  try {
    const file = path.join(dir, ".doc-detective", `crash-${Date.now()}.log`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      scrubSecrets(
        maskString(`doc-detective ${version}\nnode ${process.version} on ${process.platform}\n\n${error?.stack ?? message}\n`)
      )
    );
    print(`Details: ${displayPath(file)}`);
  } catch {
    // The report below matters more than the log file.
  }
  const body = `Version: ${version}\nNode: ${process.version}\nPlatform: ${process.platform}\n\nPaste the crash log and the output of \`doc-detective debug\` here.`;
  const issue = `https://github.com/doc-detective/doc-detective/issues/new?title=${encodeURIComponent(
    `Crash: ${scrubSecrets(message).slice(0, 80)}`
  )}&body=${encodeURIComponent(body)}`;
  print(`This is a bug in Doc Detective. Report it: ${issue}`);
}

// One verdict for every reporter, counted at the test level (ADR 01180).
export function verdict(summary: any): { status: string; label: string; text: string } {
  const counts = summary?.tests ?? {};
  const [pass, fail, warning, skipped] = [counts.pass || 0, counts.fail || 0, counts.warning || 0, counts.skipped || 0];
  const total = pass + fail + warning + skipped;
  const noun = total === 1 ? "test" : "tests";
  const extras = [warning > 0 && `${warning} with warnings`, skipped > 0 && `${skipped} skipped`].filter(Boolean);
  const suffix = extras.length > 0 ? ` (${extras.join(", ")})` : "";
  if (total === 0) return { status: "none", label: "No tests ran", text: "No tests ran." };
  if (fail > 0) return { status: "fail", label: "Failed", text: `${fail} of ${total} ${noun} failed${suffix}.` };
  if (pass === 0 && warning === 0) return { status: "skipped", label: "Skipped", text: `All ${total} ${noun} skipped.` };
  const text = `${pass + warning} of ${total} ${noun} passed${suffix}.`;
  return warning > 0 ? { status: "warning", label: "Passed with warnings", text } : { status: "pass", label: "Passed", text };
}

// The last line of a run: what happened, in one line.
export function verdictLine(results: any, stream: NodeJS.WriteStream = process.stdout): string {
  const colors = palette(stream);
  const { status, text } = verdict(results?.summary);
  const color = status === "fail" ? colors.red : status === "pass" || status === "warning" ? colors.green : colors.yellow;
  // A shard's verdict covers only its slice (ADR 01275).
  const shard = results?.shard ? `Shard ${results.shard.index}/${results.shard.total}: ` : "";
  return `${color}${shard}${text}${colors.reset}`;
}
