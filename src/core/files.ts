import fs from "node:fs";
import path from "node:path";
import { validate } from "../common/src/validate.js";
import { requireYaml } from "./lazyYaml.js";
import { log, redactUrlForOutput } from "./utils.js";

// An error's message as the reason that ends a sentence: ": <text>." keeping
// its own final `.`, `!` or `?`. Just "." for an empty or blank message.
const reason = (text?: string) => {
  const trimmed = text?.trim();
  return !trimmed ? "." : `: ${/[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`}`;
};

/**
 * Reads and parses content from a remote URL or local file path, supporting JSON and YAML formats.
 *
 * @param {Object} options - Options object
 * @param {string} options.fileURLOrPath - The URL or local file path to read.
 * @param {boolean} [options.throwOnError=false] - Throw the read failure's message instead of warning and returning null.
 * @returns {Promise<Object|string|null>} Parsed object for JSON or YAML files, raw string for other formats, or null if reading fails.
 * @throws {Error} If fileURLOrPath is missing, not a string, or is an empty string, or, with throwOnError, if reading fails.
 */
async function readFile({
  fileURLOrPath,
  throwOnError = false,
  onUrl,
}: {
  fileURLOrPath: string;
  throwOnError?: boolean;
  /** Gets the URL a remote read ended at, after any redirect. */
  onUrl?: (url: string) => void;
}) {
  if (!fileURLOrPath) {
    throw new Error("Couldn't read the file: `fileURLOrPath` is required.");
  }
  if (typeof fileURLOrPath !== "string") {
    throw new Error("Couldn't read the file: `fileURLOrPath` must be a string.");
  }
  if (fileURLOrPath.trim() === "") {
    throw new Error("Couldn't read the file: `fileURLOrPath` is empty.");
  }

  let content: any;
  let isRemote = false;

  try {
    const parsedURL = new URL(fileURLOrPath);
    isRemote =
      parsedURL.protocol === "http:" || parsedURL.protocol === "https:";
  } catch (error) {
    // Not a valid URL, assume local file path
  }

  // A read failure: a warning and null, or with throwOnError, an Error.
  const fail = (message: string) => {
    if (throwOnError) throw new Error(message);
    log({}, "warning", message);
    return null;
  };

  if (isRemote) {
    try {
      const response = await (await import("axios")).default.get(fileURLOrPath);
      content = response.data;
      if (response.request?.res?.responseUrl) onUrl?.(response.request.res.responseUrl);
    } catch (error: any) {
      return fail(`Couldn't read ${redactUrlForOutput(fileURLOrPath)}${reason(error.message)}`);
    }
  } else {
    try {
      content = await fs.promises.readFile(fileURLOrPath, "utf8");
    } catch (error: any) {
      return fail(
        `Couldn't read ${path.resolve(fileURLOrPath)}${
          error.code === "ENOENT" ? ": the file doesn't exist." : reason(error.message)
        }`
      );
    }
  }

  return parseFileContent(content, fileURLOrPath, { throwOnError });
}

// Where a file is, for messages: its redacted URL, or its absolute path.
function locationOf(fileURLOrPath: string): string {
  return /^https?:\/\//i.test(fileURLOrPath)
    ? redactUrlForOutput(fileURLOrPath)
    : path.resolve(fileURLOrPath);
}

/**
 * Parses file content by the extension of its URL or path: JSON, YAML, or as is.
 *
 * @param {any} content - The raw content, or a remote JSON body axios already parsed.
 * @param {string} fileURLOrPath - The URL or path the content came from.
 * @param {Object} [options] - Options object
 * @param {boolean} [options.throwOnError=false] - Throw a parse failure, naming its cause, instead of warning and returning the content.
 * @returns {Object|string} Parsed object for JSON or YAML files, the content otherwise.
 */
function parseFileContent(
  content: any,
  fileURLOrPath: string,
  { throwOnError = false }: { throwOnError?: boolean } = {}
) {
  // Already parsed, as axios does for a JSON response.
  if (typeof content !== "string") return content;
  // A URL's extension comes from its path, so a query string can't hide it.
  const name = /^https?:\/\//i.test(fileURLOrPath)
    ? new URL(fileURLOrPath).pathname
    : fileURLOrPath;
  const ext = name.split(".").pop()?.toLowerCase();
  // A parse failure: a warning and the content, or with throwOnError, an
  // Error. A YAML error's first line is its cause; a code frame follows.
  const failed = (format: string, error: any) => {
    if (throwOnError) {
      const cause = String(error.message).split("\n")[0].replace(/:$/, "");
      throw new Error(
        `Couldn't read ${locationOf(fileURLOrPath)}: it isn't valid ${format} (${cause}).`
      );
    }
    log({}, "warning", `Couldn't parse ${locationOf(fileURLOrPath)} as ${format}, so Doc Detective reads it as plain text: ${error.message}`);
    return content;
  };

  if (ext === "json") {
    try {
      return JSON.parse(content);
    } catch (error: any) {
      return failed("JSON", error);
    }
  } else if (ext === "yaml" || ext === "yml") {
    try {
      return requireYaml().parse(content);
    } catch (error: any) {
      return failed("YAML", error);
    }
  } else {
    return content;
  }
}

// Actions whose file `path` joins `outputDir` when it has no `directory`.
const STATE_FILE_ACTIONS = new Set(["saveCookie", "loadCookie", "saveState", "loadState"]);

/**
 * Convert recognized relative path properties in a config or spec object to absolute paths.
 *
 * @param {Object} options - Options for path resolution.
 * @param {Object} options.config - Configuration containing settings such as relativePathBase.
 * @param {Object} options.object - The config or spec object whose path properties will be resolved.
 * @param {string} options.filePath - Reference file or directory used to resolve relative paths.
 * @param {boolean} [options.nested=false] - True when invoked recursively for nested objects.
 * @param {string} [options.objectType] - 'config' or 'spec'; required for nested invocations.
 * @returns {Promise<Object>} The same object with applicable path properties converted to absolute paths.
 * @throws {Error} If the top-level object matches neither config nor spec schema, or if objectType is missing for nested calls.
 */
async function resolvePaths({
  config,
  object,
  filePath,
  nested = false,
  objectType,
  isStep = false,
  isTest = false,
}: {
  config: any;
  object: any;
  filePath: string;
  nested?: boolean;
  objectType?: string;
  isStep?: boolean;
  isTest?: boolean;
}) {
  // Config properties that contain paths. Not `output` or `cacheDir`: the
  // CLI anchors those itself, keeping `-` and a trailing separator (ADR 01192).
  const configPaths = [
    "input",
    "ignore",
    "outputDir",
    "loadVariables",
    "setup",
    "cleanup",
    "configPath",
    "beforeAll",
    "beforeAny",
    "afterAll",
    "apiKeyFile",
    "apiTokenFile",
    "mediaDirectory",
    "descriptionPath",
    "path",
  ];
  // Spec properties that contain paths
  const specPaths = [
    "file",
    "path",
    "directory",
    "before",
    "after",
    "loadVariables",
    "setup",
    "cleanup",
    "savePath",
    "saveDirectory",
    "specPath",
    "descriptionPath",
    "workingDirectory",
    "elementImage",
  ];
  // Spec objects that are configurable by the user and shouldn't be resolved:
  // httpRequest's `request` and `response`, and their v2 names.
  const specNoResolve = [
    "request",
    "response",
    "responses",
    "requestData",
    "responseData",
    "requestHeaders",
    "responseHeaders",
    "requestParams",
    "responseParams",
  ];
  // Step actions whose STRING (not object) shorthand value IS a path itself
  // (e.g. `"screenshot": "shot.png"`), rather than a wrapper containing a
  // `path`/`directory` key. The object form already resolves via the generic
  // `path`/`directory` handling above; only the bare-string form needs this
  // separate list. Scoped to `isStep` so a coincidentally-named field nested
  // inside request/response data (not a step) is never mistaken for one.
  const stepShorthandPathProperties = ["screenshot", "record", "checkFile", "includeSteps"];

  function resolve(baseType: string, relativePath: string, filePath: string) {
    // If the path is an http:// or https:// URL, or a heretto: URI, return it
    if (
      relativePath.startsWith("https://") ||
      relativePath.startsWith("http://") ||
      relativePath.startsWith("heretto:")
    ) {
      return relativePath;
    }

    // If path is already absolute, return it
    if (path.isAbsolute(relativePath)) {
      return relativePath;
    }

    // Check if filePath exists and is a file. A trailing separator marks a
    // folder that may not exist yet, even one with a dot in its name.
    const fileExists = fs.existsSync(filePath);
    const isFile = /[\\/]$/.test(filePath)
      ? false
      : fileExists
        ? fs.lstatSync(filePath).isFile()
        : path.parse(filePath).ext !== "";

    // Use directory of filePath if it's a file (or looks like one)
    const basePath = isFile ? path.dirname(filePath) : filePath;

    // Resolve the path based on the base type
    return baseType === "file"
      ? path.resolve(basePath, relativePath)
      : path.resolve(relativePath);
  }

  const relativePathBase = config.relativePathBase;

  let pathProperties: string[];
  if (!nested && !objectType) {
    // Check if object matches the config schema
    const validation = validate({
      schemaKey: "config_v3",
      object: { ...object },
    });
    if (validation.valid) {
      pathProperties = configPaths;
      objectType = "config";
    } else {
      // Check if object matches the spec schema
      const validation = validate({
        schemaKey: "spec_v3",
        object: { ...object },
      });
      if (validation.valid) {
        pathProperties = specPaths;
        objectType = "spec";
      } else {
        throw new Error("Couldn't resolve paths: the object isn't a valid config or spec.");
      }
    }
  } else if (nested && !objectType) {
    throw new Error("Couldn't resolve paths: `objectType` is required for nested objects.");
  } else if (objectType === "config") {
    pathProperties = configPaths;
  } else if (objectType === "spec") {
    pathProperties = specPaths;
  } else {
    throw new Error("Couldn't resolve paths: `objectType` must be `config` or `spec`.");
  }

  // If the object is null or empty, return it as is
  if (object === null || Object.keys(object).length === 0) {
    return object;
  }

  for (const property of Object.keys(object)) {
    // A `matrix` key can be named like a path key, such as `path`, but its
    // values are data, not paths (ADR 01240). Only a `{ file }` source is a
    // path, resolved against the file that declares it (ADR 01241).
    // `includeSteps` `with` values are data too (ADR 01267).
    if (property === "with") continue;
    if (property === "matrix") {
      for (const source of Object.values(object.matrix ?? {}) as any[]) {
        if (typeof source?.file === "string") source.file = resolve(relativePathBase, source.file, filePath);
      }
      continue;
    }
    if (Array.isArray(object[property])) {
      // A mock's `responses` hold user payloads; their `bodyPath` resolves below.
      if (objectType === "spec" && specNoResolve.includes(property)) continue;
      for (let i = 0; i < object[property].length; i++) {
        const item = object[property][i];

        if (typeof item === "object") {
          await resolvePaths({
            config: config,
            object: item,
            filePath: filePath,
            nested: true,
            objectType: objectType,
            // A test's inline `before`/`after` steps are steps too (ADR 01261),
            // but not an `after` key nested in arbitrary data like script args.
            isStep: property === "steps" || (isTest && (property === "before" || property === "after")),
            // Only the spec's own `tests`, not a `tests` key nested in data.
            isTest: objectType === "spec" && !nested && property === "tests",
          });
        } else if (
          typeof item === "string" &&
          pathProperties!.includes(property)
        ) {
          const resolved =
            property === "path" &&
            object.directory &&
            path.isAbsolute(object.directory)
              ? // Append sep so resolve() treats it as a folder even if it doesn't
                // exist yet or has a dot in its name (ADR 01173).
                resolve(relativePathBase, item, object.directory + path.sep)
              : resolve(relativePathBase, item, filePath);
          object[property][i] = resolved;
        }
      }
    } else if (
      typeof object[property] === "object" &&
      ((objectType === "spec" && !specNoResolve.includes(property)) ||
        objectType === "config")
    ) {
      // A cookie or state file `path` without `directory` belongs under
      // outputDir, which the handlers join at run time (ADR 01174). The
      // recursive call below resolves every `path` against the spec, so save
      // this one first and put it back afterward, undoing that resolution.
      const cookie = object[property];
      const cookiePath =
        isStep && STATE_FILE_ACTIONS.has(property) && cookie?.path && !cookie.directory
          ? cookie.path
          : undefined;
      object[property] = await resolvePaths({
        config: config,
        object: object[property],
        filePath: filePath,
        nested: true,
        objectType: objectType,
      });
      if (cookiePath !== undefined) object[property].path = cookiePath;
      // A mock's file paths aren't path properties, so resolve them here,
      // against the spec (ADR 01225, ADR 01242).
      const mock = isStep && property === "mockRequest" ? object[property] : undefined;
      for (const mockResponse of [mock?.response, ...(Array.isArray(mock?.responses) ? mock.responses : [])]) {
        if (typeof mockResponse?.bodyPath === "string") {
          mockResponse.bodyPath = resolve(relativePathBase, mockResponse.bodyPath, filePath);
        }
      }
      if (typeof mock?.harPath === "string") {
        mock.harPath = resolve(relativePathBase, mock.harPath, filePath);
      }
    } else if (typeof object[property] === "string") {
      if (
        object[property].startsWith("https://") ||
        object[property].startsWith("http://") ||
        object[property].startsWith("heretto:")
      ) {
        continue;
      }
      // A shorthand that starts with an environment variable or an expression
      // resolves after substitution, at run time; joining `$VAR` into a spec path first would
      // break an absolute value.
      const shorthand = isStep && stepShorthandPathProperties.includes(property);
      if (shorthand && /^(?:\$|\{\{[^{}]*\$)/.test(object[property])) continue;
      if (pathProperties!.includes(property) || shorthand) {
        if (property === "path" && object.directory) {
          const directory = path.isAbsolute(object.directory)
            ? object.directory
            : resolve(relativePathBase, object.directory, filePath);
          // `directory` is a folder, even before it exists.
          object[property] = resolve(
            relativePathBase,
            object[property],
            directory + path.sep
          );
        } else {
          object[property] = resolve(
            relativePathBase,
            object[property],
            filePath
          );
        }
      }
    }
  }
  return object;
}

export { readFile, parseFileContent, locationOf, resolvePaths, reason };
