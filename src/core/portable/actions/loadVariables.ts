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
    result.description = `Skipped: loadVariables isn't available in the ${host.name} host: it has no file system.`;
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

// dotenv's line grammar (dotenv/lib/main.js `parse`, BSD-2-Clause): `KEY=value`
// or `export KEY=value`, optionally quoted, `#` comments, and `\n` expanded in
// double quotes.
const LINE =
  /(?:^|^)\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?(?:$|$)/gm;
function parseDotenv(src: string): Record<string, string> {
  const obj: Record<string, string> = {};
  const lines = src.replace(/\r\n?/gm, "\n");
  let match;
  while ((match = LINE.exec(lines)) != null) {
    const key = match[1];
    let value = (match[2] || "").trim();
    const maybeQuote = value[0];
    value = value.replace(/^(['"`])([\s\S]*)\1$/gm, "$2");
    if (maybeQuote === '"') {
      value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    }
    obj[key] = value;
  }
  return obj;
}
