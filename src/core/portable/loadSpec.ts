// The one way a host opens a document (ADR 01298): an Arazzo document comes
// back as the spec it translates to, and anything else as it is. It doesn't
// check the spec, and mustn't import the validators: the widget loads this
// with the page, and the validators on the first run.
import { arazzoToSpec, defaultText, neededSources, isArazzo, malformedLists, unknownWorkflow, ArazzoTranslationError, type ArazzoInput } from "./arazzo.js";
import type { Host } from "./host.js";

export interface LoadSpecOptions {
  host: { name: string; openApi?: Pick<NonNullable<Host["openApi"]>, "loadDescription"> };
  /** What the host loads for a `sourceDescriptions` URL. An http(s) result is also the spec's `descriptionPath`. */
  locate?(url: string): string;
  /** Translate this workflow, and what it depends on, instead of every workflow. */
  workflowId?: string;
}

export async function loadSpec(
  doc: any,
  { host, locate = (url) => url, workflowId }: LoadSpecOptions
): Promise<{ spec: any; inputs: ArazzoInput[] }> {
  if (!isArazzo(doc)) return { spec: doc, inputs: [] };
  const malformed = malformedLists(doc);
  if (malformed.length) throw new ArazzoTranslationError(malformed);
  // An unknown workflow fails before anything loads.
  if (workflowId && !doc.workflows?.some((wf: any) => wf.workflowId === workflowId)) {
    throw new ArazzoTranslationError([unknownWorkflow(workflowId)]);
  }
  let descriptions: Record<string, any> | undefined;
  const sources = neededSources(doc, workflowId);
  if (sources.length) {
    if (!host.openApi) {
      throw new Error(`Couldn't load the OpenAPI descriptions the Arazzo document needs: the ${host.name} host can't read them.`);
    }
    descriptions = {};
    for (const source of sources) descriptions[source.name] = await host.openApi.loadDescription(locate(source.url));
  }
  const { spec, inputs } = arazzoToSpec(doc, { workflowId, descriptions });
  for (const entry of spec.openApi ?? []) {
    const located = locate(entry.descriptionPath);
    if (/^https?:\/\//i.test(located)) entry.descriptionPath = located;
  }
  return { spec, inputs };
}

/**
 * A warning for each default that a variable of another case hides. On Windows
 * an input named `username` reads `USERNAME`, the signed-in user. The variable
 * wins: overwriting the system's `PATH` or `TEMP` could break the run.
 */
export function shadowedInputs(inputs: ArazzoInput[], env: Record<string, string | undefined>): string[] {
  const names = Object.keys(env);
  return inputs.flatMap(({ name, default: value }) => {
    if (value === undefined || env[name] === undefined || names.includes(name)) return [];
    const system = names.find((other) => other.toUpperCase() === name.toUpperCase());
    return system ? [`The input \`${name}\` uses the value of the environment variable \`${system}\`, not its default, because Windows ignores case in variable names. Rename the input, or set \`${name}\` to the value you want.`] : [];
  });
}

/**
 * Sets each input's default in `env`, unless it's set there. Call it once the
 * spec is valid. Returns a function that takes back the ones nothing has
 * replaced since, for a run that mustn't leave them behind.
 */
export function applyInputDefaults(inputs: ArazzoInput[], env: Record<string, string | undefined>): () => void {
  const applied: Array<[name: string, text: string]> = [];
  for (const input of inputs) {
    if (input.default === undefined || env[input.name] !== undefined) continue;
    const text = defaultText(input.default);
    env[input.name] = text;
    applied.push([input.name, text]);
  }
  return () => {
    for (const [name, text] of applied) if (env[name] === text) delete env[name];
  };
}
