// The Node host: what the CLI and the inspector give the portable core. Its
// transport is the axios path the CLI has always used, its `env` is
// process.env, and its files are the real file system. Importing it installs it
// as the active host. It mustn't import utils.ts, which imports it.
import fs from "node:fs";
import path from "node:path";
import { diag } from "../cliOutput.js";
import { registerEnvFile } from "./masking.js";
import { setHost, type Host } from "./portable/host.js";

export { loadAxios, loadEnvs };

// axios (~70 modules with its deps) loads on first use rather than at CLI
// startup (see test/startup-modules.test.js). Cached, so hot paths pay the
// dynamic import once.
let axiosModule: Promise<typeof import("axios").default> | undefined;
function loadAxios(): Promise<typeof import("axios").default> {
  return (axiosModule ??= import("axios").then((m) => m.default));
}

/**
 * Loads environment variables from a specified .env file.
 *
 * @async
 * @param {string} envsFile - Path to the .env file.
 * @param {Object} [options]
 * @param {boolean} [options.override=true] - Replace variables already set. The
 *   `loadVariables` step does, on purpose. A config-level `loadVariables` only
 *   fills unset ones, so the shell wins (ADR 01165).
 * @returns {Promise<Object>} An object containing the operation result.
 * @returns {string} returns.status - "PASS" if environment variables were loaded successfully, "FAIL" otherwise.
 * @returns {string} returns.description - A description of the operation result.
 */
async function loadEnvs(envsFile: string, { override = true }: { override?: boolean } = {}) {
  const fileExists = fs.existsSync(envsFile);
  if (fileExists) {
    const { default: dotenv } = await import("dotenv");
    const { parsed } = dotenv.config({ path: envsFile, override, quiet: true });
    registerEnvFile(parsed);
    return { status: "PASS", description: "Envs set." };
  } else {
    return { status: "FAIL", description: "Invalid file." };
  }
}

// openapi.ts imports utils.ts, so it loads on first use.
const openApiModule = () => import("./openapi.js");
// So does semanticMatch.ts, which loads the inference library only when a step asks.
const semanticMatchModule = () => import("./semanticMatch.js");

export const nodeHost: Host = {
  name: "node",
  env: process.env,
  http: async (request) => (await loadAxios()).request(request) as any,
  log: (_level, message) => diag(message),
  files: {
    exists: (p) => fs.existsSync(p),
    read: (p) => fs.readFileSync(p, "utf8"),
    write: (p, data) => fs.promises.writeFile(p, data),
    mkdirp: (dir) => void fs.mkdirSync(dir, { recursive: true }),
    dirname: (p) => path.dirname(p),
    resolve: (...p) => path.resolve(...p),
  },
  openApi: {
    loadDescription: async (...args) => (await openApiModule()).loadDescription(...args),
    getOperation: async (...args) => (await openApiModule()).getOperation(...args),
  },
  semanticMatch: async (input) => (await semanticMatchModule()).semanticMatch(input),
  compileExpression: (names, source) => new Function(...names, `return ${source};`) as (...values: any[]) => any,
  loadEnvFile: (file) => loadEnvs(file),
};

/** What `loadSpec` loads an Arazzo document's descriptions with, for a config with this `origin` (ADR 01304). */
export const hostWithOrigin = (origin?: string) => ({
  name: nodeHost.name,
  openApi: { loadDescription: (path: string) => nodeHost.openApi!.loadDescription(path, origin) },
});

setHost(nodeHost);
