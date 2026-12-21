// The Node entry for the portable checkLink action. utils.ts installs the Node
// host (axios, process.env, the file system) and the schema-aware
// invalid-step message, so the CLI runs the same code as every other host.
import "../utils.js";
export { checkLink, _setBaseBackoffMsForTests } from "../portable/actions/checkLink.js";
