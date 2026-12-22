// Semantic matching (ADR 01312): does a command's output mean what a statement
// says? A decision model judges it through `@hawkeyexl/inference`, which loads
// only when a step asks, so nothing changes for anyone else.
import path from "node:path";
import { importInference, InferenceUnusableError } from "./inferenceLibrary.js";
import { getCacheDir } from "../runtime/cacheDir.js";
import { log as defaultLog, redactUrlForOutput } from "./utils.js";
import { maskString } from "./masking.js";
import { SEMANTIC_THRESHOLD, type Host, type SemanticMatchResult } from "./portable/host.js";

/** The verdict threshold: a constant, measured in the ADR. */
const THRESHOLD = SEMANTIC_THRESHOLD;
const DEFAULT_MODEL = "nemotron-3.5-decision-8b";
// What 0.8.0's `makeProvider` sends a server when no model is named.
const SERVER_DEFAULT_MODEL = "nemotron-3.5-decision:8b-gguf-nvfp4";

const CRITERIA = {
  entailment: "The text says this.",
  neutral: "The text doesn't say this either way.",
  contradiction: "The text says the opposite.",
};
type Option = keyof typeof CRITERIA;
type Probabilities = Record<Option, number>;
type SemanticVerdict = Extract<SemanticMatchResult, { verdict: string }>;
type SemanticMatchInput = Parameters<NonNullable<Host["semanticMatch"]>>[0];

/**
 * The provider spec for `config.integrations.inference`: the first entry whose
 * `provider` is `decision`, otherwise the default decision model in process.
 * Without `models.decision`, the library sends a server
 * `nemotron-3.5-decision:8b-gguf-nvfp4`, and in process the default model
 * runs. In process, weights go under Doc Detective's cache, and a relative
 * `.gguf` path is the config file's. Pure: it reads config only.
 */
function resolveProviderSpec(config: any): { spec: any; inProcess: boolean; model: string; baseUrl?: string; integration?: string } {
  const entries: any[] = Array.isArray(config?.integrations?.inference) ? config.integrations.inference : [];
  const entry = entries.find((e) => e?.provider === "decision");
  const integration = typeof entry?.name === "string" ? { integration: entry.name } : {};
  const spec: any = { provider: "decision" };
  const named = typeof entry?.models?.decision === "string" && entry.models.decision.length > 0 ? entry.models.decision : undefined;
  if (entry?.baseUrl) {
    if (named) spec.model = named;
    spec.baseUrl = entry.baseUrl;
    return { spec, inProcess: false, model: named ?? SERVER_DEFAULT_MODEL, baseUrl: spec.baseUrl, ...integration };
  }
  if (named) spec.model = resolveModelPath(named, config);
  spec.llamaCpp = { modelsDirectory: path.join(inferenceCache(config), "models") };
  return { spec, inProcess: true, model: spec.model ?? DEFAULT_MODEL, ...integration };
}

const inferenceCache = (config: any) => path.join(getCacheDir({ cacheDir: config?.cacheDir }), "inference");

// A relative `.gguf` path is the config file's, like the other paths it holds.
function resolveModelPath(model: string, config: any): string {
  if (!/\.gguf$/i.test(model) || /^hf:/i.test(model) || path.isAbsolute(model)) return model;
  const configPath = config?.configPath;
  const base = typeof configPath === "string" && !/^https?:/.test(configPath) ? path.dirname(path.resolve(configPath)) : process.cwd();
  return path.resolve(base, model);
}

// The first in-process check of each run logs where the weights go.
const announced = new WeakSet<object>();

// The decision provider runs in process from 0.8.0 on.
function decisionUnavailable(library: any): string | undefined {
  return typeof library?.makeProvider === "function" && typeof library?.DEFAULT_DECISION_MODEL === "string"
    ? undefined
    : "the `@hawkeyexl/inference` that loaded can't run a decision model; it needs version 0.8.0 or later.";
}

let library: Promise<any> | undefined;
function loadLibrary(config: any): Promise<any> {
  library ??= importInference({ cacheDir: config?.cacheDir }, decisionUnavailable);
  library.catch(() => (library = undefined));
  return library;
}

// Providers by spec, so an in-process model loads once per process.
const providers = new Map<string, Promise<any>>();

// A check the machine can't run is skipped; one the author must fix fails.
class Outcome extends Error {
  constructor(readonly result: { skipped: string } | { failed: string }) {
    super("outcome");
  }
}

async function semanticMatch(
  input: SemanticMatchInput,
  deps: { makeProvider?: (spec: any) => any; loadLibrary?: (config: any) => Promise<any>; log?: typeof defaultLog } = {}
): Promise<SemanticMatchResult> {
  const { config } = input;
  // Empty output can't entail anything, so nothing is resolved, built, or logged.
  if (input.streams.every((s) => s.text.length === 0)) {
    const { model, integration } = resolveProviderSpec(config);
    return {
      verdict: "neutral",
      stream: input.streams[0]?.name ?? "stdout",
      probabilities: { entailment: 0, neutral: 1, contradiction: 0 },
      provider: "decision",
      model,
      durationMs: 0,
      ...(integration !== undefined ? { integration } : {}),
    };
  }
  const log = deps.log ?? defaultLog;
  const resolved = resolveProviderSpec(config);
  const named = resolved.integration !== undefined ? { integration: resolved.integration } : {};
  if (resolved.inProcess && config && typeof config === "object" && !announced.has(config)) {
    announced.add(config);
    const entry = resolved.integration !== undefined ? ` for \`integrations.inference\` entry \`${resolved.integration}\`` : "";
    log(
      config,
      "info",
      `Loading the decision model \`${resolved.model}\`${entry}. The first run downloads it into \`${resolved.spec.llamaCpp.modelsDirectory}\`.`
    );
  }
  // The model sees output and statement as reports show them: registered
  // values masked (ADR 01178), so both sides carry the same placeholders.
  const masked = {
    ...input,
    statement: maskString(input.statement),
    streams: input.streams.map((s) => ({ ...s, text: maskString(s.text) })),
  };
  try {
    const makeProvider = deps.makeProvider ?? (await libraryFactory(resolved, config, deps.loadLibrary ?? loadLibrary, log));
    try {
      return { ...(await judge(await makeProvider(resolved.spec), masked)), ...named };
    } catch (error: any) {
      throw classify(error, resolved);
    }
  } catch (error: any) {
    if (error instanceof Outcome) return { ...error.result, ...named };
    // A bug, not a model or config problem: fail, and keep the detail in the debug log.
    log(config, "debug", `semanticMatch error: ${error?.stack ?? error}`);
    return { failed: "an unexpected error stopped the check", ...named };
  }
}

// The real library's provider factory, cached per spec.
async function libraryFactory(resolved: ReturnType<typeof resolveProviderSpec>, config: any, load: (config: any) => Promise<any>, log: typeof defaultLog) {
  if (resolved.inProcess) {
    // ponytail: process-wide, since 0.8.0 reads its runtime directory only
    // from the environment. Child processes inherit it, and the first run's
    // `cacheDir` wins; pass it per provider if the library ever takes one.
    process.env.INFERENCE_RUNTIME_DIR ||= path.join(inferenceCache(config), "runtime");
  }
  let lib: any;
  try {
    lib = await load(config);
  } catch (error) {
    // Installed but unusable is the author's to fix; a failed install is the machine's.
    if (error instanceof InferenceUnusableError) {
      if (error.cause) log(config, "debug", `semanticMatch error: ${(error.cause as any)?.stack ?? error.cause}`);
      throw new Outcome({ failed: error.why.replace(/\.$/, "") });
    }
    throw new Outcome({ skipped: "`@hawkeyexl/inference` couldn't be installed" });
  }
  return (spec: any) => {
    const key = JSON.stringify(spec);
    if (!providers.has(key)) {
      const made = Promise.resolve().then(() => lib.makeProvider(spec));
      made.catch(() => providers.delete(key));
      providers.set(key, made);
    }
    return providers.get(key);
  };
}

async function judge(provider: any, { statement, streams }: SemanticMatchInput): Promise<SemanticVerdict> {
  const question = { type: "choice", instructions: statement, criteria: CRITERIA };
  const started = Date.now();
  const answers: { stream: string; probabilities: Probabilities }[] = [];
  // ponytail: characters stand in for tokens (a token is at least one
  // character), so windows are conservative; count tokens if they're too small.
  const budget = Math.max(1, (await provider.stateLimit()) - statement.length - JSON.stringify(CRITERIA).length);
  for (const s of streams.filter((s) => s.text.length > 0)) {
    for (const state of windows(s.text, budget)) {
      const res = await provider.decide({ state, questions: { match: question } });
      answers.push({ stream: s.name, probabilities: res.answers.match.probabilities });
    }
  }
  const base = { provider: provider.provider(), model: provider.modelName(), durationMs: Date.now() - started };
  const best = (option: Option) =>
    answers.reduce((a, b) => ((b.probabilities[option] ?? 0) > (a.probabilities[option] ?? 0) ? b : a));
  for (const option of ["entailment", "contradiction", "neutral"] as const) {
    const top = best(option);
    if ((top.probabilities[option] ?? 0) >= THRESHOLD) return { verdict: option, ...top, ...base };
  }
  return { verdict: "unsure", ...best("entailment"), ...base };
}

// Whole lines, packed up to `budget` characters. A line longer than that is
// cut into budget-sized pieces, so no window exceeds it.
function windows(text: string, budget: number): string[] {
  if (text.length <= budget) return [text];
  const pieces = text.split("\n").flatMap((line) => {
    if (line.length <= budget) return [line];
    const cut: string[] = [];
    for (let i = 0; i < line.length; i += budget) cut.push(line.slice(i, i + budget));
    return cut;
  });
  const out: string[] = [];
  let current: string | undefined;
  for (const piece of pieces) {
    if (current === undefined) current = piece;
    else if (current.length + 1 + piece.length <= budget) current += "\n" + piece;
    else {
      out.push(current);
      current = piece;
    }
  }
  if (current !== undefined) out.push(current);
  return out;
}

const NETWORK_CODES = /\b(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH)\b/;

/**
 * A library error, named in words (ADR 01312's skip and fail causes). An error
 * that's neither the library's nor a known runtime failure is a bug, and is
 * returned as is, to fail the step.
 *
 * ponytail: 0.8.0 raises one class, `InferenceError`, and errors from its
 * worker and from node-llama-cpp as plain `Error`, so causes match on message
 * text. Match on codes if the library ever exports them.
 */
function classify(error: any, resolved: { inProcess: boolean; baseUrl?: string }): Error {
  const message = String(error?.message ?? "");
  const isLibrary = error?.name === "InferenceError" || error?.name === "ModelHostBusyError";
  const server = resolved.baseUrl ? `the decision server at \`${redactUrlForOutput(resolved.baseUrl)}\`` : "the decision server";
  const skip = (skipped: string) => new Outcome({ skipped });
  const fail = (failed: string) => new Outcome({ failed });
  // The worker raises this one as a plain Error.
  if (/not a decision model/i.test(message)) return fail("the model isn't a decision model");
  if (!isLibrary) {
    // node-llama-cpp's download raises its own errors; anything else is a bug.
    if (resolved.inProcess && (NETWORK_CODES.test(`${error?.code ?? ""} ${message}`) || /fetch failed|download/i.test(message))) {
      return skip("the model couldn't be downloaded");
    }
    return error instanceof Error ? error : new Error(message);
  }
  // First: an HTTP error carries the server's own text, which can name a
  // timeout or `node-llama-cpp` without being one.
  if (/rejected the request as invalid/.test(message)) return fail(`${server} rejected the request as invalid`);
  if (/refused the request \(HTTP 40[13]\)/.test(message)) return fail(`${server} refused the request; it needs a key`);
  if (/\(HTTP 404\)/.test(message)) return fail(`${server} doesn't serve the model, or isn't a decision server`);
  if (/failed with HTTP \d+/.test(message)) return fail(`${server} failed`);
  // Before the timeout check: an install can time out too.
  if (/node-llama-cpp|INFERENCE_NO_AUTO_INSTALL|^Timed out waiting for another process/.test(message)) {
    return skip("`node-llama-cpp` couldn't be installed");
  }
  if (/^No decision server answered|timed out after/.test(message)) return skip(`${server} didn't answer`);
  if (/is not a local model|^Unknown llama-cpp model/.test(message)) {
    return fail("the model isn't a local model; set `baseUrl` to call a decision server");
  }
  if (/cannot read/.test(message)) return fail(`${server} returned a response Doc Detective can't read`);
  return fail("the decision model couldn't answer");
}

export { decisionUnavailable, resolveProviderSpec, semanticMatch, THRESHOLD, DEFAULT_MODEL, SERVER_DEFAULT_MODEL };
export type { SemanticVerdict, SemanticMatchResult, SemanticMatchInput };
