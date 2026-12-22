// Stands in for DITA-OT's `dita` command, which CI doesn't install. `dita` and
// `dita.bat` beside this file start it, as DITA-OT's own launchers would.
// It writes one topic for the map that `-i` names, and fails when that file is
// missing or empty, so a mangled path can't pass.
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
if (process.env.FAKE_DITA_LOG) fs.appendFileSync(process.env.FAKE_DITA_LOG, `${JSON.stringify(args)}\n`);
if (args[0] === "--version") {
  console.log("DITA-OT version 0.0.0");
  process.exit(0);
}
const [i, map, f, format, o, outputDir, ...rest] = args;
if (i !== "-i" || f !== "-f" || format !== "dita" || o !== "-o" || rest.length) {
  console.error(`Unexpected arguments: ${JSON.stringify(args)}`);
  process.exit(1);
}
if (!fs.existsSync(map) || !fs.readFileSync(map, "utf8")) {
  console.error(`No map at ${map}`);
  process.exit(1);
}
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(
  path.join(outputDir, "topic.dita"),
  `<?xml version="1.0" encoding="UTF-8"?>
<topic id="topic"><title>Topic</title><body>
<data name="doc-detective" value='step {"runShell": "echo from-map"}'/>
</body></topic>
`
);
