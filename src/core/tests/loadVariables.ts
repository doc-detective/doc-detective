// The Node entry for the portable loadVariables action. utils.ts installs the Node
// host (axios, process.env, the file system) and the schema-aware
// invalid-step message, so the CLI runs the same code as every other host.
import "../utils.js";
export { loadVariables } from "../portable/actions/loadVariables.js";
