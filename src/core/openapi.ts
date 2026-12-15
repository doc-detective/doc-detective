import {
  replaceEnvs,
  localUrlPolicy,
  privateAddressOf,
  getGuarded,
  UrlGuardError,
  FETCH_TEXT_DEFAULTS,
  redactUrlForOutput,
} from "./utils.js";
import { readFile, parseFileContent, locationOf } from "./files.js";
import { diag } from "../cliOutput.js";
import type { FileInfo } from "@apidevtools/json-schema-ref-parser";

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
 * Dereferences an OpenAPI or Arazzo description
 *
 * @param {String} descriptionPath - The OpenAPI or Arazzo description to be dereferenced.
 * @returns {Promise<Object>} - The dereferenced OpenAPI or Arazzo description.
 */
async function loadDescription(descriptionPath: string = "") {
  // Error handling
  if (!descriptionPath) {
    throw new Error("Description is required.");
  }

  // Fail closed (ADR 01162): once the dereference has read any public
  // document, every later private or local-file read is refused, whichever
  // document asked for it. `lastPublic` is the most recent public document,
  // named in the message. Every document, the root included, counts as public
  // when any hop of its fetch reached a public address.
  // The parser resolves sibling $refs concurrently and tells a read only its
  // URL, not its parent. Refusal starts once a public document has been read:
  // under a local root, a private sibling $ref can resolve before a public
  // sibling sets `lastPublic`, and that's intended, since local descriptions
  // are trusted. And `lastPublic` can name a sibling rather than the document
  // that asked, which only changes the message.
  // `guard` decides lastPublic tracking; getGuarded re-reads the policy for
  // its own refusals. Both read the environment, so they agree. With both
  // switches set, localUrlPolicy() throws UrlGuardError, so loadDescription
  // throws before it fetches anything.
  const guard = localUrlPolicy() !== "allow";
  // Redacted, for messages: the URL the description or $ref gave, then where
  // its redirects led when that's elsewhere.
  let lastPublic: string | undefined;
  const docName = (given: string, final: string) => {
    const [a, b] = [given, final].map(redactUrlForOutput);
    return a === b ? a : `${a} (redirected to ${b})`;
  };
  // What the description's relative $refs resolve against: its own path or URL
  // (ADR 01296).
  let base = descriptionPath;
  let definition: any;
  if (guard && /^https?:\/\//i.test(descriptionPath)) {
    // A remote root goes through the same guarded fetch as its $refs, so its
    // redirects are checked and strict mode refuses a private one.
    const root = await getGuarded(descriptionPath, FETCH_TEXT_DEFAULTS);
    const text: string = root.data;
    let content: any = text;
    try {
      content = JSON.parse(text); // as axios does for readFile's remote fetch
    } catch {
      // Not JSON: parse by extension below.
    }
    // Content already parsed as JSON comes back as is. A parse failure throws
    // one message, naming the cause.
    definition = parseFileContent(content, descriptionPath, { throwOnError: true });
    if (root.reachedPublic) lastPublic = docName(descriptionPath, root.url);
    base = root.url;
  } else {
    // A local path, or in allow mode a remote root through readFile's plain
    // axios. Allow mode turns the guard off, its 50 MB cap and 30 s timeout
    // included. A read or parse failure throws one message, naming the cause.
    definition = await readFile({ fileURLOrPath: descriptionPath, throwOnError: true });
  }
  // Only an object, not an array, is a description. Empty YAML parses to
  // null; text that isn't JSON or YAML stays a string, which the ref parser
  // would read as a path.
  if (
    typeof definition !== "object" ||
    definition === null ||
    Array.isArray(definition)
  ) {
    throw new Error(
      `Couldn't read ${locationOf(descriptionPath)}: it's empty or isn't a JSON or YAML object.`
    );
  }
  // Every $ref refusal, before connecting or at connect time. It's a
  // UrlGuardError, the type getGuarded unwraps from axios's connect-error
  // wrapper, so both reach the caller unwrapped.
  const refused = (ref: string, doc: string, target: string) =>
    new UrlGuardError(
      `Couldn't resolve $ref ${ref} in ${doc}: a public document can't refer to ${target}.\n` +
        "Hint: If you trust this document, set DOC_DETECTIVE_ALLOW_LOCAL_URLS=1, or download it and point descriptionPath at the local copy."
    );

  // Dereference the definition (ref parser imported lazily — see top of file)
  const { default: parser, FileResolver, getJsonSchemaRefParserDefaultOptions } = await import(
    "@apidevtools/json-schema-ref-parser"
  );
  // Written against @apidevtools/json-schema-ref-parser 16.0.5, whose own
  // type for a resolver's `read` also allows a string or object. Check that
  // it's a function rather than cast, so an upgrade that changes it fails here.
  if (typeof FileResolver.read !== "function") {
    throw new Error(
      "Couldn't load the OpenAPI description: json-schema-ref-parser's FileResolver.read isn't a function."
    );
  }
  // The options below override the parser's `http` resolver, its `read` and
  // `safeUrlResolver`, behind an `as any` cast. If an update reshapes it,
  // fail loudly: the override would be ignored, and the guard skipped.
  const httpDefaults: any = getJsonSchemaRefParserDefaultOptions?.()?.resolve?.http;
  if (typeof httpDefaults?.read !== "function" || !("safeUrlResolver" in httpDefaults)) {
    throw new Error(
      "Couldn't load the OpenAPI description: json-schema-ref-parser's http resolver has no read function or safeUrlResolver option, so Doc Detective can't guard its $refs."
    );
  }
  // Bound to its owner, so it keeps working if `read` ever uses `this`.
  const readLocalFile = FileResolver.read.bind(FileResolver);
  const dereferencedDefinition = await parser.dereference(base, definition as any, {
    resolve: {
      file: {
        async read(file: FileInfo) {
          if (lastPublic) {
            // The ref is a file:// URL or a bare filesystem path. There's no
            // credential to strip; redactUrlForOutput leaves both as is, except
            // that a Windows drive letter comes out lowercase.
            throw refused(redactUrlForOutput(file.url.split("#")[0]), lastPublic, "a local file");
          }
          return readLocalFile(file);
        },
      },
      http: {
        // The parser's own guard refuses every private address, even from a
        // local description. Doc Detective's read() below enforces
        // localUrlPolicy() in its place, so don't remove this.
        safeUrlResolver: false,
        async read(file: { url: string }) {
          const ref = redactUrlForOutput(file.url);
          const doc = lastPublic;
          if (doc) {
            let address: string | undefined;
            try {
              address = await privateAddressOf(file.url);
            } catch (error: any) {
              if (!error.host) throw error;
              // A plain Error on purpose: a failed lookup isn't a guard refusal.
              throw new Error(
                `Couldn't resolve $ref ${ref} in ${doc}: couldn't resolve host ${error.host} (${error.code}).`
              );
            }
            if (address) throw refused(ref, doc, `${address}, a private address`);
          }
          // After a public document, neither the connection (DNS rebinding)
          // nor a redirect may land on a private address, and the refusal
          // names the $ref. getGuarded reads localUrlPolicy() again on
          // purpose; with both switches set, either call throws the same
          // usage error.
          const refuseRef = doc
            ? (privateAddress: string) => refused(ref, doc, `${privateAddress}, a private address`)
            : undefined;
          const { data, url, reachedPublic } = await getGuarded(
            file.url,
            FETCH_TEXT_DEFAULTS,
            refuseRef,
            refuseRef && ((_from, privateAddress) => refuseRef(privateAddress))
          );
          if (guard && reachedPublic) lastPublic = docName(file.url, url);
          return data;
        },
      },
    },
  } as any);

  return dereferencedDefinition;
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
    throw new Error("OpenAPI definition is required.");
  }
  if (!operationId) {
    throw new Error("OperationId is required.");
  }
  // Search for the operationId in the OpenAPI definition
  for (const path in definition.paths) {
    for (const method in definition.paths[path]) {
      if (definition.paths[path][method].operationId === operationId) {
        const operation = definition.paths[path][method];
        if (!server) {
          if (definition.servers && definition.servers.length > 0) {
            server = definition.servers[0].url;
          } else {
            throw new Error(
              "No server URL provided and no servers defined in the OpenAPI definition."
            );
          }
        }
        const example = await compileExample(
          operation,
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
      throw new Error("No responses defined for the operation.");
    }
  }
  schemas.response =
    definition.responses[responseCode].content[
      Object.keys(definition.responses[responseCode].content)[0]
    ].schema;

  return schemas;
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
    throw new Error("Operation is required.");
  }
  if (!path) {
    throw new Error("Path is required.");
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
  const response = operation.responses[responseCode];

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

  // Load environment variables
  example = replaceEnvs(example);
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
    throw new Error("Operation is required.");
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
  generateFromSchema: any = null
): Promise<any> {
  // Debug
  // console.log({definition, exampleKey});

  // Setup
  let example;

  // Error handling
  if (!definition) {
    throw new Error("Definition is required.");
  }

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
      diag(`Error generating example: ${error}`);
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
      example = await generateObjectExample(schema, exampleKey, generateFromSchema);
    } else if (schema.type === "array") {
      example = await generateArrayExample(
        schema.items,
        exampleKey,
        generateFromSchema
      );
    } else {
      example = await getExample(schema, exampleKey, generateFromSchema);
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
  generateFromSchema: any = null
) {
  const example: any = {};
  for (const property in schema.properties) {
    const objectExample = await getExample(
      schema.properties[property],
      exampleKey,
      generateFromSchema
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
  generateFromSchema: any = null
) {
  // Debug
  // console.log({ items, exampleKey });

  const example: any[] = [];
  const itemExample = await getExample(items, exampleKey, generateFromSchema);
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

  function traverse(obj: any) {
    if (typeof obj !== "object" || obj === null) return;

    if (obj.hasOwnProperty("example")) {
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

export { getOperation, loadDescription };
