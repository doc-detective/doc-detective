import { validate } from "../../../common/src/validate.js";
import { invalidStepMessage } from "../helpers.js";
import { getHost, type Host } from "../host.js";
import { registerEnvFile } from "../../masking.js";

export { loadVariables, parseDotenv };

/**
 * Loads variables defined in a step object into the environment.
 * @async
 * @param {Object} step - The step object containing variable definitions.
 * @param {Object} step.loadVariables - The variables to be loaded.
 * @returns {Promise<Object>} A result object indicating success or failure.
 * @returns {string} result.status - "PASS" if successful, "FAIL" otherwise.
 * @returns {string} result.description - Description of the result or error message.
 */
async function loadVariables({ step, host = getHost() }: { step: any; host?: Host }) {
  let result = { status: "PASS", description: "Set variables." };

  // Validate step payload
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }

  if (!host.loadEnvFile && !host.files) {
    result.status = "SKIPPED";
    result.description = `Skipped: \`loadVariables\` needs a file system, and the ${host.name} host has none.`;
    return result;
  }

  // Run action
  const setResult = host.loadEnvFile
    ? await host.loadEnvFile(step.loadVariables)
    : loadFromFiles(host, step.loadVariables);
  if (setResult.status === "FAIL") {
    // FAIL: Error setting variables
    result.status = "FAIL";
    result.description = `Couldn't set variables. ${setResult.description}`;
    return result;
  }

  // PASS
  return result;
}

// A host with files but no dotenv: read and parse the file here, overriding
// what's set, as the step does on Node.
function loadFromFiles(host: Host, file: string) {
  if (!host.files!.exists(file)) return { status: "FAIL", description: "Invalid file." };
  const parsed = parseDotenv(host.files!.read(file));
  registerEnvFile(parsed, host.env);
  Object.assign(host.env, parsed);
  return { status: "PASS", description: "Envs set." };
}

// A dotenv file, line by line: `KEY=value`, `export KEY=value`, or
// `KEY: value`. A value can be quoted in ', ", or `, and a double-quoted one
// expands `\n` and `\r`. An unquoted value ends at `#`. ponytail: one line per
// value; a quoted value that spans lines needs the host's own `loadEnvFile`.
function parseDotenv(src: string): Record<string, string> {
  const obj: Record<string, string> = {};
  for (const line of src.split(/\r\n?|\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*(?:=|:\s)\s*(.*)$/);
    if (!m) continue;
    let value = m[2]!.trim();
    // A backslash-escaped quote doesn't close the value, and stays in it, unless
    // no other quote does (`"C:\Temp\"`), as in dotenv.
    const quoted = value.match(/^(["'`])((?:\\\1|(?!\1).)*)\1/);
    if (quoted) {
      value = quoted[2]!;
      if (quoted[1] === '"') value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    } else {
      value = value.split("#")[0]!.trim();
    }
    obj[m[1]!] = value;
  }
  return obj;
}
