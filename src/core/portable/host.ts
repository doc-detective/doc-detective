// The capabilities a host gives the portable core (docs/design/multi-host-runner.md).
// The core never imports Node: it reaches the network, files, and the variable
// store only through the active host.

export interface HttpRequestConfig {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  params?: Record<string, any>;
  data?: any;
  timeout?: number;
  maxRedirects?: number;
  validateStatus?: (status: number) => boolean;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  data: any;
}

/** A semantic verdict's threshold (ADR 01312): a constant, measured in the ADR. */
export const SEMANTIC_THRESHOLD = 0.8;

// A semantic check's verdict: `stream` and `probabilities` describe the window
// that decided it. Or why no model could run on this machine (`skipped`), or
// why the configured one couldn't answer (`failed`, the author's to fix).
// `integration` names the `integrations.inference` entry used, when one was.
export type SemanticMatchResult =
  | {
      verdict: "entailment" | "neutral" | "contradiction" | "unsure";
      stream: string;
      probabilities: { entailment: number; neutral: number; contradiction: number };
      provider: string;
      model: string;
      durationMs: number;
      integration?: string;
    }
  | { skipped: string; integration?: string }
  | { failed: string; integration?: string };

// `http` behaves like axios: it resolves when validateStatus(status) is true,
// otherwise it rejects with an Error that has `.response`. A timeout rejects
// with code "ECONNABORTED"; a network or CORS failure with "ERR_NETWORK" and
// no `.response`.
export interface Host {
  name: string;
  env: Record<string, string | undefined>;
  http(req: HttpRequestConfig): Promise<HttpResponse>;
  log?(level: string, message: string): void;
  files?: {
    exists(p: string): boolean;
    read(p: string): string;
    write(p: string, data: string): Promise<void>;
    mkdirp(dir: string): void;
    dirname(p: string): string;
    resolve(...p: string[]): string;
  };
  openApi?: {
    /** `origin` is the config's. A host that joins relative servers to it needs it here (ADR 01304). */
    loadDescription(path: string, origin?: string): Promise<any>;
    getOperation(definition: any, operationId: string, responseCode?: string, exampleKey?: string, server?: string): any;
  };
  // Compiles an expression to a function of `names`, as `new Function` does. A host
  // without it, such as a page whose policy blocks that, gets the interpreter,
  // which runs only the syntax the docs describe (ADR 01303).
  compileExpression?(names: string[], source: string): (...values: any[]) => any;
  // Judges whether text means what `statement` says, with a decision model
  // (ADR 01312). Each stream is asked on its own, and any can satisfy it. A
  // host without it records the check SKIPPED.
  semanticMatch?(input: {
    statement: string;
    streams: { name: string; text: string }[];
    config: any;
  }): Promise<SemanticMatchResult>;
  // Not in the v1 contract: loads a dotenv file into `env` the way the host
  // always has. Node keeps dotenv's own parser through it; without it,
  // loadVariables parses the file it reads through `files`.
  loadEnvFile?(path: string): Promise<{ status: string; description: string }>;
}

const defaultHost: Host = {
  name: "default",
  env: (globalThis as any).process?.env ?? {},
  http: async () => {
    throw new Error("Couldn't send the request: no host is set, so there's no HTTP transport.");
  },
};

let current: Host = defaultHost;

export function getHost(): Host {
  return current;
}

export function setHost(host: Host): void {
  current = host;
}
