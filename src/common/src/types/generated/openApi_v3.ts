/* eslint-disable */
/**
 * Auto-generated from openApi_v3.schema.json
 * Do not edit manually
 */

/**
 * OpenAPI description and configuration.
 */
export type OpenApi = {
  [k: string]: unknown;
} & {
  /**
   * Name of the OpenAPI description, as defined in your configuration.
   */
  name?: string;
  /**
   * URL or local path to the OpenAPI description.
   */
  descriptionPath?: string;
  definition?: OpenAPIDefinition;
  /**
   * ID of the operation to use for the request.
   */
  operationId?: string;
  /**
   * Server to use for example requests. Only valid if `useExample` is `request` or `both`. If not specified but an example is used for the request, uses the first server the operation defines, then its path, then the OpenAPI description. Server variables take their defaults. A relative server joins the config's `origin`. Without an `origin`, it resolves against the URL the description loaded from.
   */
  server?: string;
  /**
   * Validates the request and/or response against the schema in the OpenAPI description. If the request or response doesn't match the schema, the step fails.
   */
  validateAgainstSchema?: "request" | "response" | "both" | "none";
  /**
   * If `true`, doesn't make the HTTP request, but instead uses the response example or schema from the OpenAPI description as the response data. Useful for writing tests before the API is built. If `statusCode` isn't specified, uses the first defined response code.
   */
  mockResponse?: boolean;
  /**
   * Response code to use for validation, examples, and status code checking. If the response code doesn't match, the step fails. An httpRequest's `statusCodes` adds more accepted codes.
   */
  statusCode?: number;
  /**
   * Uses the example from the OpenAPI description as the request and response data. If the request or response has multiple examples, specify `exampleKey`. If `statusCode` isn't specified, uses the first defined response code. An httpRequest's `request.body`, `request.parameters`, and `request.headers` override portions of request examples when specified. Its `response.body` and `response.headers` override portions of response examples when specified.
   */
  useExample?: "request" | "response" | "both" | "none";
  /**
   * Key of the example to use from the `examples` property in the OpenAPI description. If an `examples` key isn't specified or isn't available for a given parameter or object, the `example` property value is used.
   */
  exampleKey?: string;
  headers?: OpenAPIRequestHeaders;
};
/**
 * Request headers to add to requests: an object with string values, or a string with one `Name: value` header per line. For example, to set `Authorization` headers for all requests from the specified OpenAPI document. If specified in both a config and a step, the step value overrides the config value. An httpRequest's `request.headers` override these headers by name.
 */
export type OpenAPIRequestHeaders = RequestHeadersObject | RequestHeadersString;
export type RequestHeadersString = string;

/**
 * OpenAPI definition object loaded from the `descriptionPath`. This is a resolved version of the OpenAPI description and should not be user-defined.
 */
export interface OpenAPIDefinition {
  [k: string]: unknown;
}
export interface RequestHeadersObject {
  [k: string]: string;
}
