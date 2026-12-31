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
    result.description = `Couldn't set variables from \`${step.loadVariables}\`. ${setResult.description}`;
    return result;
  }

  // PASS
  return result;
}

// A host with files but no dotenv: read and parse the file here, overriding
// what's set, as the step does on Node.
function loadFromFiles(host: Host, file: string) {
  if (!host.files!.exists(file)) return { status: "FAIL", description: "The file doesn't exist." };
  let parsed: Record<string, string>;
  try {
    parsed = parseDotenv(host.files!.read(file));
  } catch (error: any) {
    return { status: "FAIL", description: `Couldn't read the file: ${String(error?.message ?? error).replace(/\.?$/, ".")}` };
  }
  registerEnvFile(parsed, host.env);
  Object.assign(host.env, parsed);
  return { status: "PASS", description: "Envs set." };
}

// A dotenv file, line by line: `KEY=value`, `export KEY=value`, or
// `KEY: value`. A value can be quoted in ', ", or `, and a double-quoted one
// expands `\n` and `\r`. A quoted value can span lines. An unquoted value ends at `#`.
function parseDotenv(src: string): Record<string, string> {
  const obj: Record<string, string> = {};
  const text = src.replace(/\r\n?/g, "\n");
  for (let at = 0; at < text.length; ) {
    const newline = text.indexOf("\n", at);
    const end = newline < 0 ? text.length : newline;
    const m = text.slice(at, end).match(/^\s*(?:export\s+)?([\w.-]+)\s*(?:=|:\s)\s*(.*)$/);
    const start = end - (m?.[2]!.length ?? 0);
    at = end + 1;
    if (!m) continue;
    const quote = text[start];
    const close = /["'`]/.test(quote ?? "") && start < end ? closingQuote(text, start) : -1;
    let value: string;
    if (close > 0) {
      value = text.slice(start + 1, close);
      if (close > end) at = text.indexOf("\n", close) < 0 ? text.length : text.indexOf("\n", close) + 1;
    } else {
      // No quotes, or text after the closing one: it's unquoted.
      value = m[2]!.split("#")[0]!.trim();
      if (value.length > 1 && /["'`]/.test(value[0]!) && value.endsWith(value[0]!)) value = value.slice(1, -1);
    }
    if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    obj[m[1]!] = value;
  }
  return obj;
}

// Where the quote at `start` closes, or -1. A backslash-escaped quote doesn't
// close the value, and stays in it, unless no other quote does (`"C:\Temp\"`).
// Only a comment can follow the closing quote on its line. As in dotenv.
function closingQuote(text: string, start: number): number {
  const quote = text[start];
  const endsLine = (after: number) => /^[^\S\n]*(?:#|\n|$)/.test(text.slice(after, text.indexOf("\n", after) < 0 ? undefined : text.indexOf("\n", after)));
  let escaped = -1;
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\\" && text[i + 1] === quote) {
      i++;
      if (endsLine(i + 1)) escaped = i;
    } else if (text[i] === quote) return endsLine(i + 1) ? i : escaped;
  }
  return escaped;
}
