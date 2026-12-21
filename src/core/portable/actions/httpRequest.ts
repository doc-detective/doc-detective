import { validate } from "../../../common/src/validate.js";
import {
  log,
  calculateFractionalDifference,
  replaceEnvs,
  parseHeaders,
  appendQueryParams,
  redactUrlForOutput,
  invalidStepMessage,
  bodyVariablesOf,
  fillEmptyVariables,
} from "../helpers.js";
import { getHost, SEMANTIC_THRESHOLD, type Host, type SemanticMatchResult } from "../host.js";
import {
  buildConditionContext,
  evaluateImplicitAssertions,
} from "../../routing.js";
import type { ImplicitAssertionSpec } from "../../routing.js";
import { maskDeep } from "../../masking.js";
import { findResponse, responseSchema as schemaOf } from "../openapi.js";
import { checkSchema, withoutCycles, withVariableTypes } from "../schemaCheck.js";

export { httpRequest };

async function httpRequest({
  config,
  step,
  openApiDefinitions = [],
  host = getHost(),
}: {
  config: any;
  step: any;
  openApiDefinitions?: any[];
  host?: Host;
}) {
  const authored = step;
  let result: any = { status: "", description: "", outputs: {} };
  let openApiDefinition: any;
  let operation: any;
  let urlFromServer = false;
  // Why an entry the step could have used isn't among the definitions.
  const notLoaded = (name?: string) =>
    (config?.integrations?.openApiFailures ?? [])
      .filter((failure: any) => !name || failure.name === name)
      .map((failure: any) => ` ${redactUrls(failure.reason)}`)
      .join("");

  // Identify OpenAPI definition. `step` is the effective step (ADR 01167), so
  // `openApi` is an object.
  if (step.httpRequest.openApi) {
    const openApi = host.openApi;
    if (!openApi) {
      result.status = "SKIPPED";
      result.description = `Skipped: OpenAPI-backed requests aren't available in the ${host.name} host.`;
      return result;
    }
    if (step.httpRequest.openApi.descriptionPath) {
      // Load OpenAPI definition from step
      try {
        openApiDefinition = await openApi.loadDescription(
          step.httpRequest.openApi.descriptionPath,
          config?.origin
        );
      } catch (error: any) {
        result.status = "FAIL";
        result.description = becauseOf("Couldn't load the OpenAPI description", error);
        return result;
      }
    } else if (step.httpRequest.openApi.name && openApiDefinitions.length > 0) {
      // Load OpenAPI definition from config
      let integration = openApiDefinitions.find(
        (openApiConfig: any) => openApiConfig.name === step.httpRequest.openApi.name
      );
      if (!integration) {
        result.status = "FAIL";
        result.description = `OpenAPI integration '${step.httpRequest.openApi.name}' not found in config.${notLoaded(step.httpRequest.openApi.name)}`;
        return result;
      }
      openApiDefinition = integration.definition;
      step.httpRequest.openApi = {
        ...integration,
        ...step.httpRequest.openApi,
      };
      delete step.httpRequest.openApi.definition;
    } else if (openApiDefinitions.length > 0) {
      // Identify the first definition that contains the operation. The labeled
      // break stops all three loops on the first match; a plain `break` would
      // only exit the innermost (method) loop and let later definitions
      // overwrite the match, making the *last* one win instead of the first.
      findOperation: for (const openApiConfig of openApiDefinitions) {
        for (const path in openApiConfig.definition.paths) {
          for (const method in openApiConfig.definition.paths[path]) {
            if (
              openApiConfig.definition.paths[path][method].operationId ===
              step.httpRequest.openApi.operationId
            ) {
              openApiDefinition = openApiConfig.definition;
              step.httpRequest.openApi = {
                ...openApiConfig,
                ...step.httpRequest.openApi,
              };
              delete step.httpRequest.openApi.definition;
              break findOperation;
            }
          }
        }
      }
    }

    if (!openApiDefinition) {
      result.status = "FAIL";
      result.description = `OpenAPI definition not found.${notLoaded(step.httpRequest.openApi.name)}`;
      return result;
    }
    // The schema's default, applied after the merge so that an integration's
    // own value wins (validate() leaves it unset; ADR 01174).
    step.httpRequest.openApi.validateAgainstSchema ??= "both";

    try {
      operation = await openApi.getOperation(
        openApiDefinition,
        step.httpRequest.openApi.operationId,
        step.httpRequest.openApi.statusCode,
        step.httpRequest.openApi.exampleKey,
        step.httpRequest.openApi.server
      );
    } catch (error: any) {
      result.status = "FAIL";
      result.description = becauseOf(`Couldn't read operation \`${step.httpRequest.openApi.operationId}\` from the OpenAPI description`, error);
      return result;
    }
    if (!operation) {
      result.status = "FAIL";
      result.description = `Couldn't find operation '${step.httpRequest.openApi.operationId}' in OpenAPI definition.`;
      return result;
    }
    // A summary: a recursive schema is an object cycle, which JSON can't write.
    log(config, "debug", `Operation: ${step.httpRequest.openApi.operationId} (${String(operation.method).toUpperCase()} ${operation.path})`);
    operation.schemas = { request: withoutCycles(operation.schemas.request), response: withoutCycles(operation.schemas.response) };

    // Set request info from OpenAPI config
    // URL
    if (!step.httpRequest.url) {
      step.httpRequest.url = operation.example.url;
      urlFromServer = !step.httpRequest.openApi.server && host.name !== "browser";
    }
    // Method
    step.httpRequest.method = operation.method;
    // Headers: the step's request headers override the OpenAPI ones by name.
    if (step.httpRequest.openApi.headers) {
      if (typeof step.httpRequest.request === "undefined")
        step.httpRequest.request = {};

      step.httpRequest.request.headers = {
        ...parseHeaders(step.httpRequest.openApi.headers),
        ...parseHeaders(step.httpRequest.request.headers),
      };
    }

    // Set request info from example
    if (
      step.httpRequest.openApi.useExample === "request" ||
      step.httpRequest.openApi.useExample === "both"
    ) {
      if (typeof step.httpRequest.request === "undefined")
        step.httpRequest.request = {};
      if (Object.keys(operation.example.request?.parameters ?? {}).length > 0)
        step.httpRequest.request.parameters = {
          ...operation.example.request.parameters,
          ...(step.httpRequest.request.parameters || {}),
        };
      if (Object.keys(operation.example.request?.headers ?? {}).length > 0)
        step.httpRequest.request.headers = {
          ...operation.example.request.headers,
          ...parseHeaders(step.httpRequest.request.headers),
        };
      step.httpRequest.request.body = withExample(step.httpRequest.request.body, operation.example.request?.body);
    }
    // Set response info
    if (
      step.httpRequest.openApi.useExample === "response" ||
      step.httpRequest.openApi.useExample === "both"
    ) {
      if (typeof step.httpRequest.response === "undefined")
        step.httpRequest.response = {};
      if (Object.keys(operation.example.response?.headers ?? {}).length > 0)
        step.httpRequest.response.headers = {
          ...operation.example.response.headers,
          ...(step.httpRequest.response.headers || {}),
        };
      const body = withExample(step.httpRequest.response.body, operation.example.response?.body);
      if (body !== undefined) step.httpRequest.response.body = body;
    }
    // Set status code
    if (step.httpRequest.openApi.statusCode) {
      // concat accepts the scalar or array statusCodes shape.
      step.httpRequest.statusCodes = [step.httpRequest.openApi.statusCode].concat(
        step.httpRequest.statusCodes || []
      );
    } else if (!step.httpRequest.statusCodes) {
      // A `2XX` range stands for every success code.
      step.httpRequest.statusCodes = Object.keys(
        operation.definition.responses
      ).filter((code: any) => code.startsWith("2"))
       .flatMap((code: string) => (/^2XX$/i.test(code) ? Array.from({ length: 100 }, (_, i) => 200 + i) : [Number(code)]));
    }
  }

  // A local file's relative server has nothing to resolve against but an origin.
  if (urlFromServer && !config?.origin && /^\.{0,2}\//.test(step.httpRequest.url)) {
    if (!step.httpRequest.openApi.mockResponse) {
      result.status = "FAIL";
      result.description = `Couldn't send the request: the server in the OpenAPI description is relative, and the config has no \`origin\` to join \`${redactUrlForOutput(step.httpRequest.url)}\` to. Set \`server\` in the step's \`openApi\`, or set \`origin\` in the config.`;
      return result;
    }
    // A mock sends nothing, so it needs no host. The report shows the path.
    step.httpRequest.url = step.httpRequest.url.replace(/^(?:\.{0,2}\/)+/, "/");
  }
  // A path joins the config's origin, and its originParams, like goTo's.
  else if (step.httpRequest.url?.startsWith("/")) {
    if (!config.origin) {
      result.status = "FAIL";
      result.description = `Couldn't send the request: \`${redactUrlForOutput(step.httpRequest.url)}\` is a path, ${host.name === "browser" ? "and the widget has no `origin` to join it to. Use" : "and the config has no `origin`. Set `origin` in the config, or use"} an absolute URL.`;
      return result;
    }
    // A loop, not /\/+$/, which backtracks quadratically on a run of slashes.
    let origin = config.origin;
    while (origin.endsWith("/")) origin = origin.slice(0, -1);
    step.httpRequest.url = appendQueryParams(origin + step.httpRequest.url, config.originParams);
  }

  // Make sure there's a protocol
  if (step.httpRequest.url && !step.httpRequest.url.startsWith("/") && !step.httpRequest.url.includes("://"))
    step.httpRequest.url = "https://" + step.httpRequest.url;

  // Load environment variables
  // Have to do it again to catch any changes made to the OpenAPI config
  try {
    // Only the request: assertions and conditions bind their variables as data (ADR 01264).
    step.httpRequest = replaceEnvs(step.httpRequest);
    fillEmptyVariables(step.httpRequest);
  } catch (error: any) {
    result.status = "FAIL";
    result.description = error.message;
    return result;
  }

  // Validate step payload
  const isValidStep = validate({ schemaKey: "step_v3", object: step });
  if (!isValidStep.valid) {
    result.status = "FAIL";
    result.description = invalidStepMessage(step);
    return result;
  }
  // The effective step: the object form with its defaults filled (ADR 01167).
  // `response.body` has no default, so an unset body skips the body check.
  step = isValidStep.object;

  // Standardize step values
  step.httpRequest.request.headers = parseHeaders(step.httpRequest.request.headers);
  // request.body is stringified JSON
  if (
    typeof step.httpRequest.request.body === "string" &&
    step.httpRequest.request.body.trim().startsWith("{")
  ) {
    try {
      step.httpRequest.request.body = JSON.parse(step.httpRequest.request.body);
    } catch (error) {
      result.description = `Failed to parse request body as JSON. Continued as string.`;
    }
  }

  const request = {
    url: step.httpRequest.url,
    method: step.httpRequest.method,
    headers: step.httpRequest.request.headers,
    params: step.httpRequest.request.parameters,
    data: step.httpRequest.request.body,
    timeout: step.httpRequest.timeout,
  };

  // ---------------------------------------------------------------------------
  // Unified assertion model.
  //
  // Each implicit verification check is a `$$` runtime EXPRESSION evaluated by
  // the shared engine (`evaluateImplicitAssertions`), exactly like runShell.ts.
  // We do NOT compute PASS/FAIL inline. Instead we (1) compute any derived
  // inputs the expressions reference and EXPOSE them as outputs (simple value
  // checks become direct expressions; structurally-complex checks compute a
  // boolean/number with the EXISTING logic and assert a trivial expression over
  // the exposed output), (2) build the ordered list of APPLICABLE specs IN THE
  // SAME ORDER as before, then (3) hand them to the shared engine, which does
  // the in-order evaluation, FAIL short-circuit (later applicable checks become
  // SKIPPED), and FAIL > WARNING > SKIPPED > PASS roll-up. The exposed computed
  // outputs are also a deliberate user-facing capability (referenceable in
  // conditions / custom assertions).
  //
  // Execution errors (NOT assertions) still return FAIL with NO records:
  //   - invalid step / OpenAPI resolution failures (handled above);
  //   - request-body schema validation failure (no request is made);
  //   - total network failure with no response at all (no status came back).
  //
  // File side effects (write/overwrite) are preserved exactly and run
  // unconditionally whenever `path` is set, independent of the assertion model.
  // ---------------------------------------------------------------------------
  const specs: ImplicitAssertionSpec[] = [];
  const descriptions: string[] = [];

  // Request body matches OpenAPI schema. APPLICABLE only when
  // validateAgainstSchema is request/both and a request schema exists. This runs
  // BEFORE the request is made, so it is a PREFLIGHT / execution gate, NOT an
  // assertion: a failure means no request is performed and there are no
  // response/outputs -> FAIL, no records (preserves the prior early return).
  if (
    (step.httpRequest.openApi?.validateAgainstSchema === "request" ||
      step.httpRequest.openApi?.validateAgainstSchema === "both") &&
    // `false` is a schema too: it allows no body at all.
    operation.schemas.request !== undefined
  ) {
    let { valid, errors, invalidSchema, unsupported } = checkSchema(operation.schemas.request, step.httpRequest.request.body, { useDefaults: true });
    if (!valid && !invalidSchema && !unsupported) {
      const body = withVariableTypes(operation.schemas.request, step.httpRequest.request.body, bodyVariablesOf(authored));
      if (body) {
        valid = true;
        step.httpRequest.request.body = request.data = body;
        // The report shows what was sent.
        if (authored.httpRequest?.request) authored.httpRequest.request.body = body;
      }
    }
    if (invalidSchema || unsupported) {
      result.status = "FAIL";
      result.description = `Couldn't check the request body against the OpenAPI schema, so the request wasn't sent: ${
        unsupported
          ? `it uses \`${unsupported}\`, which Doc Detective can't check. Set \`openApi.validateAgainstSchema\` to \`response\` or \`none\`.`
          : `the schema isn't valid JSON Schema (${invalidSchema}). Fix the request schema in the OpenAPI description.`
      }`;
      return result;
    }
    if (valid) {
      descriptions.push(`Request body matched the OpenAPI schema.`);
    } else {
      // Preserve prior behavior: execution error, FAIL, no assertion records.
      result.status = "FAIL";
      result.description = ` Request body didn't match the OpenAPI schema. ${JSON.stringify(
        errors,
        null,
        2
      )}`;
      return result;
    }
  }

  let response: any = {};
  if (!step?.httpRequest?.openApi?.mockResponse) {
    // Perform request
    response = await host
      .http(request)
      .then((response: any) => {
        return response;
      })
      .catch((error: any) => {
        return { error };
      });
    if (response?.error?.response) response = response.error.response;
    // Total network failure: no response object came back at all (e.g. DNS
    // failure, connection refused). Per the locked ruling this is an EXECUTION
    // error, not an assertion -> FAIL, no records. Only run the statusCode
    // assertion when a status actually came back (including 4xx/5xx via
    // error.response).
    if (typeof response.status === "undefined") {
      result.outputs.response = {
        body: response.data,
        statusCode: response.status,
        headers: response.headers,
      };
      result.status = "FAIL";
      // A host's own network diagnostic (the browser's names CORS) is already
      // safe to show; anything else gets a redacted URL.
      const hostMessage = response.error?.code === "ERR_NETWORK" && /^Couldn't /.test(String(response.error?.message)) ? response.error.message : undefined;
      result.description = hostMessage ?? `Request to ${redactUrlForOutput(step.httpRequest.url)} failed: no response received.`;
      return result;
    }
    result.outputs.response = {
      body: response.data,
      statusCode: response.status,
      headers: response.headers,
    };
  } else {
    // Mock response
    if (
      typeof step.httpRequest.response.body === "undefined" &&
      typeof operation.example.response.body !== "undefined"
    ) {
      response.data = operation.example.response.body;
    } else {
      response.data = step.httpRequest.response.body;
    }
    result.outputs.response = {
      body: response.data,
      statusCode: step.httpRequest.statusCodes[0],
      headers: step.httpRequest.response?.headers,
    };
    response.status = step.httpRequest.statusCodes[0];
    response.headers = step.httpRequest?.response?.headers;
  }

  // (1) statusCode ∈ statusCodes. Always applicable (statusCodes is defaulted)
  // and always evaluated (a status came back). Simple value check -> DIRECT
  // expression over the already-exposed `outputs.response.statusCode`.
  if (step.httpRequest.statusCodes) {
    const statusPass =
      step.httpRequest.statusCodes.indexOf(response.status) >= 0;
    const statusDescription = statusPass
      ? `Returned ${response.status}.`
      : `Returned ${response.status}. Expected one of ${JSON.stringify(
          step.httpRequest.statusCodes
        )}.`;
    specs.push({
      statement: `$$outputs.response.statusCode oneOf ${JSON.stringify(
        step.httpRequest.statusCodes
      )}`,
      severity: "fail",
    });
    descriptions.push(statusDescription);
  }

  // (2) Required response fields present. APPLICABLE only when
  // response.required is non-empty. Structurally-complex check -> compute the
  // boolean with the EXISTING logic, EXPOSE it as `outputs.requiredFieldsPresent`,
  // and assert a trivial expression over it.
  if (step.httpRequest.response?.required?.length > 0) {
    const missingFields: string[] = [];
    for (const fieldPath of step.httpRequest.response.required) {
      if (!fieldExistsAtPath(response.data, fieldPath)) {
        missingFields.push(fieldPath);
      }
    }
    result.outputs.requiredFieldsPresent = missingFields.length === 0;
    specs.push({
      statement: `$$outputs.requiredFieldsPresent == true`,
      severity: "fail",
    });
    if (missingFields.length > 0) {
      descriptions.push(`Missing required fields: ${missingFields.join(", ")}`);
    }
  }

  // (2b) The response means what `response.semanticMatch` says (ADR 01313),
  // judged through the host. Not asked when an earlier check already failed:
  // the short-circuit records it SKIPPED anyway.
  const semanticMatch = step.httpRequest.response?.semanticMatch;
  if (semanticMatch !== undefined) {
    const spec: ImplicitAssertionSpec = { statement: `$$outputs.semanticMatches == true`, severity: "fail" };
    result.outputs.semanticMatches = false;
    const earlierFailed =
      (step.httpRequest.statusCodes && step.httpRequest.statusCodes.indexOf(response.status) < 0) ||
      result.outputs.requiredFieldsPresent === false;
    if (!earlierFailed) {
      const judged = await judgeSemanticMatch(semanticMatch, response.data, host, config);
      result.outputs.semanticMatch = judged.output;
      result.outputs.semanticMatches = judged.status === "PASS";
      if (judged.status === "WARNING") spec.severity = "warning";
      if (judged.status === "SKIPPED") spec.skip = true;
      descriptions.push(...judged.descriptions);
    }
    specs.push(spec);
  }

  // (3) Response body matches a schema. APPLICABLE when `response.schema` is
  // set, or when validateAgainstSchema is response/both and the OpenAPI
  // operation has a response schema. The inline schema wins over OpenAPI.
  // Structurally-complex check -> compute the boolean, EXPOSE it as
  // `outputs.responseSchemaValid`, assert a trivial expression over it.
  // A live response is checked against the schema for its media type and the
  // status it has, or the status the step picked. A status the description
  // doesn't declare keeps the operation's first schema, so the check isn't lost.
  const openApiSchemaFor = ({ status, headers }: any) => {
    const { statusCode, mockResponse } = step.httpRequest.openApi;
    const declared = mockResponse ? undefined : findResponse(operation.definition, statusCode || status);
    const contentType = Object.entries(headers ?? {}).find(([name]) => name.toLowerCase() === "content-type")?.[1] as string | undefined;
    return declared ? withoutCycles(schemaOf(declared, contentType)) : operation.schemas.response;
  };
  const inlineResponseSchema = step.httpRequest.response?.schema;
  const openApiResponseSchema =
    step.httpRequest.openApi?.validateAgainstSchema === "response" ||
    step.httpRequest.openApi?.validateAgainstSchema === "both"
      ? openApiSchemaFor(response)
      : undefined;
  const responseSchema = inlineResponseSchema ?? openApiResponseSchema;
  if (responseSchema !== undefined) {
    const schemaName = inlineResponseSchema ? "response" : "OpenAPI";
    // A check, not a transform: useDefaults would fill a missing field before
    // `required` runs (a false PASS) and write defaults into the response.
    const { valid, errors, invalidSchema, unsupported } = checkSchema(responseSchema, response.data);
    result.outputs.responseSchemaValid = valid;
    specs.push({
      statement: `$$outputs.responseSchemaValid == true`,
      severity: "fail",
    });
    if (unsupported) {
      const fix = inlineResponseSchema
        ? "Remove it from `response.schema`."
        : "Set `openApi.validateAgainstSchema` to `request` or `none`.";
      descriptions.push(
        `Couldn't check the response against the ${schemaName} schema because it uses \`${unsupported}\`, which Doc Detective can't check. ${fix}`
      );
    } else if (invalidSchema) {
      const fix = inlineResponseSchema
        ? "Fix `response.schema`."
        : "Fix the response schema in the OpenAPI description.";
      descriptions.push(
        `Couldn't check the response against the ${schemaName} schema because the schema isn't valid JSON Schema: ${invalidSchema}. ${fix}`
      );
    } else if (valid) {
      descriptions.push(`Response data matched the ${schemaName} schema.`);
    } else {
      descriptions.push(
        `Response data didn't match the ${schemaName} schema. ${JSON.stringify(
          errors,
          null,
          2
        )}`
      );
    }
  }

  // (4) No unexpected fields. APPLICABLE only when allowAdditionalFields is
  // false. Structurally-complex check -> compute the boolean, EXPOSE it as
  // `outputs.noUnexpectedFields`, assert a trivial expression over it.
  if (!step.httpRequest.allowAdditionalFields) {
    // `response.body` normally defaults to `{}` via the response-default spread
    // above, but a step that explicitly sets `response.body` to undefined/null
    // (or a non-object) would let undefined reach objectExistsInObject, whose
    // `Object.keys(expected)` would throw. With no expected fields there are no
    // unexpected fields to flag, so treat that as a PASS (noUnexpectedFields =
    // true) — matching the prior outcome (FAIL only when there ARE unexpected
    // fields).
    const expectedBody = step.httpRequest.response?.body;
    // Honor allowAdditionalFields:false by reporting keys in the response that
    // the author didn't declare (#437 — the old subset check ignored extras).
    // An unset/empty ROOT body imposes no constraint (response.body defaults to
    // {}), so only a non-empty expected object is checked; nested {} still
    // rejects extras. Value mismatches stay the concern of the body-match check.
    const unexpectedKeys =
      expectedBody && typeof expectedBody === "object" && Object.keys(expectedBody).length > 0
        ? findUnexpectedKeys(expectedBody, response.data)
        : [];
    const noUnexpectedFields = unexpectedKeys.length === 0;
    result.outputs.noUnexpectedFields = noUnexpectedFields;
    specs.push({
      statement: `$$outputs.noUnexpectedFields == true`,
      severity: "fail",
    });
    if (!noUnexpectedFields) {
      descriptions.push(
        `Response contained unexpected fields: ${unexpectedKeys.join(", ")}.`
      );
    }
  }

  // (5) Response body type matches + body match. APPLICABLE only when
  // response.body is defined. Structurally-complex check -> compute a single
  // boolean (`bodyMatches`: true iff the type matches AND the existing
  // object-subset / string-equality comparison passes), EXPOSE it as
  // `outputs.bodyMatches`, assert a trivial expression over it.
  if (typeof step.httpRequest.response?.body !== "undefined") {
    let bodyMatches: boolean;
    // Check if response body is the same type
    if (
      typeof step.httpRequest.response.body !== typeof response.data ||
      (typeof step.httpRequest.response.body === "object" &&
        Array.isArray(step.httpRequest.response.body) !==
          Array.isArray(response.data))
    ) {
      bodyMatches = false;
      descriptions.push(
        `Expected response body type didn't match actual response body type.`
      );
    } else if (typeof step.httpRequest.response.body === "string") {
      // SANCTIONED (Phase 4a.2a): a matching string body used to `return result`
      // here, short-circuiting the response.headers check and `path` file save.
      // That early return was intentionally removed so those checks run too.
      bodyMatches = step.httpRequest.response.body === response.data;
      if (!bodyMatches) {
        descriptions.push(
          `Expected response body didn't match actual response body.`
        );
      }
    } else if (typeof step.httpRequest.response.body === "object") {
      const dataComparison = objectExistsInObject(
        step.httpRequest.response.body,
        response.data
      );
      bodyMatches = dataComparison.result.status === "PASS";
      if (bodyMatches) {
        descriptions.push(
          `Expected response body was present in actual response body.`
        );
      } else {
        descriptions.push(dataComparison.result.description);
      }
    } else {
      // Same primitive type but not string/object (number/boolean): the prior
      // type-match branch fell through without an explicit comparison, treating
      // it as a (vacuous) pass. Preserve that.
      bodyMatches = true;
    }
    result.outputs.bodyMatches = bodyMatches;
    specs.push({
      statement: `$$outputs.bodyMatches == true`,
      severity: "fail",
    });
  }

  // (6) Response headers subset. APPLICABLE only when response.headers is
  // non-empty. Structurally-complex check -> compute the boolean, EXPOSE it as
  // `outputs.headersMatch`, assert a trivial expression over it.
  if (
    typeof step.httpRequest.response?.headers !== "undefined" &&
    JSON.stringify(step.httpRequest.response?.headers) != "{}"
  ) {
    // Preprocess headers to lowercase
    const headers: any = {};
    Object.keys(step.httpRequest.response.headers).forEach((key: any) => {
      headers[key.toLowerCase()] = step.httpRequest.response.headers[key];
    });
    const responseHeaders: any = {};
    Object.keys(response.headers).forEach((key: any) => {
      responseHeaders[key.toLowerCase()] = response.headers[key];
    });
    const dataComparison = objectExistsInObject(headers, responseHeaders);
    const headersMatch = dataComparison.result.status === "PASS";
    result.outputs.headersMatch = headersMatch;
    specs.push({
      statement: `$$outputs.headersMatch == true`,
      severity: "fail",
    });
    if (headersMatch) {
      descriptions.push(
        `Expected response headers were present in actual response headers.`
      );
    } else {
      descriptions.push(dataComparison.result.description);
    }
  }

  // (7) Saved-file variation ≤ maxVariation. APPLICABLE only when path is set
  // AND an existing file is being compared against. Exceeding the tolerance is a
  // WARNING (not a FAIL). The file-write/overwrite side effects are preserved
  // exactly as before and run unconditionally whenever `path` is set; the
  // assertion is gated on there being a prior file (the "file didn't exist yet
  // -> write, NO variation assertion" path emits no spec). When applicable the
  // computed `fractionalDiff` is EXPOSED as `outputs.variation` and the spec is
  // `$$outputs.variation <= maxVariation` at WARNING severity.
  // A host without files keeps the response in memory and warns.
  const fs = host.files;
  if (step.httpRequest.path && !fs) {
    result.outputs.responseSaved = false;
    specs.push({ statement: `$$outputs.responseSaved == true`, severity: "warning" });
    descriptions.push(`Couldn't save the response to \`path\`: the ${host.name} host has no file system.`);
  } else if (step.httpRequest.path && fs) {
    const dir = fs.dirname(step.httpRequest.path);
    // If `dir` doesn't exist, create it
    if (!fs.exists(dir)) {
      fs.mkdirp(dir);
    }
    // Set filePath
    let filePath = step.httpRequest.path;
    log(config, "debug", `Saving output to file: ${filePath}`);
    // The file holds the masked body, and a comparison is masked against
    // masked (ADR 01178).
    const saved = JSON.stringify(maskDeep(response.data, { data: true }), null, 2);

    // Check if file already exists
    if (!fs.exists(filePath)) {
      // Doesn't exist, save output to file
      await fs.write(filePath, saved);
      descriptions.push(`Saved output to file.`);
    } else {
      if (step.httpRequest.overwrite == "false") {
        // File already exists
        descriptions.push(`Didn't save output. File already exists.`);
      }

      // Read existing file
      const existingFile = fs.read(filePath);

      // Calculate fractional diff between existing file content and command output content, not length
      const fractionalDiff = calculateFractionalDifference(
        existingFile,
        saved
      );
      log(config, "debug", `Fractional difference: ${fractionalDiff}`);

      // Expose the computed variation as the output the expression references,
      // and emit the WARNING-severity spec. The shared engine records WARNING
      // (not FAIL) when it evaluates false, matching prior behavior.
      result.outputs.variation = fractionalDiff;
      specs.push({
        statement: `$$outputs.variation <= ${step.httpRequest.maxVariation}`,
        severity: "warning",
      });

      // File side effects (write/overwrite) are unchanged from prior behavior.
      if (fractionalDiff > step.httpRequest.maxVariation) {
        if (step.httpRequest.overwrite == "aboveVariation") {
          // Overwrite file
          await fs.write(filePath, saved);
          descriptions.push(`Saved response to file.`);
        }
        descriptions.push(
          `The difference between the existing saved response and the new response (${fractionalDiff.toFixed(
            2
          )}) is greater than the max accepted variation (${
            step.httpRequest.maxVariation
          }).`
        );
      } else {
        if (step.httpRequest.overwrite == "true") {
          // Overwrite file
          await fs.write(filePath, saved);
          descriptions.push(`Saved response to file.`);
        }
      }
    }
  }

  // Evaluate the applicable specs through the shared engine against the current
  // step's outputs (response + the derived booleans/variation).
  const ctx = buildConditionContext({ outputs: result.outputs });
  const { assertions, status } = await evaluateImplicitAssertions(specs, ctx);
  result.assertions = assertions;
  result.status = status;
  result.description = descriptions.join(" ").trim();
  return result;
}

/**
 * Checks if a field exists at the specified path in an object.
 * Supports dot notation and array indices.
 *
 * @param {Object} obj - The object to search
 * @param {string} path - The field path (e.g., "user.profile.name" or "items[0].id")
 * @returns {boolean} - True if the field exists, false otherwise
 */
function fieldExistsAtPath(obj: any, path: string) {
  return valueAtPath(obj, path).found;
}

// The value at a `required`-style path: dot notation, and brackets for array
// indices. `found` is false when any segment is missing.
function valueAtPath(obj: any, path: string): { found: boolean; value?: any } {
  // Parse the path into segments
  // Handle both dot notation and array brackets
  const segments = path.match(/[^.[\]]+/g);

  if (!segments) {
    return { found: false };
  }

  let current = obj;

  // Traverse each segment
  for (const segment of segments) {
    // Treat as array index only if the segment is purely numeric (e.g., "0", "12")
    if (/^\d+$/.test(segment)) {
      const arrayIndex = parseInt(segment, 10);
      // Array access
      if (!Array.isArray(current) || current.length <= arrayIndex) {
        return { found: false };
      }
      current = current[arrayIndex];
    } else {
      // Object property access
      // An own field, set even to null; not an inherited member like `toString`.
      if (
        typeof current !== "object" ||
        current === null ||
        !Object.hasOwn(current, segment)
      ) {
        return { found: false };
      }
      current = current[segment];
    }
  }

  return { found: true, value: current };
}

// The check's text for a value: a string as is, anything else as indented JSON.
const asText = (value: any) => (typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "");

/**
 * Judge `response.semanticMatch` (ADR 01313) through the host: a string
 * against the whole body, or each path's value against its statement. The
 * check is FAIL if any entry fails, else WARNING if any is unsure, else
 * SKIPPED if the model couldn't run, else PASS.
 */
async function judgeSemanticMatch(semanticMatch: string | Record<string, string>, body: any, host: Host, config: any) {
  const byField = typeof semanticMatch === "object";
  const entries: [string | undefined, string][] = byField ? Object.entries(semanticMatch) : [[undefined, semanticMatch]];
  const results: Record<string, SemanticMatchResult> = {};
  const descriptions: string[] = [];
  // A skip's cause is the machine's, so later entries reuse it instead of
  // repeating a failed install or a server timeout. Not for empty text: the
  // host answers that `neutral` without a model (ADR 01312).
  let skipped: SemanticMatchResult | undefined;
  for (const [field, statement] of entries) {
    // Messages name the field, or the response body for the string form.
    const subject = field === undefined ? "the response body" : `\`${field}\``;
    const prefix = field === undefined ? "Couldn't match `semanticMatch`:" : `Couldn't match \`semanticMatch\` for \`${field}\`:`;
    const it = field === undefined ? "the response body" : "it";
    let outcome: SemanticMatchResult;
    const at = field === undefined ? { found: true, value: body } : valueAtPath(body, field);
    if (!at.found) {
      outcome = { failed: `the response has no \`${field}\`` };
    } else if (!host.semanticMatch) {
      outcome = { skipped: "this host can't run one" };
    } else if (skipped && asText(at.value) !== "") {
      outcome = skipped;
    } else {
      try {
        outcome = await host.semanticMatch({ statement, streams: [{ name: field ?? "body", text: asText(at.value) }], config });
      } catch (error: any) {
        // A bug, not a model or config problem: fail, and keep the detail in the debug log.
        log(config, "debug", `semanticMatch error: ${error?.stack ?? error}`);
        outcome = { failed: "an unexpected error stopped the check" };
      }
      if ("skipped" in outcome) skipped = outcome;
    }
    // An own property even for a `__proto__` path, which assignment would treat as the prototype.
    Object.defineProperty(results, field ?? "", { value: outcome, enumerable: true, writable: true, configurable: true });
    let line: string;
    if ("skipped" in outcome) line = `Skipped: couldn't run the decision model, because ${outcome.skipped}.`;
    else if ("failed" in outcome) line = `${prefix} ${outcome.failed}.`;
    else {
      const p = (option: "entailment" | "neutral" | "contradiction") => `${option} ${outcome.probabilities[option].toFixed(2)}`;
      line = {
        entailment: `${capitalize(subject)} entails \`semanticMatch\` (${p("entailment")}).`,
        contradiction: `${prefix} ${it} says the opposite (${p("contradiction")}).`,
        neutral: `${prefix} ${it} doesn't say it (${p("neutral")}).`,
        unsure: `Couldn't tell whether ${subject} entails \`semanticMatch\`: no verdict reached ${SEMANTIC_THRESHOLD} (${p("entailment")}).`,
      }[outcome.verdict];
    }
    if (!descriptions.includes(line)) descriptions.push(line);
  }
  const all = Object.values(results);
  const status = all.some((r) => "failed" in r || ("verdict" in r && (r.verdict === "contradiction" || r.verdict === "neutral")))
    ? "FAIL"
    : all.some((r) => "verdict" in r && r.verdict === "unsure")
      ? "WARNING"
      : all.some((r) => "skipped" in r)
        ? "SKIPPED"
        : "PASS";
  return { status, output: byField ? results : results[""], descriptions };
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function arrayExistsInArray(expected: any, actual: any): any {
  let status = "PASS";
  let description = "";
  if (!Array.isArray(actual)) {
    return { result: { status: "FAIL", description: `Expected an array, but the response had ${JSON.stringify(actual)}.` } };
  }
  for (let i = 0; i < expected.length; i++) {
    if (Array.isArray(expected[i])) {
      // Array
      //// Check if any arrays in actual
      // Gather info about array to make comparison
      let numExpectedArrays = 0;
      let numExpectedObjects = 0;
      expected[i].forEach((value: any) => {
        if (Array.isArray(value)) {
          numExpectedArrays++;
        } else if (typeof value === "object") {
          numExpectedObjects++;
        }
      });
      // Iterate through actual to find arrays that might match expected[i]
      let arrayMatches = 0;
      let arrayIndexMatches: any[] = [];
      actual.forEach((value: any) => {
        // Only an array can match an expected array.
        if (!Array.isArray(value)) return;
        let numActualArrays = 0;
        let numActualObjects = 0;
        value.forEach((item: any) => {
          if (Array.isArray(item)) {
            numActualArrays++;
          } else if (typeof item === "object") {
            numActualObjects++;
          }
        });
        if (
          numActualArrays >= numExpectedArrays &&
          numActualObjects >= numExpectedObjects &&
          value.length >= expected[i].length
        ) {
          arrayIndexMatches.push(value);
        }
      });
      // Loop through and test potential array matches
      arrayIndexMatches.forEach((array: any) => {
        const arrayMatchResult = arrayExistsInArray(expected[i], array);
        if (arrayMatchResult.result.status === "PASS") {
          arrayMatches++;
        }
      });
      if (!arrayMatches) {
        status = "FAIL";
        description =
          description +
          ` Array '${JSON.stringify(
            expected[i]
          )}' isn't present in expected array.`;
      }
    } else if (expected[i] !== null && typeof expected[i] === "object") {
      // Object
      //// Check if any objects in actual
      const keys = Object.keys(expected[i]);
      let objectMatches = 0;
      const objectKeyMatches = actual.filter(
        (value: any) =>
          // Is an object
          typeof value === "object" &&
          value !== null &&
          // Is not an array
          !Array.isArray(value) &&
          // Contains all the specified keys
          keys.every((key) => Object.hasOwn(value, key))
      );
      objectKeyMatches.forEach((object: any) => {
        const objectMatchResult = objectExistsInObject(expected[i], object);
        if (objectMatchResult.result.status === "PASS") {
          objectMatches++;
        }
      });
      if (!objectMatches) {
        status = "FAIL";
        description =
          description +
          ` Object ${JSON.stringify(
            expected[i]
          )} isn't present in expected array.`;
      }
    } else {
      // Anything else that isn't present
      if (!actual.includes(expected[i])) {
        status = "FAIL";
        description =
          description +
          ` Value '${expected[i]}' isn't present in expected array.`;
      }
    }
  }
  const result = { status, description };
  return { result };
}

// A host's error can quote the URL it read, with its credentials and query.
const redactUrls = (text: string) => text.replace(/https?:\/\/\S+?(?=[)\]>"'`.,;:]*(?:\s|$|https?:\/\/))/gi, (url) => redactUrlForOutput(url));

// An error's message when it already says what couldn't happen, or `prefix` with it.
function becauseOf(prefix: string, error: any): string {
  const message = redactUrls(String(error?.message ?? error)).replace(/([^.])$/, "$1.");
  return /^Couldn't /.test(message) ? message : `${prefix}: ${message}`;
}

// The step's body, with what it leaves out filled in from an example. Only two
// objects merge; any other body the step sets wins whole. An OpenAPI step has no
// default body, so a `{}` is its own. An example of `{}` means there isn't one,
// and one that's a bare number or boolean isn't used.
function withExample(body: any, example: any): any {
  if (!["object", "string"].includes(typeof example) || example === null || (isPlainObject(example) && !Object.keys(example).length)) return body;
  if (body == null) return example;
  return isPlainObject(body) && isPlainObject(example) ? { ...example, ...body } : body;
}

function isPlainObject(value: any): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Collects the dot-paths of keys present in `actual` but NOT declared in
 * `expected`, recursing into nested plain objects. Used to enforce
 * `allowAdditionalFields: false`: the response must not carry fields beyond
 * those the spec author declared in `response.body`. An empty array means "no
 * unexpected fields".
 *
 * Two arrays pair their items as the body-match check does (ADR 01304): by index
 * at the root, and by containment below it, where an expected item passes if any
 * item that matches it has no extras. An extra array item isn't a field. Any
 * other two values that aren't both plain objects have no key-set to compare,
 * so they contribute no extra keys. Value comparison and
 * type/shape matching are handled elsewhere (the body-match check); this
 * function is concerned solely with the presence of unexpected keys.
 *
 * NOTE: this does NOT special-case an empty `expected` object — an explicitly
 * declared nested `{}` means "this object must be empty", so any key in the
 * corresponding `actual` is reported as unexpected. The ROOT unset/empty body is
 * handled by the caller (`response.body` defaults to `{}`, which must impose no
 * constraint), not here.
 */
function findUnexpectedKeys(expected: any, actual: any, prefix = "", root = true): string[] {
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const extras = expected.flatMap((item, index) => {
      if (item === null || typeof item !== "object") return [];
      const matches = (value: any) =>
        (Array.isArray(item)
          ? arrayExistsInArray(item, value)
          : objectExistsInObject(item, value)
        ).result.status === "PASS";
      let first: string[] | undefined;
      for (let at = root ? index : 0; at < (root ? index + 1 : actual.length); at++) {
        if (!root && !matches(actual[at])) continue;
        const keys = findUnexpectedKeys(item, actual[at], `${prefix}[${at}]`, false);
        if (!keys.length) return [];
        first ??= keys;
      }
      return first ?? [];
    });
    return [...new Set(extras)];
  }
  if (!isPlainObject(expected) || !isPlainObject(actual)) {
    return [];
  }
  const extras: string[] = [];
  for (const key of Object.keys(actual)) {
    const p = prefix ? `${prefix}.${key}` : key;
    if (!Object.prototype.hasOwnProperty.call(expected, key)) {
      // `actual` has a key the author didn't declare -> unexpected field.
      extras.push(p);
    } else {
      // Recurse into nested objects and arrays to flag extras at any depth.
      extras.push(...findUnexpectedKeys(expected[key], actual[key], p, false));
    }
  }
  return extras;
}

function objectExistsInObject(expected: any, actual: any): any {
  let status = "PASS";
  let description = "";
  // The root compares two arrays by index here, so only the shape must agree.
  if (actual === null || typeof actual !== "object" || Array.isArray(actual) !== Array.isArray(expected)) {
    return { result: { status: "FAIL", description: `Expected ${Array.isArray(expected) ? "an array" : "an object"}, but the response had ${JSON.stringify(actual)}.` } };
  }
  Object.keys(expected).forEach((key) => {
    if (!Object.hasOwn(actual, key)) {
      // Key doesn't exist in actual
      description =
        description + `The '${key}' key didn't exist in returned JSON. `;
      status = "FAIL";
    } else if (expected[key] !== null && typeof expected[key] === "object") {
      if (Array.isArray(expected[key])) {
        // Punt to array comparison function
        const compResult = arrayExistsInArray(expected[key], actual[key]);
        if (compResult.result.status === "FAIL") status = "FAIL";
        if (compResult.result.description != "")
          description = description + " " + compResult.result.description;
      } else {
        // Nested object recursion
        const compResult = objectExistsInObject(expected[key], actual[key]);
        if (compResult.result.status === "FAIL") status = "FAIL";
        if (compResult.result.description != "")
          description = description + " " + compResult.result.description;
      }
    } else if (expected[key] !== actual[key]) {
      // Actual value doesn't match expected
      description =
        description +
        `The '${key}' key didn't match the expected value. Expected: '${expected[key]}'. Actual: '${actual[key]}'. `;
      status = "FAIL";
    }

    if (status === "FAIL") {
      description = description.trim();
    }
  });
  const result = { status, description };
  return { result };
}
