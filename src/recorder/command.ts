import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv } from "../cliOptions.js";
import type { RecordArgv } from "./record.js";

// What an agent needs to drive `--stdio` from `--help` alone, true to inspect/session.ts and inspect/stdio.ts.
const AGENT_PROTOCOL = `
Agent protocol (--stdio):
  Build a test step by step, or open one with --input and run, step through,
  and extend it. Send one JSON request per line on stdin. The first line out
  lists the tests and the chosen one, by \`testId\` or "Test N":
  {"event":"ready","tests":[{"testId":"cart","steps":5}],"test":"cart"}.
  \`test\` is null when the spec has several and --test wasn't given. Nothing
  runs until you ask. With --app, the test's own leading \`startSurface\` for
  that app counts as run, and \`ready\` says so: "next":1,"results":{"0":"pass"}.
  Then each request gets one reply line, in order:
  {"id":1,"ok":true,"result":...} or {"id":1,"ok":false,"message":"..."}.
  \`id\` is optional and comes back as sent, or null. A failed request leaves
  the session open.

  {"op":"tree","depth":3}           Elements on screen, nested, each with a
                                    \`ref\` such as \`e12\`. On a page, iframes
                                    hold their own elements, which carry the
                                    \`frame\` a step needs to reach them.
  {"op":"query","elementText":"Go"} Elements the runner's \`find\` matches, as
                                    \`ref\`, \`matches\`, and \`element\`. Also
                                    takes elementAria, elementId,
                                    elementTestId, elementClass, or selector.
                                    Text in /slashes/ is a regular expression.
                                    Add "frame":"#checkout", or a list for
                                    nested iframes, to search inside one.
  {"op":"suggest","ref":"e12"}      Locators for an element, rated best first,
                                    each with its match count, and the steps
                                    you can run on it: \`locator\`, \`locators\`,
                                    and \`groups\`. They carry the element's
                                    \`frame\`, and past the first tab, the
                                    tab's \`surface\`.
  {"op":"do","step":{...},"at":3}   Run a step, and keep it if it passes, at
                                    index \`at\`, or else before the next step
                                    during a run, or at the end. Returns
                                    \`status\`, \`index\`, and on a page \`url\`
                                    and \`title\`. Add "add":false to try a
                                    step without keeping it. A step whose
                                    \`surface\` picks a tab moves reads there,
                                    and also returns \`tab\`.
  {"op":"tabs"}                     The browser's tabs, in the order they
                                    opened: each one's \`tab\` index, \`title\`,
                                    \`url\`, and \`active\`, the tab reads use.
  {"op":"tab","tab":1}              Read this tab from now on. Takes what a
                                    step's \`surface.tab\` takes: an index, -1
                                    for the newest, a name, {"url":...}, or
                                    {"title":...}. Runs and keeps no step.
                                    Returns its \`tab\`, \`title\`, and \`url\`.
  {"op":"screenshot"}               Save a PNG and return its \`path\`. \`close\`
                                    deletes it.
  {"op":"start","surface":{...}}    Start an app or browser, as a
                                    \`startSurface\` step does, and keep the
                                    step. Returns \`name\`. Add "add":false to
                                    start it without keeping the step.
  {"op":"use","test":"cart"}        Choose the test to run and add steps to,
                                    by \`testId\` or "Test N". Runs nothing.
                                    Returns its \`steps\`.
  {"op":"run"}                      Run from the next step until a
                                    breakpoint, a failure, or the end.
                                    Returns \`status\` ("paused", "failed", or
                                    "done"), \`next\`, and \`ran\`: each step's
                                    \`index\`, \`status\`, and on failure
                                    \`message\`. On a page, also \`url\` and
                                    \`title\`.
  {"op":"run","to":5}               Run up to step 5, and pause before it.
  {"op":"step"}                     Run the next step only.
  {"op":"seek","index":0}           Make step 0 the next step, running
                                    nothing. "index":null ends the run.
                                    Returns \`next\`.
  {"op":"breakpoints","set":[2,5]}  Pause before these steps. Returns
                                    \`breakpoints\`.
  {"op":"edit","index":2,"step":{...}}
                                    Replace step 2.
  {"op":"remove","index":2}         Delete step 2. Returns \`steps\`, the count.
  {"op":"steps"}                    The spec, with the test's steps so far,
                                    plus \`test\`, \`next\`, \`breakpoints\`, and
                                    \`results\` (each run step's "pass" or
                                    "fail").
  {"op":"save"}                     Write the whole spec, or the "spec" you
                                    send, to --output, as JSON or YAML by its
                                    extension. Returns \`output\`, \`steps\`,
                                    \`added\` (the steps added this session),
                                    and \`variables\`.
  {"op":"close"}                    End the session. Closing stdin does too.

  Step indexes start at 0. \`run\`, \`step\`, \`seek\`, \`breakpoints\`, \`edit\`,
  \`remove\`, and a kept \`do\` or \`start\` need a test: with several, send
  \`use\` first. Steps that run aren't kept again. \`tree\`, \`query\`,
  \`screenshot\`, \`tabs\`, and \`tab\` take "surface", a surface's name, and
  default to the surface the last step used. A \`ref\` lasts until the next
  \`tree\` or \`query\`, on any surface, or until a step runs, a surface
  starts, or \`tab\` changes tabs: use refs from your
  latest \`tree\` or \`query\`. Typing into a password field keeps a variable
  such as \`$PASSWORD\`, not the value. \`do\` and \`save\` list it in
  \`variables\`. With no URL or --app, open a surface with \`start\` or a step.
  With --input, a URL or --app opens without adding a step: the test has its
  own.

Examples (lines starting with < are requests):
  doc-detective inspect https://example.com --stdio -o example.spec.json
  < {"id":1,"op":"query","elementText":"/Learn/"}
  < {"id":2,"op":"suggest","ref":"e7"}
  < {"id":3,"op":"do","step":{"find":"Learn more"}}
  < {"id":4,"op":"save"}
  < {"id":5,"op":"close"}

  doc-detective inspect --stdio
  < {"id":1,"op":"start","surface":{"browser":"chrome"}}
  < {"id":2,"op":"do","step":{"goTo":"https://example.com"}}

  doc-detective inspect --input checkout.spec.json --stdio
  < {"id":1,"op":"run","to":3}
  < {"id":2,"op":"do","step":{"find":"Order summary"}}
  < {"id":3,"op":"run"}
  < {"id":4,"op":"save"}`;

// The command's options, with global flags written before `inspect` too.
// With `--input` and no `--output`, `output` is undefined: the opened file decides it (ADRs 01284, 01298).
export const DEFAULT_OUTPUT = "recording.spec.json";
export function recordArgv(url: string | undefined, command: Command): RecordArgv {
  const argv = { ...(cliArgv(command) as any), url };
  if (argv.input && command.getOptionValueSource("output") === "default") delete argv.output;
  return argv;
}

// `--platform` on `inspect` (ADR 01272): `startSurface`'s `device.platform`.
export const platformOption = () =>
  new Option("--platform <platform>", "Mobile platform for `--app`, as `startSurface`'s `device.platform`.").choices([
    "android",
    "ios",
  ]);

// `doc-detective inspect [url]` (ADR 01284, formerly `record`) records browser interactions into a spec (ADR
// 01288), or an app's with `--app`: Windows and Android emulators (ADR 01272),
// macOS and iOS simulators (ADR 01282).
// With `--stdio`, an agent builds the test over JSON lines (ADR 01271, 01281).
export function buildInspectCommand(): Command {
  return addGlobalOptions(new Command("inspect"))
    .argument("[url]", "Page to start recording on: an http(s) or file:// URL.")
    .description(
      // In preview (ADR 01302): a breaking change here is a `feat:`, not a major release.
      "(Preview) Open a test or build one, run it or step through it, and record new steps from clicks and typing on a web page or in an app. Its flags, output, and `--stdio` protocol can change in any minor release."
    )
    .option(
      "--app <app>",
      "App to start and record, as `startSurface`'s `app`: a Windows path or AUMID, a macOS bundle id or `.app` path, or an Android package or iOS bundle id with `--platform`. With `--stdio`, any app `startSurface` starts."
    )
    .option("--device <name>", "Android emulator or iOS simulator to use, as `startSurface`'s `device.name`. Needs `--app`.")
    .addOption(platformOption())
    .option("-i, --input <file>", "Spec file or Arazzo document to open (.json, .yaml, or .yml). With `--no-editor` or `--yes`, the opened test runs to its end before recording starts.")
    .option("-t, --test <testId>", "Test in the `--input` spec to open, by `testId`, or by `workflowId` in an Arazzo document. Needs `--input`.")
    .addOption(
      new Option(
        "-o, --output <file>",
        "File to save the spec to. With `--input`, defaults to the `--input` file, unless that's an Arazzo document. Any other file must not exist yet."
      ).default(DEFAULT_OUTPUT)
    )
    .option("-y, --yes", "Save every recorded step without the review checklist.", false)
    .option("--replay", "Run the saved spec right after recording.", false)
    .option("--no-editor", "Review the steps in the terminal checklist instead of the Recorder window.")
    .option(
      "--stdio",
      "Read JSON requests on stdin and write replies on stdout, one per line, with no window. Chrome runs headless.",
      false
    )
    .option("--no-env-file", "Don't load .env from the current directory")
    .addHelpText("after", AGENT_PROTOCOL)
    /* c8 ignore start - thin lazy-load; runRecording is covered in test/recorder-command.test.js */
    .action(async (url: string | undefined, _options, command: Command) => {
      const [{ runRecording }, { loadProjectEnv }] = await Promise.all([import("./record.js"), import("../utils.js")]);
      const argv = recordArgv(url, command);
      await loadProjectEnv(argv);
      process.exitCode = await runRecording(argv);
    });
  /* c8 ignore stop */
}
