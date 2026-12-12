import { Command, Option } from "commander";
import { addGlobalOptions, cliArgv } from "../../cliOptions.js";
import { platformOption } from "../command.js";

// What an agent needs to drive `--stdio` from `--help` alone, true to session.ts and stdio.ts.
const AGENT_PROTOCOL = `
Agent protocol (--stdio):
  Send one JSON request per line on stdin. The first line out is
  {"event":"ready"}. Then each request gets one reply line, in order:
  {"id":1,"ok":true,"result":...} or {"id":1,"ok":false,"message":"..."}.
  \`id\` is optional and comes back as sent, or null. A failed request leaves
  the session open.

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
// The command's flags with the global ones written before `inspect` (`--json`, `--quiet`).
export function inspectArgv(url: string | undefined, command: Command): any {
  return { ...cliArgv(command), url };
}

// `doc-detective inspect [url]` finds elements on a page or app and builds a test from steps that pass (ADR 01271).
export function buildInspectCommand(): Command {
  return addGlobalOptions(new Command("inspect"))
    .argument("[url]", "Page to open in Chrome.")
    .description("Find elements on a web page or app, run steps on them, and save the steps that pass as a test.")
    .option("--app <app>", "App to start, as `startSurface`'s `app`: a path, AUMID, bundle ID, or package.")
    .option("--device <name>", "Android emulator to use, as `startSurface`'s `device.name`. Needs `--app`.")
    .addOption(platformOption())
    .addOption(
      new Option("-o, --output <file>", "File to save the test to. Must not exist yet.").default("inspection.spec.json")
    )
    .option(
      "--stdio",
      "Read requests on stdin and write results on stdout, one JSON object per line, with no window. Chrome runs headless.",
      false
    )
    .addHelpText("after", AGENT_PROTOCOL)
    /* c8 ignore start - thin lazy-load; runInspect is covered in test/inspect-command.test.js */
    .action(async (url: string | undefined, _options: unknown, command: Command) => {
      const { runInspect } = await import("./run.js");
      process.exitCode = await runInspect(inspectArgv(url, command));
    });
  /* c8 ignore stop */
}
