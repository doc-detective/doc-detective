// OpenAPI code every host shares (ADR 01301): operation lookup, request and
// response examples, and schemas, plus a loader for descriptions read over a
// URL. Node's file and guarded-fetch loading stays in src/core/openapi.ts.
import { replaceEnvs, fillEmptyVariables, redactUrlForOutput } from "./helpers.js";
import { getHost } from "./host.js";

export { getOperation, findResponse, loadDescriptionFromUrl };

// `json-schema-faker` and `@apidevtools/json-schema-ref-parser` are heavy and
// were previously imported at module load — and `createGenerator` even ran at
// load — so every run paid for them via the config.ts -> openapi.ts static
// import chain, whether or not it used an OpenAPI integration. They are now
// dynamically imported inside the only functions that need them (getExample /
// loadDescription), so only OpenAPI-using runs pay the cost. Keep the generator
// as a lazily-created singleton so a run that hits getExample many times still
// builds it once.
// Cache the in-flight Promise (not just the resolved value) so two concurrent
// first callers share one import + one createGenerator, rather than both racing
// past a `!jsf` check and building the generator twice.
let jsfPromise: Promise<any> | undefined;
function getGenerator() {
  if (!jsfPromise) {
    jsfPromise = import("json-schema-faker").then(({ createGenerator }) =>
      // useDefaultValue: a schema `default` is the value an example should carry,
      // so mock responses and request examples use it instead of a random value.
      createGenerator({ optionalsProbability: 0, useDefaultValue: true })
    );
  }
  return jsfPromise;
}

/**
 * Loads and dereferences an OpenAPI or Arazzo description from a URL, the way
 * a host without a file system does. `readText` fetches one URL: the
 * description, then each remote `$ref`, which resolves against the URL of the
 * document it's in. The host's own network rules guard those reads.
 */
async function loadDescriptionFromUrl(url: string, readText: (url: string) => Promise<string | { text: string; url: string }>) {
  if (!url) throw new Error("Couldn't load the OpenAPI description: the URL is required.");
  // A reader may say where a redirect ended, so relative $refs resolve there.
  const read = async (at: string) => {
    const got = await readText(at);
    return typeof got === "string" ? { text: got, url: at } : got;
  };
  const { text, url: base } = await read(url);
  const where = redactUrlForOutput(url);
  // As Node's loader: JSON first, then by the URL path's extension. After a
  // redirect, where it ended says more than what was asked for.
  const ext = [base, url].map((at) => new URL(at).pathname.split(".").pop()!.toLowerCase()).find((e) => /^(json|ya?ml)$/.test(e));
  const failed = (format: string, error: any) =>
    new Error(`Couldn't read ${where}: it isn't valid ${format} (${String(error.message).split("\n")[0].replace(/:$/, "")}).`);
  let definition: any = text;
  try {
    definition = JSON.parse(text);
  } catch (error) {
    if (ext === "json") throw failed("JSON", error);
    if (ext === "yaml" || ext === "yml") {
      try {
        definition = (await import("yaml")).parse(text);
      } catch (error) {
        throw failed("YAML", error);
      }
    }
  }
  if (typeof definition !== "object" || definition === null || Array.isArray(definition)) {
    throw new Error(`Couldn't read ${where}: it's empty or isn't a JSON or YAML object.`);
  }
  const { default: parser } = await import("@apidevtools/json-schema-ref-parser");
  const loaded: any = await parser.dereference(base, definition, {
    resolve: {
      file: false,
      // The parser's own guard refuses private addresses; a browser page's
      // fetch is already bound by the browser's rules (CORS), so readText is
      // the only gate.
      http: { safeUrlResolver: false, read: async (file: { url: string }) => {
        const got = await read(file.url);
        if (got.url === file.url) return got.text;
        // The parser resolves this document's $refs against the URL it asked
        // for, so make the relative ones absolute against where it ended.
        let doc: any;
        try {
          doc = JSON.parse(got.text);
        } catch {
          try {
            doc = (await import("yaml")).parse(got.text);
          } catch {
            return got.text;
          }
        }
        return rebaseRefs(doc, got.url);
      } },
    },
  } as any);
  return resolveServers(loaded, { base });
}

/**
 * Makes each `servers` URL in a loaded description ready to use (ADR 01304).
 * A `{variable}` takes its default. Then a relative URL resolves against
 * `base`, the URL the root description ended at (OpenAPI 3, Server Object).
 * With `pathsOnly`, as the CLI, only one that starts with `/` or `.` is
 * relative, so `api.example.com/v1` still gets its `https://`. With `origin`,
 * also the CLI's, that path is left for httpRequest to join to the origin.
 */
export function resolveServers(
  definition: any,
  { base, pathsOnly = false, origin }: { base?: string; pathsOnly?: boolean; origin?: string }
): any {
  // getOperation has always filled a server's `{tenant}` from a path parameter
  // that its path doesn't use. That isn't valid OpenAPI, but the value wins over
  // the default, so a request that works today keeps its destination. Only for
  // that operation: it gets its own copy of its servers, without those defaults.
  for (const [path, item] of Object.entries<any>(definition.paths ?? {})) {
    for (const operation of Object.values<any>(item ?? {})) {
      if (!operation?.responses) continue;
      const unused = [item.parameters, operation.parameters].flatMap((list) => (Array.isArray(list) ? list : [])).filter((p: any) => p?.in === "path" && !path.includes(`{${p.name}}`)).map((p: any) => p.name);
      const servers = [operation, item, definition].find((level) => Array.isArray(level.servers) && level.servers.length)?.servers;
      if (!unused.length || !servers) continue;
      operation.servers = servers.map((server: any) => ({
        ...server,
        variables: Object.fromEntries(Object.entries(server?.variables ?? {}).filter(([name]) => !unused.includes(name))),
      }));
    }
  }
  // Once each: the description's servers come up again at every path.
  const resolved = new WeakSet<object>();
  const resolve = (server: any) => {
    if (typeof server?.url !== "string" || resolved.has(server)) return;
    resolved.add(server);
    server.url = server.url.replace(/\{([^{}]+)\}/g, (text: string, name: string) => String(server.variables?.[name]?.default ?? text));
    // Not relative, or it may not be: it has a scheme, starts with a `$VAR`, or
    // keeps a variable with no default.
    if (/^([a-z][a-z\d+.-]*:|\$)|\{/i.test(server.url)) return;
    if (pathsOnly && !/^\.{0,2}\//.test(server.url)) return;
    if (origin) {
      // `/v1` joins as it is. `../v1` first becomes the path it means.
      if (server.url.startsWith(".")) server.url = new URL(server.url, "http://origin/").pathname.replace(/\/$/, "");
    } else if (base) {
      const url = new URL(server.url, base);
      // The description's credentials aren't the API's, and the URL is reported.
      url.username = url.password = "";
      // Paths start with `/`, so the server mustn't end in one.
      server.url = url.href.replace(/\/$/, "");
    }
  };
  for (const item of Object.values<any>(definition.paths ?? {})) {
    for (const level of [definition, item, ...Object.values<any>(item ?? {})]) {
      if (Array.isArray(level?.servers)) level.servers.forEach(resolve);
    }
  }
  return definition;
}

// `seen` maps each object to its copy: a YAML alias can point back at its own parent.
function rebaseRefs(node: any, base: string, seen = new WeakMap<object, any>()): any {
  if (!node || typeof node !== "object") return node;
  if (seen.has(node)) return seen.get(node);
  const copy: any = Array.isArray(node) ? [] : {};
  seen.set(node, copy);
  for (const [key, value] of Object.entries<any>(node)) {
    copy[key] = key === "$ref" && typeof value === "string" && !value.startsWith("#") ? new URL(value, base).href : rebaseRefs(value, base, seen);
  }
  return copy;
}

/**
 * Retrieves the operation details from an OpenAPI definition based on the provided operationId.
 *
 * @param {Object} [definition={}] - The OpenAPI definition object.
 * @param {string} [operationId=""] - The unique identifier for the operation.
 * @param {string} [responseCode=""] - The HTTP response code to filter the operation.
 * @param {string} [exampleKey=""] - The key for the example to be compiled.
 * @param {string} [server=""] - The server URL to use for examples.
 * @throws {Error} Will throw an error if the definition or operationId is not provided.
 * @returns {Object|null} Returns an object containing the operation details, schemas, and example if found; otherwise, returns null.
 */
async function getOperation(
  definition: any = {},
  operationId: string = "",
  responseCode: string = "",
  exampleKey: string = "",
  server: string = ""
) {
  // Error handling
  if (!definition) {
    throw new Error("Couldn't find the operation: the OpenAPI description is missing.");
  }
  if (!operationId) {
    throw new Error("Couldn't find the operation: `operationId` is required.");
  }
  // Search for the operationId in the OpenAPI definition
  for (const path in definition.paths) {
    for (const method in definition.paths[path]) {
      if (definition.paths[path][method].operationId === operationId) {
        const operation = definition.paths[path][method];
        const item = definition.paths[path];
        // The nearest `servers` wins: the operation's, the path's, then the description's.
        server ||= [operation, item, definition].find((level) => level.servers?.length)?.servers[0].url;
        // `""` is the root: a `./` server that joins an origin.
        if (typeof server !== "string") {
          throw new Error(
            `Couldn't build a URL for operation \`${operationId}\`: set \`server\` on the \`openApi\` entry, or add \`servers\` to the OpenAPI description.`
          );
        }
        // An operation inherits its path's parameters, and can replace one by name and place.
        const parameters = new Map<string, any>();
        for (const parameter of [...(item.parameters ?? []), ...(operation.parameters ?? [])]) {
          parameters.set(`${parameter.in}:${parameter.name}`, parameter);
        }
        const example = await compileExample(
          { ...operation, parameters: [...parameters.values()] },
          server + path,
          responseCode,
          exampleKey
        );
        const schemas = getSchemas(operation, responseCode);
        return { path, method, definition: operation, schemas, example };
      }
    }
  }
  return null;
}

function getSchemas(definition: any = {}, responseCode: string = "") {
  const schemas: any = {};

  // Get request schema for operation
  if (definition.requestBody) {
    schemas.request =
      definition.requestBody.content[
        Object.keys(definition.requestBody.content)[0]
      ].schema;
  }
  if (!responseCode) {
    if (definition.responses && Object.keys(definition.responses).length > 0) {
      responseCode = Object.keys(definition.responses)[0];
    } else {
      throw new Error("Couldn't read the operation's schemas: it defines no `responses`.");
    }
  }
  schemas.response = responseSchema(responseFor(definition, responseCode));

  return schemas;
}

// A response's schema for a media type: its own, its range's (`text/*`), or the
// first. One with no body (a 204, say) has no content, and so no schema.
export function responseSchema(response: any, contentType = ""): any {
  const content: Array<[string, any]> = Object.entries(response?.content ?? {});
  const type = (text: string) => text.split(";")[0]!.trim().toLowerCase();
  const wanted = type(String(contentType));
  const entry = [wanted, `${wanted.split("/")[0]}/*`, "*/*"].map((t) => content.find(([key]) => type(key) === t)).find(Boolean) ?? content[0];
  return entry?.[1]?.schema;
}

// The response a status code gets: its own, its range's (`2XX`), or `default`.
function findResponse(operation: any, code: string | number): any {
  const responses = operation?.responses ?? {};
  const range = Object.keys(responses).find((key) => key.toUpperCase() === `${String(code)[0]}XX`);
  return responses[code] ?? responses[range ?? "default"] ?? responses.default;
}

function responseFor(operation: any, code: string | number) {
  const response = findResponse(operation, code);
  if (!response) {
    const which = code === undefined ? "a response" : `a response for status code \`${code}\``;
    throw new TypeError(`Couldn't find ${which} in operation \`${operation.operationId}\`.`);
  }
  return response;
}

/**
 * Compiles an example object based on the provided operation, path, and example key.
 *
 * @param {Object} operation - The operation object.
 * @param {string} path - The path string.
 * @param {string} exampleKey - The example key string.
 * @returns {Object} - The compiled example object.
 * @throws {Error} - If operation or path is not provided.
 */
async function compileExample(
  operation: any = {},
  path: string = "",
  responseCode: string = "",
  exampleKey: string = ""
) {
  // Error handling
  if (!operation) {
    throw new Error("Couldn't build an example: the operation is missing.");
  }
  if (!path) {
    throw new Error("Couldn't build an example: the path is missing.");
  }

  // Setup
  let example: any = {
    url: path,
    request: { parameters: {}, headers: {}, body: {} },
    response: { headers: {}, body: {} },
  };

  // Path parameters
  const pathParameters = await getExampleParameters(operation, "path", exampleKey);
  pathParameters.forEach((param: any) => {
    example.url = example.url.replace(`{${param.key}}`, param.value);
  });

  // Query parameters
  const queryParameters = await getExampleParameters(operation, "query", exampleKey);
  queryParameters.forEach((param: any) => {
    example.request.parameters[param.key] = param.value;
  });

  // Headers
  const headerParameters = await getExampleParameters(
    operation,
    "header",
    exampleKey
  );
  headerParameters.forEach((param: any) => {
    example.request.headers[param.key] = param.value;
  });

  // Request body
  if (operation.requestBody) {
    const requestBody = await getExample(operation.requestBody, exampleKey);
    if (typeof requestBody != "undefined") {
      example.request.body = requestBody;
    }
  }

  // Response
  if (!responseCode) {
    responseCode = Object.keys(operation.responses)[0];
  }
  const response = responseFor(operation, responseCode);

  // Response headers
  if (response.headers) {
    for (const header in response.headers) {
      const headerExample = await getExample(response.headers[header], exampleKey);
      if (typeof headerExample != "undefined")
        example.response.headers[header] = headerExample;
    }
  }

  // Response body
  if (response.content) {
    for (const key in response.content) {
      const responseBody = await getExample(response.content[key], exampleKey);
      if (typeof responseBody != "undefined") {
        example.response.body = responseBody;
      }
    }
  }

  // Load environment variables, into a copy: an explicit example is the
  // description's own object, which later lookups read with other values.
  example = replaceEnvs(structuredClone(example));
  fillEmptyVariables(example);
  // console.log(JSON.stringify(example, null, 2));
  return example;
}

// Return array of query parameters for the example
/**
 * Retrieves example parameters based on the given operation, type, and example key.
 *
 * @param {object} operation - The operation object.
 * @param {string} [type=""] - The type of parameter to retrieve.
 * @param {string} [exampleKey=""] - The example key to use.
 * @returns {Array} - An array of example parameters.
 * @throws {Error} - If the operation is not provided.
 */
async function getExampleParameters(operation: any = {}, type: string = "", exampleKey: string = "") {
  const params: any[] = [];

  // Error handling
  if (!operation) {
    throw new Error("Couldn't build an example: the operation is missing.");
  }
  if (!operation.parameters) return params;

  // Find all query parameters
  for (const parameter of operation.parameters) {
    if (parameter.in === type) {
      const value = await getExample(parameter, exampleKey);
      // `!= null`: keep 0, false, and "" (often a schema default); null means no example.
      if (value != null) {
        params.push({ key: parameter.name, value });
      }
    }
  }

  return params;
}

/**
 * Retrieves an example value based on the given definition and example key.
 *
 * @param {object} definition - The definition object.
 * @param {string} exampleKey - The key of the example to retrieve.
 * @returns {object|null} - The example value.
 * @throws {Error} - If the definition is not provided.
 */
async function getExample(
  definition: any = {},
  exampleKey: string = "",
  generateFromSchema: any = null,
  ancestors: Set<object> = new Set()
): Promise<any> {
  // Debug
  // console.log({definition, exampleKey});

  // Setup
  let example;

  // Error handling
  if (!definition) {
    throw new Error("Couldn't build an example: the schema is missing.");
  }
  // A recursive schema is an object cycle: stop where it repeats.
  if (ancestors.has(definition)) return null;
  const path = new Set(ancestors).add(definition);

  // If there are no examples in the definition, generate example based on definition schema
  if (generateFromSchema == null) {
    const hasExamples = checkForExamples(definition, exampleKey);
    generateFromSchema =
      !hasExamples &&
      (definition.required || definition?.schema?.required || !exampleKey);
  }

  if (generateFromSchema && definition.type) {
    try {
      const generator = await getGenerator();
      example = await generator.generate(definition);
      if (example != null) return example;
    } catch (error) {
      // The host prints it: on Node, the CLI's diagnostic stream.
      getHost().log?.("warning", `Error generating example: ${error}`);
    }
  }

  if (
    definition.examples &&
    typeof exampleKey !== "undefined" &&
    exampleKey !== "" &&
    typeof definition.examples[exampleKey] !== "undefined" &&
    typeof definition.examples[exampleKey].value !== "undefined"
  ) {
    // If the definition has an `examples` property, exampleKey is specified, and the exampleKey exists in the examples object, use that example.
    example = definition.examples[exampleKey].value;
  } else if (typeof definition.example !== "undefined") {
    // If the definition has an `example` property, use that example.
    example = definition.example;
  } else {
    // If the definition has no examples, generate an example based on the definition/properties.
    // Find the next `schema` child property in the definition, regardless of depth
    let schema;
    if (definition.schema) {
      // Parameter pattern
      schema = definition.schema;
    } else if (definition.properties) {
      // Object pattern
      schema = definition;
    } else if (definition.items) {
      // Array pattern
      schema = definition;
    } else if (definition.content) {
      // Request/response body pattern
      for (const key in definition.content) {
        if (definition.content[key]) {
          schema = definition.content[key];
          break;
        }
      }
    } else {
      return null;
    }

    if (schema.type === "object") {
      example = await generateObjectExample(schema, exampleKey, generateFromSchema, path);
    } else if (schema.type === "array") {
      example = await generateArrayExample(
        schema.items,
        exampleKey,
        generateFromSchema,
        path
      );
    } else {
      example = await getExample(schema, exampleKey, generateFromSchema, path);
    }
  }

  // console.log(example);
  return example;
}

/**
 * Generates an object example based on the provided schema and example key.
 *
 * @param {object} schema - The schema object.
 * @param {string} exampleKey - The example key.
 * @returns {object} - The generated object example.
 */
async function generateObjectExample(
  schema: any = {},
  exampleKey: string = "",
  generateFromSchema: any = null,
  ancestors: Set<object> = new Set()
) {
  const example: any = {};
  for (const property in schema.properties) {
    const objectExample = await getExample(
      schema.properties[property],
      exampleKey,
      generateFromSchema,
      ancestors
    );
    if (objectExample != null) example[property] = objectExample;
  }
  return example;
}

/**
 * Generates an array example based on the provided items and example key.
 *
 * @param {Object} items - The items object.
 * @param {string} exampleKey - The example key.
 * @returns {Array} - The generated array example.
 */
async function generateArrayExample(
  items: any = {},
  exampleKey: string = "",
  generateFromSchema: any = null,
  ancestors: Set<object> = new Set()
) {
  // Debug
  // console.log({ items, exampleKey });

  const example: any[] = [];
  const itemExample = await getExample(items, exampleKey, generateFromSchema, ancestors);
  if (itemExample != null) example.push(itemExample);

  // Debug
  // console.log(example);
  return example;
}

/**
 * Checks if the provided definition object contains any examples.
 *
 * @param {Object} [definition={}] - The object to traverse for examples.
 * @param {string} [exampleKey=""] - The specific key to look for in the examples.
 * @returns {boolean} - Returns true if examples are found, otherwise false.
 */
function checkForExamples(definition: any = {}, exampleKey: string = "") {
  const examples: any[] = [];
  // A recursive schema dereferences to an object cycle: walk each object once.
  const visited = new WeakSet<object>();

  function traverse(obj: any) {
    if (typeof obj !== "object" || obj === null || visited.has(obj)) return;
    visited.add(obj);

    if (Object.hasOwn(obj, "example")) {
      examples.push(obj.example);
    }
    if (
      exampleKey &&
      Object.hasOwn(obj, "examples") &&
      Object.hasOwn(obj.examples, exampleKey) &&
      Object.hasOwn(obj.examples[exampleKey], "value")
    ) {
      examples.push(obj.examples[exampleKey].value);
    }

    for (const key in obj) {
      traverse(obj[key]);
    }
  }

  traverse(definition);
  if (examples.length) return true;
  return false;
}
