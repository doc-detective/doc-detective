/* eslint-disable */
/**
 * Auto-generated from config_v3.schema.json
 * Do not edit manually
 */

/**
 * Load environment variables from the specified `.env` file.
 */
export type LoadVariables = string;
export type DeviceByName = string;
export type FileTypePredefined = "markdown" | "asciidoc" | "html" | "dita" | "rst" | "gherkin";
export type FileTypeCustom = (
  | {
      [k: string]: unknown;
    }
  | {
      [k: string]: unknown;
    }
) & {
  /**
   * Name of the file type.
   */
  name?: string;
  /**
   * Base template to extend. A file whose extension no parser handles is parsed as this format.
   */
  extends?: "markdown" | "asciidoc" | "html" | "dita" | "rst" | "gherkin";
  /**
   * File extensions to use with type.
   */
  extensions?: string | [string, ...string[]];
  inlineStatements?: InlineStatementDefinition;
  /**
   * Markup definitions for the file type.
   */
  markup?: MarkupDefinition[];
  /**
   * Regular expressions that match include directives for this file type. Capture group 1 is the path of the file to include, and the whole file is included. With `extends`, these add to the base type's built-in include syntax.
   */
  includeStatements?: string | [string, ...string[]];
};
/**
 * Nodes of one selector kind to read as statements.
 */
export type StatementContainer = (
  | {
      codeBlock?: never;
      link?: never;
      image?: never;
      strong?: never;
      emphasis?: never;
      text?: never;
      element?: never;
      [k: string]: unknown;
    }
  | {
      comment?: never;
      link?: never;
      image?: never;
      strong?: never;
      emphasis?: never;
      text?: never;
      element?: never;
      [k: string]: unknown;
    }
  | {
      comment?: never;
      codeBlock?: never;
      image?: never;
      strong?: never;
      emphasis?: never;
      text?: never;
      element?: never;
      [k: string]: unknown;
    }
  | {
      comment?: never;
      codeBlock?: never;
      link?: never;
      strong?: never;
      emphasis?: never;
      text?: never;
      element?: never;
      [k: string]: unknown;
    }
  | {
      comment?: never;
      codeBlock?: never;
      link?: never;
      image?: never;
      emphasis?: never;
      text?: never;
      element?: never;
      [k: string]: unknown;
    }
  | {
      comment?: never;
      codeBlock?: never;
      link?: never;
      image?: never;
      strong?: never;
      text?: never;
      element?: never;
      [k: string]: unknown;
    }
  | {
      comment?: never;
      codeBlock?: never;
      link?: never;
      image?: never;
      strong?: never;
      emphasis?: never;
      element?: never;
      [k: string]: unknown;
    }
  | {
      comment?: never;
      codeBlock?: never;
      link?: never;
      image?: never;
      strong?: never;
      emphasis?: never;
      text?: never;
      [k: string]: unknown;
    }
) & {
  /**
   * Selects comments.
   */
  comment?: {
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects code blocks. A string selects one language.
   */
  codeBlock?:
    | string
    | {
        /**
         * Languages to select, matched exactly. `""` selects code blocks with no language.
         *
         * @minItems 1
         */
        language?: [string, ...string[]];
        /**
         * The text after the language must not match this pattern.
         */
        metaExcludes?: string;
        /**
         * The node's main text must not match this pattern.
         */
        excludes?: string;
      };
  /**
   * Selects links.
   */
  link?: {
    /**
     * The link's destination must match this pattern.
     */
    url?: string;
    /**
     * Attributes the node must have, by name. A pattern must match the attribute's value, and `true` only requires the attribute.
     */
    attributes?: {
      [k: string]: true | string;
    };
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects images.
   */
  image?: {
    /**
     * The image's source must match this pattern.
     */
    src?: string;
    /**
     * Attributes the node must have, by name. A pattern must match the attribute's value, and `true` only requires the attribute.
     */
    attributes?: {
      [k: string]: true | string;
    };
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects bold text.
   */
  strong?: {
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects italic text.
   */
  emphasis?: {
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects runs of prose, outside code, links, and formatting.
   */
  text?: {
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects elements, such as HTML tags, XML elements, and JSX components. A string selects one tag.
   */
  element?:
    | string
    | {
        /**
         * Tag names to select, matched exactly.
         *
         * @minItems 1
         */
        tag?: [string, ...string[]];
        /**
         * Attributes the node must have, by name. A pattern must match the attribute's value, and `true` only requires the attribute.
         */
        attributes?: {
          [k: string]: true | string;
        };
        /**
         * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
         */
        precededBy?: string;
        /**
         * The node's main text must not match this pattern.
         */
        excludes?: string;
      };
  /**
   * Field that holds the statement text. Defaults to the node's main text.
   */
  value?: string;
  /**
   * Regular expressions to run on the statement text. The first group of the first match becomes the statement, else the whole match. A node that doesn't match isn't a statement.
   */
  regex?: string | [string, ...string[]];
};
/**
 * Detects steps from a file. Use `regex` to match the file's raw text, one selector kind to match parsed nodes, or a kind with `regex` to match inside the selected nodes.
 */
export type MarkupDefinition = (
  | {
      comment?: never;
      codeBlock?: never;
      link?: never;
      image?: never;
      strong?: never;
      emphasis?: never;
      text?: never;
      element?: never;
      captures?: never;
      [k: string]: unknown;
    }
  | (
      | {
          codeBlock?: never;
          link?: never;
          image?: never;
          strong?: never;
          emphasis?: never;
          text?: never;
          element?: never;
          [k: string]: unknown;
        }
      | {
          comment?: never;
          link?: never;
          image?: never;
          strong?: never;
          emphasis?: never;
          text?: never;
          element?: never;
          [k: string]: unknown;
        }
      | {
          comment?: never;
          codeBlock?: never;
          image?: never;
          strong?: never;
          emphasis?: never;
          text?: never;
          element?: never;
          [k: string]: unknown;
        }
      | {
          comment?: never;
          codeBlock?: never;
          link?: never;
          strong?: never;
          emphasis?: never;
          text?: never;
          element?: never;
          [k: string]: unknown;
        }
      | {
          comment?: never;
          codeBlock?: never;
          link?: never;
          image?: never;
          emphasis?: never;
          text?: never;
          element?: never;
          [k: string]: unknown;
        }
      | {
          comment?: never;
          codeBlock?: never;
          link?: never;
          image?: never;
          strong?: never;
          text?: never;
          element?: never;
          [k: string]: unknown;
        }
      | {
          comment?: never;
          codeBlock?: never;
          link?: never;
          image?: never;
          strong?: never;
          emphasis?: never;
          element?: never;
          [k: string]: unknown;
        }
      | {
          comment?: never;
          codeBlock?: never;
          link?: never;
          image?: never;
          strong?: never;
          emphasis?: never;
          text?: never;
          [k: string]: unknown;
        }
    )
) & {
  /**
   * Name of the markup definition
   */
  name?: string;
  /**
   * Regular expressions to match. Alone, they run on the file's raw text. With a selector kind, they run on each selected node's main text, and each occurrence is a match. A node's main text is its `content`, else its `text`, else its `alt`.
   */
  regex?: string | [string, ...string[]];
  /**
   * Selects comments.
   */
  comment?: {
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects code blocks. A string selects one language.
   */
  codeBlock?:
    | string
    | {
        /**
         * Languages to select, matched exactly. `""` selects code blocks with no language.
         *
         * @minItems 1
         */
        language?: [string, ...string[]];
        /**
         * The text after the language must not match this pattern.
         */
        metaExcludes?: string;
        /**
         * The node's main text must not match this pattern.
         */
        excludes?: string;
      };
  /**
   * Selects links.
   */
  link?: {
    /**
     * The link's destination must match this pattern.
     */
    url?: string;
    /**
     * Attributes the node must have, by name. A pattern must match the attribute's value, and `true` only requires the attribute.
     */
    attributes?: {
      [k: string]: true | string;
    };
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects images.
   */
  image?: {
    /**
     * The image's source must match this pattern.
     */
    src?: string;
    /**
     * Attributes the node must have, by name. A pattern must match the attribute's value, and `true` only requires the attribute.
     */
    attributes?: {
      [k: string]: true | string;
    };
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects bold text.
   */
  strong?: {
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects italic text.
   */
  emphasis?: {
    /**
     * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
     */
    precededBy?: string;
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects runs of prose, outside code, links, and formatting.
   */
  text?: {
    /**
     * The node's main text must not match this pattern.
     */
    excludes?: string;
  };
  /**
   * Selects elements, such as HTML tags, XML elements, and JSX components. A string selects one tag.
   */
  element?:
    | string
    | {
        /**
         * Tag names to select, matched exactly.
         *
         * @minItems 1
         */
        tag?: [string, ...string[]];
        /**
         * Attributes the node must have, by name. A pattern must match the attribute's value, and `true` only requires the attribute.
         */
        attributes?: {
          [k: string]: true | string;
        };
        /**
         * The source between the start of the enclosing block and the node must match this pattern. Anchor it with `$` to match the text right before the node. Its groups are available as `precededBy.<n>` captures.
         */
        precededBy?: string;
        /**
         * The node's main text must not match this pattern.
         */
        excludes?: string;
      };
  /**
   * Fields of each match to use as `$1`, `$2`, and so on, in order. Without it, a selector definition uses its `regex` groups, else the node's main text. A `match.<n>` field needs `regex` on the same definition.
   *
   * @minItems 1
   *
   * Items: A field of a match: `content`, `text`, `language`, `meta`, `url`, `title`, `src`, `alt`, `tag`, `attributes.<name>`, `match.<n>` for a group of the definition's `regex`, or `precededBy.<n>` for a group of `precededBy`. A field the node doesn't have is an empty string. A `regex` group that didn't take part leaves out the action field that uses it.
   */
  captures?: [string, ...string[]];
  /**
   * If `true`, all matches are combined into a single string.
   */
  batchMatches?: boolean;
  /**
   * Actions to perform when the markup type is detected. An action name uses `$1` as its value. An object is a step template: `$1`, `$2`, and so on are replaced, and the result is checked as a step when it's detected. A step that isn't valid is skipped with a warning.
   */
  actions?:
    | (
        | "annotate"
        | "checkLink"
        | "click"
        | "find"
        | "goTo"
        | "httpRequest"
        | "loadCookie"
        | "loadVariables"
        | "record"
        | "runCode"
        | "runShell"
        | "saveCookie"
        | "screenshot"
        | "stopRecord"
        | "type"
        | "wait"
      )
    | (
        | (
            | "annotate"
            | "checkLink"
            | "click"
            | "find"
            | "goTo"
            | "httpRequest"
            | "loadCookie"
            | "loadVariables"
            | "record"
            | "runCode"
            | "runShell"
            | "saveCookie"
            | "screenshot"
            | "stopRecord"
            | "type"
            | "wait"
          )
        | {
            [k: string]: unknown;
          }
      )[];
};
/**
 * Perform a native shell command.
 */
export type RunShell = RunShellCommandSimple | RunShellCommandDetailed;
/**
 * Command to perform in the default shell (`bash` on every platform, unless the config-level `shell` setting changes it).
 */
export type RunShellCommandSimple = string;
/**
 * Name of the surface. A browser engine keyword (chrome|firefox|safari|webkit) targets that browser; any other string names a background process. To target a browser window or tab, use the object form ({ "browser": …, "window": …, "tab": … }) — a plain string is never a window/tab name.
 */
export type SurfaceByName = string;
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
export type HerettoCMSIntegration = {
  [k: string]: unknown;
} & {
  /**
   * Path to a file holding the API token, used in place of `apiToken`. This keeps the token out of config files and the environment.
   */
  apiTokenFile?: string;
  /**
   * Unique identifier for this Heretto integration. Used in logs and results.
   */
  name: string;
  /**
   * The organization subdomain used to access Heretto CCMS (e.g., 'thunderbird' for thunderbird.heretto.com).
   */
  organizationId: string;
  /**
   * Heretto CCMS username (email address) for API authentication.
   */
  username: string;
  /**
   * API token generated in Heretto CCMS for authentication. See https://help.heretto.com/en/heretto-ccms/api/ccms-api-authentication/basic-authentication#ariaid-title3
   */
  apiToken?: string;
  /**
   * Name of the scenario to build and test.
   */
  scenarioName?: string;
  /**
   * Local path where Heretto content was downloaded. Set automatically during processing.
   */
  outputPath?: string;
  /**
   * If `true`, uploads changed screenshots and other media files back to Heretto CMS after test execution.
   */
  uploadOnChange?: boolean;
  /**
   * Mapping of Heretto file paths to their UUIDs and metadata. Set automatically during content loading by fetching ditamap resource dependencies.
   */
  resourceDependencies?: {
    [k: string]: {
      /**
       * The UUID of the file in Heretto.
       */
      uuid?: string;
      /**
       * The full xmldb path of the file in Heretto.
       */
      fullPath?: string;
      /**
       * The file name.
       */
      name?: string;
      /**
       * The UUID of the parent folder in Heretto.
       */
      parentFolderId?: string;
      [k: string]: unknown;
    };
  };
};
/**
 * Configuration for Heretto CMS integrations. Each entry specifies a Heretto instance and a scenario to build and test.
 */
export type HerettoCMSIntegrations = HerettoCMSIntegration[];
/**
 * Which voice speaks: `heart` (the default) or `michael`. Both are American English.
 */
export type Voice = "heart" | "michael";
/**
 * Which voice speaks: `heart` (the default) or `michael`. Both are American English.
 */
export type Voice1 = "heart" | "michael";
/**
 * Path to a JSON file of entries. In the config, a relative path resolves against the config file; on `record`, against the spec file.
 */
export type PronunciationFile = string;
/**
 * Ordinary words that sound right, such as `cube control` for `kubectl`.
 */
export type Respelling = string;

/**
 * Configuration options for Doc Detective operations.
 */
export interface Config {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * Identifier for the configuration.
   */
  configId?: string;
  /**
   * Path to the configuration file.
   */
  configPath?: string;
  /**
   * Path(s) to test specifications and documentation source files. May be paths to specific files or to directories to scan for files. An entry can be a glob pattern, such as `docs/** /*.md`.
   */
  input?: string | [string, ...string[]];
  /**
   * Path of the JSON results file. It's overwritten on each run. A folder isn't valid here: use `outputDir`.
   */
  output?: string;
  /**
   * Path of the folder that holds the run folder and the html, junit, markdown, and cucumber reports.
   */
  outputDir?: string;
  /**
   * The earlier run's results to compare this run's with, so each failing context reads as new or already failing, and each passing context that failed before reads as fixed. `previous` compares with the newest other run folder under `<outputDir>/.doc-detective/runs/` that holds `testResults.json`. A path names a results JSON file, or a folder that holds `testResults.json`. `false` turns comparison off. Contexts match by spec ID, test ID, and context ID, and only between runs of the same Doc Detective major version. Defaults to `previous`.
   */
  compareTo?: false | string;
  /**
   * Reporters to use when emitting test results: `terminal`, `json`, `html`, `runFolder`, `junit` (JUnit XML for CI test-summary widgets, written as `junit.xml` in the output directory), `markdown` (a run summary for CI job summaries and merge request comments, written as `doc-detective-summary.md` in the output directory), and `cucumber` (Cucumber JSON for test-management tools such as Xray and Allure, written as `cucumber.json` in the output directory). The `runFolder` reporter (on by default) archives each run's results as `<outputDir>/.doc-detective/runs/<runId>/testResults.json`, beside any screenshots the run captured, in addition to the flat output the `json` reporter writes. Reporters are a CLI feature: the JavaScript API's `runTests()` returns results and ignores this setting.
   */
  reporters?: ("terminal" | "json" | "html" | "runFolder" | "junit" | "markdown" | "cucumber")[];
  /**
   * Regex patterns (case-insensitive) applied to each spec's `specId`. If set, only specs whose `specId` matches at least one pattern are run. Equivalent to `--spec` on the CLI. Each entry must contain at least one non-whitespace character.
   */
  specFilter?: string[];
  /**
   * Runs only the specs affected by files changed since a git base. `true` finds the base: the pull request's target branch in GitHub Actions or GitLab, else the remote's default branch. With no default branch to find (`origin/HEAD` unset), the base is `HEAD`, so only uncommitted changes count. A string names the base, like `origin/main`. A spec is affected when a file it reads changed, or when its page cites source lines that changed. `false` turns it off.
   */
  changed?: (true | false) | string;
  /**
   * Runs only the specs affected by these files, as if they had changed. Paths are relative to the working directory. `true` finds the changed files as `changed: true` does. Combines with `changed`.
   */
  related?: true | [string, ...string[]];
  /**
   * Runs one slice of the specs, as `<index>/<total>`, for splitting a run across machines. Specs are sorted by `specId` and dealt out in turn, so each shard runs a different slice and all shards together run every spec once. `beforeAll` and `afterAll` run on every shard that gets specs. A shard that gets none runs neither. Join the shards' results into one with `doc-detective merge`, which fails when a shard is missing.
   */
  shard?: string;
  /**
   * Regex patterns (case-insensitive) applied to each test's `testId`. If set, only tests whose `testId` matches at least one pattern are run. Equivalent to `--test` on the CLI. Each entry must contain at least one non-whitespace character.
   */
  testFilter?: string[];
  /**
   * Glob patterns for files and folders to leave out of `input`, `beforeAll`, and `afterAll`, even when they're listed directly. Patterns resolve like other paths in the config, per `relativePathBase`. An ignored folder isn't searched. `node_modules` and `.doc-detective` folders are always left out.
   */
  ignore?: string[];
  /**
   * If `true`, searches the `input`, `beforeAll`, and `afterAll` folders recursively for test specifications and source files.
   */
  recursive?: boolean;
  /**
   * Whether paths should be interpreted as relative to the current working directory (`cwd`) or to the file in which they're specified (`file`).
   */
  relativePathBase?: "cwd" | "file";
  loadVariables?: LoadVariables;
  /**
   * Environment variables whose values Doc Detective shows in output. By default, Doc Detective masks the value of every variable a run substitutes or loads, and of any variable whose name contains TOKEN, SECRET, PASSWORD, API_KEY, PRIVATE_KEY, or CREDENTIAL, as `***NAME***`. A name listed on the config, any spec, or any test is public for the whole run. `*` matches any characters, so `["*"]` turns masking off.
   */
  publicVariables?: string[];
  /**
   * Default protocol and domain to use for relative URLs.
   */
  origin?: string;
  /**
   * Query parameters to append to URLs resolved against `origin`. Values support environment variable substitution via `$VAR` syntax. Step-level `params` on `goTo` / `checkLink` are merged on top of these, with step keys winning on collision. WARNING: values are embedded in request URLs and appear verbatim in test results, logs, and reports — avoid putting long-lived secrets here.
   */
  originParams?: {
    [k: string]: string;
  };
  /**
   * Path(s) to test specifications to perform before those specified by `input`. Useful for setting up testing environments. An entry can be a glob pattern.
   */
  beforeAll?: string | string[];
  /**
   * @deprecated
   * Deprecated: use `beforeAll`.
   */
  beforeAny?: string | string[];
  /**
   * Path(s) to test specifications to perform after those specified by `input`. Useful for cleaning up testing environments. An entry can be a glob pattern.
   */
  afterAll?: string | string[];
  /**
   * Whether or not to detect steps in input files based on defined markup.
   */
  detectSteps?: boolean;
  /**
   * Whether or not to run potentially unsafe steps, such as those that might modify files or system state.
   */
  allowUnsafeSteps?: boolean;
  /**
   * If `true`, detection replaces each include directive in a documentation source with the included file's content before it looks for tests, and a file that another input includes runs only as part of that input.
   */
  resolveIncludes?: boolean;
  /**
   * If `true`, processes DITA maps and includes generated files as inputs.
   */
  processDitaMaps?: boolean;
  /**
   * Amount of detail to output when performing an operation.
   */
  logLevel?: "silent" | "error" | "warning" | "info" | "debug";
  /**
   * Contexts to run the test in. Overrides contexts defined at the config and spec levels.
   */
  runOn?: Context[];
  /**
   * Configuration for file types and their markup detection.
   */
  fileTypes?: [
    FileTypePredefined | FileTypeCustom | FileTypeExecutable,
    ...(FileTypePredefined | FileTypeCustom | FileTypeExecutable)[],
  ];
  integrations?: IntegrationsOptions;
  telemetry?: TelemetryOptions;
  hints?: HintsOptions;
  verification?: VerificationOptions;
  /**
   * Number of concurrent test runners. `true` or `"auto"` uses one runner per CPU core, up to 4. Equivalent to `--concurrent-runners` on the CLI.
   */
  concurrentRunners?: (number | boolean) | "auto";
  environment?: EnvironmentDetails;
  /**
   * @deprecated
   * Deprecated and ignored. Previously reserved for an interactive step-through debugger that was never implemented. Existing configs still validate, but setting it prints a warning on stderr. Remove it. To step through a test, run `doc-detective inspect`. For diagnostics, run `doc-detective debug` or set the `DOC_DETECTIVE_DEBUG` environment variable.
   */
  debug?: boolean | "stepThrough";
  /**
   * If `true`, fully resolve tests (file/env config merge, schema validation, file detection, inline-test extraction) and emit the resolved test plan as JSON, but do not execute any steps. Equivalent to `--dry-run` on the CLI.
   */
  dryRun?: boolean;
  /**
   * Defaults to `true`. Captures a screenshot after every step that drives a browser, native app, or device, headless included, unless the step defines its own `screenshot`. Doc Detective saves images in the per-run artifact directory (`<outputDir>/.doc-detective/runs/<runId>/`) under the nested resource tree, with each image named by the step's order, action, and ID (for example, `specs/<specId>/tests/<testId>/contexts/<contextId>/screenshots/01-goTo-s4f2a91c.png`), so the same step lands on the same relative path in every run's folder for run-over-run comparison. While this is on, the `runFolder` reporter runs even if `reporters` leaves it out. Set `false` to turn it off. Specs and tests can override this value with their own `autoScreenshot` fields (test level wins over spec level, which wins over config level). Equivalent to `--auto-screenshot` and `--no-auto-screenshot` on the CLI.
   */
  autoScreenshot?: boolean;
  annotationDefaults?: AnnotationDefaults;
  /**
   * Defaults to `true`, and to `false` in CI (when the `CI` environment variable is non-empty). Records a video of every context that drives a browser, native app, or device: headless Chrome with the `browser` engine, which captures its tab; headed browsers and desktop apps with the `ffmpeg` engine; and Android and iOS devices on the device. Headless Firefox runs headed so it can be recorded, when the host can capture the screen. The recording wraps the whole context, alongside any explicit `record` steps; in headless Chrome, an explicit `record` step replaces it, and on macOS so does an explicit `record` step that uses the `ffmpeg` engine. Left unset outside CI, a context the host can't record isn't recorded, and a recording that can't start is SKIPPED. `true` is strict: a recording the host can't make is SKIPPED, and one that fails to start fails. Videos are saved in the per-run artifact directory (`<outputDir>/.doc-detective/runs/<runId>/`) under the nested resource tree (for example, `specs/<specId>/tests/<testId>/contexts/<contextId>/recordings/<contextId>.mp4`), so the same context lands on the same relative path in every run's folder for run-over-run comparison. While this is on, the `runFolder` reporter runs even if `reporters` leaves it out. Set `false` to turn it off. Specs and tests can override this value with their own `autoRecord` fields (test level wins over spec level, which wins over config level). Equivalent to `--auto-record` and `--no-auto-record` on the CLI.
   */
  autoRecord?: boolean;
  /**
   * Default voiceover settings for every `record` step with `voiceover` in the run: a voice name, such as `"michael"`, or an object. A `record` step's own `voiceover` overrides these field by field. Setting this alone narrates nothing: a recording speaks only when its `record` step sets `voiceover`.
   */
  voiceover?: Voice | Voiceover;
  /**
   * If `true` (default), the CLI checks for a newer published `doc-detective` on startup and self-updates before running tests. Updates happen for global (`npm i -g`) and `npx` installs only — local installs (where `doc-detective` is a project dep) get an informational message instead, since auto-updating would mutate the user's lockfile. CI environments and the `DOC_DETECTIVE_SKIP_AUTO_UPDATE=1` env var also skip the check. Set to `false` to pin to the installed version. Equivalent to `--no-auto-update` on the CLI.
   */
  autoUpdate?: boolean;
  /**
   * If `true`, the CLI exits `1` when any spec's result is `FAIL`, and `2` when nothing valid was tested. If `false`, those outcomes exit `0`. It also decides what an invalid spec does, in the CLI and in `runTests()`. If `true`, nothing runs. If `false`, the invalid spec is skipped with a warning, and the rest run. Usage errors, invalid config, and crashes always exit `2`. `WARNING` and `SKIPPED` results never fail a run.
   */
  exitOnFail?: boolean;
  /**
   * Which failures make the CLI exit `1`. `any`: any failed spec exits `1`. `new`: the run exits `1` only when a failure is new since the run it was compared with (see `compareTo`). With no comparison, every failure counts as new. `exitOnFail: false` still wins. The report lists every failure either way.
   */
  failOn?: "any" | "new";
  /**
   * Default shell for `runShell` steps (and `runCode`'s shell-based execution). `runShell` steps can override this value with their own `shell` field. `cmd` and `powershell` are only supported on Windows. On Windows, `bash` resolves to Git Bash, which Doc Detective installs automatically if it isn't present.
   */
  shell?: "bash" | "cmd" | "powershell";
  /**
   * Where `runCode` gets a language's toolchain, such as Go or a JDK. `auto` uses the one on `PATH`, and when it's missing or too old, uses Doc Detective's copy, downloading it into the cache the first time. `installed` uses only what's on `PATH` and never downloads. `managed` ignores `PATH` and always uses Doc Detective's copy, so every machine runs the same version. `bash`, and languages from `codeLanguages` without `tools`, still come from the machine. Unless this is `installed`, a missing `requires` command that a Doc Detective toolchain provides is downloaded too.
   */
  codeToolchains?: "auto" | "installed" | "managed";
  /**
   * Languages `runCode` can run, by name. A key that's a built-in language's name changes how that language runs. Any other key adds a language, and needs `file` and `run`.
   */
  codeLanguages?: {
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    bash?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    c?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    cpp?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    csharp?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    go?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    java?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    javascript?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    kotlin?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    php?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    powershell?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    python?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    ruby?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    rust?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    /**
     * How `runCode` runs a language. In `compile` and `run`, `{file}` is the code's file, `{dir}` is its temporary folder, and `{output}` is where to write a program, with `.exe` on Windows. Each is an absolute path, quoted when needed. The commands run in `bash`, Git Bash on Windows.
     */
    typescript?: {
      /**
       * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
       */
      file?: string;
      /**
       * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
       */
      run?: string;
      /**
       * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
       */
      compile?: string;
      /**
       * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
       *
       * @minItems 1
       */
      tools?: [string, ...string[]];
    };
    [k: string]:
      | ({
          /**
           * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
           */
          file?: string;
          /**
           * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
           */
          run?: string;
          /**
           * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
           */
          compile?: string;
          /**
           * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
           *
           * @minItems 1
           */
          tools?: [string, ...string[]];
        } & {
          [k: string]: unknown;
        })
      | {
          /**
           * File name to save the code under, with its extension and no folder, like `main.lua`. Letters, digits, `.`, `_`, `-`, and `+` only.
           */
          file?: string;
          /**
           * Command that runs the code. The step's `args` follow it. On a built-in language, it replaces the built-in's compile command too.
           */
          run?: string;
          /**
           * Command to run before `run`. If it returns a non-zero exit code, the step fails and `run` doesn't run.
           */
          compile?: string;
          /**
           * Tools Doc Detective installs with mise for this language, as `name@version`, like `lua@5.4`. They go first on `PATH` for the language's steps, ahead of any other version. Ignored when `codeToolchains` is `installed`.
           *
           * @minItems 1
           */
          tools?: [string, ...string[]];
        }
      | undefined;
  };
  /**
   * Directory for lazy-installed runtime assets (heavy npm packages, browser binaries, ffmpeg). Defaults to `$XDG_CACHE_HOME/doc-detective` (`%LOCALAPPDATA%\doc-detective` on Windows), or `~/.cache/doc-detective`. An existing `~/.doc-detective` keeps being used. A relative path resolves against the config file. `DOC_DETECTIVE_CACHE_DIR` and `--cache-dir` override it, in that order.
   */
  cacheDir?: string;
  /**
   * Controls whether a context whose browser cannot start a driver session falls back to another available browser instead of being skipped. Drivers are validated by execution (not just presence) so a present-but-broken driver — for example a partially downloaded geckodriver — no longer silently skips Firefox coverage. `auto` (default): fall back to any other available browser for both auto-selected and explicitly requested browsers; a fallback away from an explicitly requested browser reports the context as `WARNING` rather than `PASS`. `explicit`: fall back only when the browser was auto-selected; an explicitly requested browser whose driver is broken is skipped with a diagnostic reason. `off`: never fall back across browsers (driver validation and diagnostic skip reasons still apply). Equivalent to `--browser-fallback` on the CLI.
   */
  browserFallback?: "auto" | "explicit" | "off";
  /**
   * Sets `overwrite` for every `screenshot` step in the run, including automatic screenshots that compare against a reference. It replaces each step's own `overwrite`. `true` replaces every reference with the new capture. `false` never replaces a reference. `aboveVariation` replaces a reference only when the capture differs from it by more than `maxVariation`, or `maxDiffPixels` when set. Unset, each step uses its own `overwrite`. Equivalent to `--overwrite-screenshots` on the CLI.
   */
  overwriteScreenshots?: "true" | "false" | "aboveVariation";
  /**
   * How many times to re-run a whole test context on a fresh session when the session it was running against turns out to be unusable — an early step (like `goTo`) passes, then a later step fails because the session or page is gone. After any failing context, an active probe checks the session and retries only when it finds one of three unambiguous signs: the session is dead (WebDriver `ECONNREFUSED` / `invalid session id`), it is alive but sitting on a browser crash or error page (`chrome-error:`, `about:neterror`), or it is alive but never left its initial blank document, meaning the context never actually got started. A page a test could legitimately be on is never treated as a retry signal, so a real assertion failure (the session is alive, the page loaded, the element genuinely isn't there) always fails and is never retried. Defaults to `1`; set to `0` to disable and keep the exact single-attempt behavior. Contexts can override this with their own `retries` field. This is distinct from a step's `retry` route, which re-runs a single step on the *same* session — `retries` re-runs the *whole context* on a *new* session. That route's `retry.limit` sets its count, and the step's `attempts` result field reports how many times it ran. Capped at `10` to prevent a runaway retry storm from a misconfiguration.
   */
  retries?: number;
}
/**
 * A context in which to perform tests. If no contexts are specified but a context is required by one or more tests, Doc Detective attempts to identify a supported context in the current environment and run tests against it. For example, if a browser isn't specified but is required by steps in the test, Doc Detective will search for and use a supported browser available in the current environment.
 */
export interface Context {
  /**
   * JSON Schema URL for editor support. Doc Detective ignores it.
   */
  $schema?: string;
  /**
   * Unique identifier for the context.
   */
  contextId?: string;
  /**
   * Platforms to run tests on.
   */
  platforms?: ("linux" | "mac" | "windows" | "android" | "ios") | ("linux" | "mac" | "windows" | "android" | "ios")[];
  /**
   * Browsers to run tests on. On a mobile (`android`/`ios`) platform entry, the browser runs on the managed device: `chrome` on Android, `safari` on iOS (other combinations skip the context), and it fills in automatically when omitted. Device browsers don't take desktop display config: authored `window`/`viewport` dimensions and `headless: false` are rejected on mobile entries (the device owns its display — control it via the device descriptor's `headless`/`deviceType`); `headless: true` matches this schema's default and is ignored.
   */
  browsers?:
    | ("chrome" | "firefox" | "safari" | "webkit")
    | Browser
    | (("chrome" | "firefox" | "safari" | "webkit") | Browser1)[];
  /**
   * Per-context override for the config-level [`browserFallback`](config) policy that governs whether a context whose browser can't start a driver session falls back to another available browser. Accepts the same values — `auto`, `explicit`, `off` — and, when set, takes precedence over the config-level value for the contexts this entry expands into. Omit it to inherit the config-level policy (which itself defaults to `auto`).
   */
  browserFallback?: "auto" | "explicit" | "off";
  /**
   * Per-context override for the config-level [`retries`](config) policy — how many times to re-run this context on a fresh session when its session turns out to be unusable mid-run. When set, takes precedence over the config-level value for the contexts this entry expands into. Omit it to inherit the config-level policy (which defaults to `1`). Set to `0` to disable retries for this context. Not the same as a step's routing `retry.limit`, which re-runs one step on the same session, and whose runs the step's `attempts` result field counts.
   */
  retries?: number;
  matrix?: Matrix;
  /**
   * Capabilities the environment must provide for this context to run. A string names a required command; an array names several; the object form checks commands (on PATH), files (paths, with `$VAR`/`$HOME` expansion), and environment variables. All entries are AND-ed. Any unmet requirement marks the context as SKIPPED — the same non-failing outcome as a `platforms` mismatch.
   */
  requires?: string | [string, ...string[]] | Requirements;
  /**
   * Default device for a mobile (`android`/`ios`) context. A string references a device by name; an object refines it. The `platform` is implied by the context, so it is not required here. When the named device doesn't already exist, Doc Detective creates it with defaults (see `deviceType`/`osVersion`), provided the toolchain is installed (`doc-detective install android` or `doc-detective install ios`). Same shape as `startSurface.device`.
   */
  device?: DeviceByName | DeviceDescriptor;
}
/**
 * Browser configuration.
 */
export interface Browser {
  /**
   * Name of the browser.
   */
  name: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Set automatically during context resolution: `true` when the author explicitly requested this browser (as opposed to it being auto-selected as the default). The runner's cross-browser fallback uses it to decide whether substituting another engine reports `PASS` (auto-selected) or `WARNING` (explicitly pinned).
   */
  explicit?: boolean;
  /**
   * The browser version the session reported, for example `131.0.6778.85`. Present only in test results, for contexts that started a browser. System-populated: an authored value is dropped during context resolution.
   */
  version?: string;
  /**
   * If `true`, runs the browser in headless mode.
   */
  headless?: boolean;
  window?: BrowserWindow;
  viewport?: BrowserViewport;
  /**
   * The `prefers-color-scheme` value pages see. Without it, the system's setting applies. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  colorScheme?: ("light" | "dark") | string;
  /**
   * BCP 47 language tag, such as `de-DE`, that sets `navigator.language`, `Intl` formatting, and the `Accept-Language` header. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  locale?: string;
  /**
   * IANA time zone name, such as `Europe/Berlin`, that `Date` and `Intl` use. Only Chrome can set it; other browsers' contexts are skipped. Also takes a `$$matrix.<key>` reference.
   */
  timezone?: string;
  /**
   * The `devicePixelRatio` pages see. Screenshots come out at that pixel density. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  deviceScaleFactor?: number | string;
  /**
   * The `prefers-reduced-motion` value pages see. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  reducedMotion?: ("reduce" | "no-preference") | string;
  /**
   * ISO 8601 date-time, such as `2026-12-03T09:00:00Z`. `Date.now()` and `new Date()` stay at that instant on every page. Only Chrome can set it; other browsers' contexts are skipped. Also takes a `$$matrix.<key>` reference.
   */
  clock?: string;
}
/**
 * Browser dimensions.
 */
export interface BrowserWindow {
  /**
   * Width of the browser window in pixels.
   */
  width?: number;
  /**
   * Height of the browser window in pixels.
   */
  height?: number;
}
/**
 * Viewport dimensions.
 */
export interface BrowserViewport {
  /**
   * Width of the viewport in pixels.
   */
  width?: number;
  /**
   * Height of the viewport in pixels.
   */
  height?: number;
}
/**
 * Browser configuration.
 */
export interface Browser1 {
  /**
   * Name of the browser.
   */
  name: "chrome" | "firefox" | "safari" | "webkit";
  /**
   * Set automatically during context resolution: `true` when the author explicitly requested this browser (as opposed to it being auto-selected as the default). The runner's cross-browser fallback uses it to decide whether substituting another engine reports `PASS` (auto-selected) or `WARNING` (explicitly pinned).
   */
  explicit?: boolean;
  /**
   * The browser version the session reported, for example `131.0.6778.85`. Present only in test results, for contexts that started a browser. System-populated: an authored value is dropped during context resolution.
   */
  version?: string;
  /**
   * If `true`, runs the browser in headless mode.
   */
  headless?: boolean;
  window?: BrowserWindow1;
  viewport?: BrowserViewport1;
  /**
   * The `prefers-color-scheme` value pages see. Without it, the system's setting applies. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  colorScheme?: ("light" | "dark") | string;
  /**
   * BCP 47 language tag, such as `de-DE`, that sets `navigator.language`, `Intl` formatting, and the `Accept-Language` header. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  locale?: string;
  /**
   * IANA time zone name, such as `Europe/Berlin`, that `Date` and `Intl` use. Only Chrome can set it; other browsers' contexts are skipped. Also takes a `$$matrix.<key>` reference.
   */
  timezone?: string;
  /**
   * The `devicePixelRatio` pages see. Screenshots come out at that pixel density. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  deviceScaleFactor?: number | string;
  /**
   * The `prefers-reduced-motion` value pages see. Safari can't set it, so its context is skipped. Also takes a `$$matrix.<key>` reference.
   */
  reducedMotion?: ("reduce" | "no-preference") | string;
  /**
   * ISO 8601 date-time, such as `2026-12-03T09:00:00Z`. `Date.now()` and `new Date()` stay at that instant on every page. Only Chrome can set it; other browsers' contexts are skipped. Also takes a `$$matrix.<key>` reference.
   */
  clock?: string;
}
/**
 * Browser dimensions.
 */
export interface BrowserWindow1 {
  /**
   * Width of the browser window in pixels.
   */
  width?: number;
  /**
   * Height of the browser window in pixels.
   */
  height?: number;
}
/**
 * Viewport dimensions.
 */
export interface BrowserViewport1 {
  /**
   * Width of the viewport in pixels.
   */
  width?: number;
  /**
   * Height of the viewport in pixels.
   */
  height?: number;
}
/**
 * Values to run this context once per combination of. Each key names a list of values. Reference a value in the context's fields or in the test's steps as `$$matrix.<key>`, or `$$matrix.<key>.<field>` for a field of an object value. The context runs once per combination of the keys it references, and each combination's context ID ends in `~<key>=<value>`. A reference that is the whole string keeps the value's type; one inside a longer string is spliced in as text. A key that the test doesn't reference doesn't multiply its contexts, but on a `runOn` the test sets itself, an unreferenced key is an error.
 */
export interface Matrix {
  /**
   * The values for this key: a non-empty list of unique items, either all scalars (string, number, or boolean) or all objects whose values are scalars. Or `{ "file": "<path>" }` to read the list from a file.
   */
  [k: string]:
    | ValuesFromAFile
    | [string | number | boolean, ...(string | number | boolean)[]]
    | [
        {
          [k: string]: string | number | boolean;
        },
        ...{
          [k: string]: string | number | boolean;
        }[],
      ];
}
export interface ValuesFromAFile {
  /**
   * Path of a `.json` file that holds the list, or of an `.xml` sitemap whose `<loc>` entries are the values. A relative path resolves against the file that declares this `runOn`, or the working directory with `relativePathBase: "cwd"`. Doc Detective reads it before any test runs.
   */
  file: string;
}
export interface Requirements {
  /**
   * Commands that must be resolvable on the PATH.
   *
   * @minItems 1
   */
  commands?: [string, ...string[]];
  /**
   * Files that must exist. Entries support `$VAR` and `$HOME` expansion.
   *
   * @minItems 1
   */
  files?: [string, ...string[]];
  /**
   * Environment variables that must be set to a non-empty value.
   *
   * @minItems 1
   */
  env?: [string, ...string[]];
}
export interface DeviceDescriptor {
  /**
   * Target platform. Selects the mobile driver. Required in `startSurface.device`; implied by the context in `context.device`.
   */
  platform?: "android" | "ios";
  /**
   * Device name and registry identity — the same name resolves to the same device. Reference form: names an existing AVD (Android) / simulator (iOS) to reuse. If no device by this name exists, Doc Detective creates one under this name using `deviceType`/`osVersion` (or their defaults), provided the toolchain is installed (`doc-detective install android` or `doc-detective install ios`).
   */
  name?: string;
  /**
   * Abstract hardware profile used when creating a device (portable across `android`/`ios`). Doc Detective maps it to a built-in profile. Ignored when `name` already matches an existing device. Default: `phone`.
   */
  deviceType?: "phone" | "tablet";
  /**
   * Platform version used when creating a device; must match an installed image/runtime for the target platform (install more with `doc-detective install android` or `doc-detective install ios`). Ignored when `name` already matches an existing device. Default: the newest installed version.
   */
  osVersion?: string;
  /**
   * Run the Android emulator without a window. No-op on iOS (simulators boot without the Simulator UI on CI) and ignored where not applicable.
   */
  headless?: boolean;
}
/**
 * Statements to include tests and steps inside the content of the file, such as within Markdown.
 */
export interface InlineStatementDefinition {
  /**
   * Nodes to read as statements. Each node's text must start with `test`, `test start`, `test end`, `test ignore start`, `test ignore end`, or `step`, or be `procedure`, which marks the next list as a procedure for `audit`. `"comment"` reads every comment.
   *
   * @minItems 1
   */
  in?: ["comment" | StatementContainer, ...("comment" | StatementContainer)[]];
  /**
   * Regular expressions that indicate the start of a test. If capture groups are used, the first capture group is used for the statement. If no capture groups are used, the entire match is used for the statement.
   */
  testStart?: string | [string, ...string[]];
  /**
   * Regular expressions that indicate that the current test is complete.
   */
  testEnd?: string | [string, ...string[]];
  /**
   * Regular expressions that indicates that the following content should be ignored for testing purposes.
   */
  ignoreStart?: string | [string, ...string[]];
  /**
   * Regular expressions that indicate that the ignored section of content is complete.
   */
  ignoreEnd?: string | [string, ...string[]];
  /**
   * Regular expressions that indicate a step in a test.
   */
  step?: string | [string, ...string[]];
}
export interface FileTypeExecutable {
  /**
   * Name of the file type.
   */
  name?: string;
  /**
   * File extensions to use with type.
   */
  extensions: string | [string, ...string[]];
  /**
   * `runShell` step to perform for this file type. Use $1 as a placeholder for the file path.
   */
  runShell?: RunShell;
}
export interface RunShellCommandDetailed {
  /**
   * Command to perform in the selected shell (see `shell`; defaults to `bash` on every platform).
   */
  command: string;
  /**
   * Shell to run the command in. If unset, uses the config-level `shell` setting, which defaults to `bash`. `cmd` and `powershell` are only supported on Windows. On Windows, `bash` resolves to Git Bash, which Doc Detective installs automatically if it isn't present.
   */
  shell?: "bash" | "cmd" | "powershell";
  /**
   * Arguments for the command.
   */
  args?: string[];
  /**
   * Folder to run the command in. Omit to run in the folder you ran Doc Detective from. A relative path resolves against the spec file, so `.` is the spec's folder. When `relativePathBase` is `cwd`, it resolves against the current directory instead.
   */
  workingDirectory?: string;
  /**
   * Expected exit codes of the command. If the command's actual exit code isn't in this list, the step fails.
   */
  exitCodes?: number[];
  /**
   * Content expected in the command's stdout or stderr. If the expected content can't be found in the command's stdout or stderr, the step fails. A string matches as a substring, or as a regular expression when it starts and ends with a forward slash, like in `/^hello-world.* /`. An object with `semanticMatch` checks that stdout or stderr means what the statement says, judged by a decision model.
   */
  stdio?: string | SemanticMatch;
  /**
   * File path to save the command's output, relative to `directory`.
   */
  path?: string;
  /**
   * Folder that `path` is relative to. Doc Detective creates it if it doesn't exist. Omit to resolve `path` against the spec file, or against the current directory when `relativePathBase` is `cwd`.
   */
  directory?: string;
  /**
   * Allowed variation as a fraction (0 to 1) of text different between the current output and previously saved output. For example, 0.1 means 10%. If the difference between the current output and the previous output is greater than `maxVariation`, the step returns a warning. If output doesn't exist at `path`, this value is ignored.
   */
  maxVariation?: number;
  /**
   * If `true`, overwrites the existing output at `path` if it exists.
   * If `aboveVariation`, overwrites the existing output at `path` if the difference between the new output and the existing output is greater than `maxVariation`.
   */
  overwrite?: "true" | "false" | "aboveVariation";
  /**
   * Max time in milliseconds the command is allowed to run. If the command runs longer than this, Doc Detective stops it and the step fails. On Windows, a process that outlives the command's shell, such as one started with `&`, keeps running. When `background` is set, this is instead the max time to wait for `background.waitUntil` to be satisfied before the step fails.
   */
  timeout?: number;
  /**
   * Start the command as a long-running background process and return as soon as it is ready, instead of waiting for it to exit. When set, `exitCodes`, `stdio`, and output saving (`path`, `directory`, `maxVariation`, `overwrite`) are ignored, and `timeout` is the max time to wait for `waitUntil`. The process is owned by the run and is stopped by a `closeSurface` step or automatically when the run finishes.
   */
  background?: {
    /**
     * Unique identifier for this background process within the run. Reference it from a `closeSurface` step to stop it.
     */
    name: string;
    /**
     * Conditions that must all be met before the process is considered ready and the step proceeds. Omit to consider the process ready as soon as it is spawned. Specify any combination; every condition given must pass before `timeout` elapses. Note: a process that forks a daemon and then exits (common for some Docker images and databases) is treated as having exited before becoming ready and the step fails — use `port`, `httpGet`, or `delayMs` for those rather than a condition that depends on the foreground process staying alive.
     */
    waitUntil?: {
      /**
       * Wait until this TCP port accepts connections on localhost.
       */
      port?: number;
      /**
       * Wait until the process's output contains this content. Searches both stdout and stderr. Supports strings and regular expressions. To use a regular expression, the string must start and end with a forward slash, like in `/ready on \d+/`.
       */
      stdio?: string;
      /**
       * Wait until an HTTP GET request to this URL returns a 2xx status.
       */
      httpGet?: string;
      /**
       * Wait at least this many milliseconds.
       */
      delayMs?: number;
    };
    /**
     * Run the process in a pseudo-terminal (PTY) instead of a pipe, so full-screen/interactive TUIs (those that check `isTTY`) render and accept keystrokes. `true` or `{}` uses a terminal 120 columns wide by 30 rows tall. An object with `cols` and `rows` sets the size, for TUIs whose layout depends on the width. Requires the PTY backend `@homebridge/node-pty-prebuilt-multiarch` to be installed (`npm install @homebridge/node-pty-prebuilt-multiarch`); it is not bundled, and if it is unavailable the step is skipped. `stdout` and `stderr` are merged into one stream in PTY mode. PTY output includes raw ANSI escape sequences (colors, cursor movement); `waitUntil.stdio` patterns should target text that renders without interleaved control codes, or use a regex that tolerates them.
     */
    tty?:
      | boolean
      | {
          /**
           * Terminal width in columns (what the process reads as `process.stdout.columns`).
           */
          cols?: number;
          /**
           * Terminal height in rows (what the process reads as `process.stdout.rows`).
           */
          rows?: number;
        };
  };
  /**
   * Run the command in a live shell: a process surface started without `tty` by `startSurface` or a `background` step, whose command is `bash`, `sh`, `zsh`, `dash`, `ksh`, `powershell`, `pwsh`, or `cmd`. The shell keeps its folder, variables, and functions between steps, and each command still gets its own exit code, stdout, and stderr. With `surface`, Doc Detective doesn't replace `$NAME` in `command` or `args`, so the shell expands its own variables. In `cmd`, the command runs as a batch file, so write `%%` for a literal `%`. Can't be combined with `shell` or `background`.
   */
  surface?: SurfaceByName | ProcessSurface;
}
export interface SemanticMatch {
  /**
   * A statement stdout or stderr must entail. A decision model judges it: the check passes when the output says this, fails when the output says the opposite or doesn't say it, and returns a warning when the model can't tell. Configure the model with `integrations.inference`.
   */
  semanticMatch: string;
}
export interface ProcessSurface {
  /**
   * Name of a background process started by a runShell/runCode `background` step.
   */
  process: string;
}
/**
 * Options for connecting to external services.
 */
export interface IntegrationsOptions {
  openApi?: (OpenApi & OpenAPIDescriptionTest)[];
  /**
   * Inference connections. `runShell.stdio.semanticMatch` uses the first entry whose `provider` is `decision`. With none, it runs `nemotron-3.5-decision-8b` in process.
   */
  inference?: InferenceConnection[];
  docDetectiveApi?: DocDetectiveOrchestrationAPI;
  heretto?: HerettoCMSIntegrations;
}
/**
 * OpenAPI definition object loaded from the `descriptionPath`. This is a resolved version of the OpenAPI description and should not be user-defined.
 */
export interface OpenAPIDefinition {
  [k: string]: unknown;
}
export interface RequestHeadersObject {
  [k: string]: string;
}
export interface OpenAPIDescriptionTest {
  [k: string]: unknown;
}
export interface InferenceConnection {
  /**
   * Names the entry in logs, and in results as `outputs.semanticMatch.integration`.
   */
  name: string;
  /**
   * The `@hawkeyexl/inference` provider. `decision` runs a decision model in process, or calls `baseUrl`.
   */
  provider: "decision";
  /**
   * A System One decision server to call. Without it, the model runs in process.
   */
  baseUrl?: string;
  /**
   * The models this entry provides, by role.
   */
  models?: {
    /**
     * The decision model: a catalog alias, an `hf:` URI, or a `.gguf` path (resolved against the config file's folder) in process, or a server's model name with `baseUrl`. Defaults to `nemotron-3.5-decision-8b` in process. With `baseUrl`, it defaults to `nemotron-3.5-decision:8b-gguf-nvfp4`: llama-server answers with the model it loaded, and Ollama, vLLM, and SGLang need the name to match a model they serve.
     */
    decision?: string;
  };
}
/**
 * Configuration for Doc Detective Orchestration API integration.
 */
export interface DocDetectiveOrchestrationAPI {
  /**
   * Path to a file holding the API key, used in place of `apiKey`. This keeps the key out of config files and the environment.
   */
  apiKeyFile?: string;
  /**
   * API key for authenticating with the Doc Detective Orchestration API.
   */
  apiKey?: string;
}
/**
 * Options around sending telemetry for Doc Detective usage.
 */
export interface TelemetryOptions {
  /**
   * If `true`, sends Doc Detective telemetry.
   */
  send: boolean;
  /**
   * Identifier for the organization, group, or individual running Doc Detective.
   */
  userId?: string;
}
/**
 * Options for the post-run hints feature. After a test run, Doc Detective may print one short, contextual hint with code samples and links to encourage further engagement (for example, suggesting a CI workflow when none is detected). Doc Detective displays hints only in an interactive terminal (TTY) and only at the default `info` log level.
 */
export interface HintsOptions {
  /**
   * If `true` (the default), Doc Detective may print one applicable hint after a test run. Disable from the CLI with `--no-hints`.
   */
  enabled: boolean;
}
/**
 * Options for writing verification results back into source files after a run: `verified-by` entries, `last-verified` dates, and "Last verified" badges.
 */
export interface VerificationOptions {
  /**
   * What Doc Detective writes back after a run. `"existing"` (the default) fills only the `verified-by` entries and `badge: true` tests that a page already declares. `true` also declares them on a passing run: a front-matter `verified-by` entry on each passing Markdown or MDX page, and a `meta` statement above each passing inline test. An inline test with no `testId` first gets the id Doc Detective generated for it, written into its `test` statement so it stays fixed. `false` writes nothing back. Override from the CLI with `--verification`.
   */
  write?: boolean | "existing";
}
/**
 * Environment information for the system running Doc Detective.
 */
export interface EnvironmentDetails {
  /**
   * The current working directory of the process running Doc Detective.
   */
  workingDirectory?: string;
  /**
   * The operating system type running Doc Detective.
   */
  platform: "linux" | "mac" | "windows";
  /**
   * The processor architecture of the system running Doc Detective, as reported by Node.js `os.arch()`.
   */
  arch?:
    "arm" | "arm64" | "ia32" | "loong64" | "mips" | "mipsel" | "ppc" | "ppc64" | "riscv64" | "s390" | "s390x" | "x64";
  /**
   * The version of Doc Detective that ran, for example `4.42.0`.
   */
  docDetectiveVersion?: string;
  /**
   * The Node.js version that ran Doc Detective, without the leading `v`, for example `24.15.0`.
   */
  nodeVersion?: string;
  /**
   * The operating system release, as Node.js's `os.release()` reports it, for example `6.8.0-1017-azure` on Linux or `10.0.26200` on Windows.
   */
  osRelease?: string;
  /**
   * The browsers and drivers Doc Detective found on the host. Empty in a resolved test plan from `--dry-run`, and when no context needs a browser.
   */
  apps?: {
    [k: string]: unknown;
  }[];
}
/**
 * Default visual theme for screenshot and recording annotations. Specs and tests can override this value with their own `annotationDefaults` fields (test level wins over spec level, which wins over config level), and an individual annotation's `style` wins over all of them. Fields left unset fall back to Doc Detective's built-in theme. Setting a theme here keeps every annotated image in a doc set visually consistent.
 */
export interface AnnotationDefaults {
  /**
   * Default foreground color for every annotation type.
   */
  color?: string;
  /**
   * Default background color for text-bearing annotations.
   */
  background?: string;
  /**
   * Default line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Default font size in pixels.
   */
  fontSize?: number;
  /**
   * Default font family.
   */
  fontFamily?: string;
  /**
   * Default opacity, from 0 to 1.
   */
  opacity?: number;
  /**
   * Default corner radius in pixels.
   */
  radius?: number;
  /**
   * Default padding in pixels.
   */
  padding?: number;
  /**
   * Default maximum text width in pixels.
   */
  maxWidth?: number;
  /**
   * Default blur strength.
   */
  intensity?: number;
  outline?: AnnotationStyle;
  arrow?: AnnotationStyle1;
  badge?: AnnotationStyle2;
  callout?: AnnotationStyle3;
  blur?: AnnotationStyle4;
  text?: AnnotationStyle5;
  transition?: AnnotationTransition;
}
/**
 * Style overrides applied to every `outline` annotation.
 */
export interface AnnotationStyle {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * Style overrides applied to every `arrow` annotation.
 */
export interface AnnotationStyle1 {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * Style overrides applied to every `badge` annotation.
 */
export interface AnnotationStyle2 {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * Style overrides applied to every `callout` annotation.
 */
export interface AnnotationStyle3 {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * Style overrides applied to every `blur` annotation.
 */
export interface AnnotationStyle4 {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * Style overrides applied to every `text` annotation.
 */
export interface AnnotationStyle5 {
  /**
   * Foreground color — strokes, arrowheads, and text (hex, rgb, or named color).
   */
  color?: string;
  /**
   * Background color for text-bearing annotations (hex, rgb, or named color). Use `transparent` for none.
   */
  background?: string;
  /**
   * Line width in pixels.
   */
  strokeWidth?: number;
  /**
   * Font size in pixels.
   */
  fontSize?: number;
  /**
   * Font family. Falls back through the list as in CSS.
   */
  fontFamily?: string;
  /**
   * Opacity, from 0 (invisible) to 1 (opaque).
   */
  opacity?: number;
  /**
   * Corner radius in pixels, for boxes and text backgrounds.
   */
  radius?: number;
  /**
   * Padding in pixels inside text boxes, and between an outline and its element.
   */
  padding?: number;
  /**
   * Maximum width in pixels for text before it wraps.
   */
  maxWidth?: number;
  /**
   * Blur strength. Higher values obscure more.
   */
  intensity?: number;
}
/**
 * Default transition for annotations that don't set their own.
 */
export interface AnnotationTransition {
  /**
   * How the annotation appears. Use `none` for annotations that must never reveal what they cover — a `blur` that fades in shows the sensitive content underneath while it does.
   */
  enter?: "none" | "fade" | "pop" | "draw";
  /**
   * How the annotation disappears.
   */
  exit?: "none" | "fade";
  /**
   * Length of the enter and exit animations, in milliseconds.
   */
  durationMs?: number;
}
/**
 * Voiceover for recordings: each step in a recording span speaks its line, and the video holds until the line ends. Set it on `record` for one recording, or at the top of the config for every recording. English only. The first run downloads about 400 MB of speech models.
 */
export interface Voiceover {
  voice?: Voice1;
  /**
   * Speaking speed. `1` is normal.
   */
  speed?: number;
  /**
   * The speech model. `full` is the 326 MB model; `int8` is a 114 MB model that sounds slightly rougher and, on a CPU, synthesizes about three times slower.
   */
  quality?: "full" | "int8";
  /**
   * How to speak words the voice would otherwise guess, such as product names. A path to a JSON file of entries, or the entries inline. Entries merge over a built-in list of tech terms; on `record`, they also merge over the config's entries. Pronunciations change only the audio, never the captions.
   */
  pronunciations?: PronunciationFile | PronunciationEntries;
}
/**
 * Keys are words or phrases as written. A key with a capital letter matches that case only; an all-lowercase key matches any case. Keys match whole words, and the longest phrase wins.
 */
export interface PronunciationEntries {
  [k: string]: Respelling | RespellingObject | Phonemes;
}
export interface RespellingObject {
  /**
   * Ordinary words that sound right.
   */
  say: string;
}
export interface Phonemes {
  /**
   * Exact phonemes in Kokoro's symbols: IPA, with `A`, `I`, `O`, `W`, and `Y` for the vowels in day, my, go, now, and boy, and `ˈ` before the stressed syllable.
   */
  phonemes: string;
}
