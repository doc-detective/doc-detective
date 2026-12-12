import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv } from "../cliOptions.js";
import type { RecordArgv } from "./record.js";

// What an agent needs to drive `--stdio` from `--help` alone, true to inspect/session.ts and inspect/stdio.ts.
const AGENT_PROTOCOL = `
Agent protocol (--stdio):
  Build the test step by step. Send one JSON request per line on stdin. The
  first line out is {"event":"ready"}. Then each request gets one reply line,
  in order: {"id":1,"ok":true,"result":...} or
  {"id":1,"ok":false,"message":"..."}. \`id\` is optional and comes back as
  sent, or null. A failed request leaves the session open.

  {"op":"tree","depth":3}           Elements on screen, nested, each with a
                                    \`ref\` such as \`e12\`.
  {"op":"query","elementText":"Go"} Elements the runner's \`find\` matches, as
                                    \`ref\`, \`matches\`, and \`element\`. Also
                                    takes elementAria, elementId,
                                    elementTestId, elementClass, or selector.
                                    Text in /slashes/ is a regular expression.
  {"op":"suggest","ref":"e12"}      Locators for an element, rated best first,
                                    each with its match count, and the steps
                                    you can run on it: \`locator\`, \`locators\`,
                                    and \`groups\`.
  {"op":"do","step":{...}}          Run a step, and keep it if it passes.
                                    Returns \`status\`, \`index\`, and on a page
                                    \`url\` and \`title\`. Add "add":false to try
                                    a step without keeping it.
  {"op":"screenshot"}               Save a PNG and return its \`path\`. \`close\`
                                    deletes it.
  {"op":"start","surface":{...}}    Start an app or browser, as a
                                    \`startSurface\` step does, and keep the
                                    step. Returns \`name\`.
  {"op":"steps"}                    The test built so far, as a spec.
  {"op":"save"}                     Write the test, or the "spec" you send, to
                                    --output. Returns \`output\`, \`steps\`, and
                                    \`variables\`.
  {"op":"close"}                    End the session. Closing stdin does too.

  \`tree\`, \`query\`, and \`screenshot\` take "surface", a surface's name, and
  default to the surface the last step used. A \`ref\` lasts until the next
  \`do\` or \`start\`. Typing into a password field keeps a variable such as
  \`$PASSWORD\`, not the value. \`do\` and \`save\` list it in \`variables\`.
  With no URL or --app, open a surface with \`start\`.

Examples (lines starting with < are requests):
  doc-detective inspect https://example.com --stdio -o example.spec.json
  < {"id":1,"op":"query","elementText":"/Learn/"}
  < {"id":2,"op":"suggest","ref":"e7"}
  < {"id":3,"op":"do","step":{"find":"Learn more"}}
  < {"id":4,"op":"save"}
  < {"id":5,"op":"close"}

  doc-detective inspect --stdio
  < {"id":1,"op":"start","surface":{"browser":"chrome"}}
  < {"id":2,"op":"do","step":{"goTo":"https://example.com"}}`;

// The command's options, with global flags written before `inspect` too.
// With `--input` and no `--output`, saving overwrites the opened file (ADR 01284).
export function recordArgv(url: string | undefined, command: Command): RecordArgv {
  const argv = { ...(cliArgv(command) as any), url };
  if (argv.input && command.getOptionValueSource("output") === "default") argv.output = argv.input;
  return argv;
}

// `--platform` on `inspect` (ADR 01272): `startSurface`'s `device.platform`.
export const platformOption = () =>
  new Option("--platform <platform>", "Mobile platform for `--app`, as `startSurface`'s `device.platform`.").choices([
    "android",
    "ios",
  ]);

// `doc-detective inspect [url]` (ADR 01284, formerly `record`) records browser interactions into a spec (ADR
// 01278), or an app's with `--app`: Windows and Android emulators (ADR 01272),
// macOS and iOS simulators (ADR 01282).
// With `--stdio`, an agent builds the test over JSON lines (ADR 01271, 01281).
export function buildInspectCommand(): Command {
  return addGlobalOptions(new Command("inspect"))
    .argument("[url]", "Page to start recording on.")
    .description("Record clicks and typing on a web page or in an app, and save them as a test.")
    .option(
      "--app <app>",
      "App to start and record, as `startSurface`'s `app`: a Windows path or AUMID, a macOS bundle id or `.app` path, or an Android package or iOS bundle id with `--platform`. With `--stdio`, any app `startSurface` starts."
    )
    .option("--device <name>", "Android emulator or iOS simulator to use, as `startSurface`'s `device.name`. Needs `--app`.")
    .addOption(platformOption())
    .option("-i, --input <file>", "Spec file to open (.json, .yaml, or .yml). Nothing runs until asked.")
    .option("-t, --test <testId>", "Test in the `--input` spec to open. Needs `--input`.")
    .addOption(
      new Option(
        "-o, --output <file>",
        "File to save the spec to. With `--input`, defaults to the `--input` file. Any other file must not exist yet."
      ).default("recording.spec.json")
    )
    .option("-y, --yes", "Save every recorded step without the review checklist.", false)
    .option("--replay", "Run the saved spec right after recording.", false)
    .option("--no-editor", "Review the steps in the terminal checklist instead of the Recorder window.")
    .option(
      "--stdio",
      "Read JSON requests on stdin and write replies on stdout, one per line, with no window. Chrome runs headless.",
      false
    )
    .addHelpText("after", AGENT_PROTOCOL)
    /* c8 ignore start - thin lazy-load; runRecording is covered in test/recorder-command.test.js */
    .action(async (url: string | undefined, _options, command: Command) => {
      const { runRecording } = await import("./record.js");
      process.exitCode = await runRecording(recordArgv(url, command));
    });
  /* c8 ignore stop */
}
