// The OpenAPI definitions an inspected step's `openApi` reads (ADR 01298): the
// ones `run` gives it, from the config, the opened spec, and the step's test.
import path from "node:path";
import type { OpenedSpec } from "./specFile.js";

/** The config `run` would use, which says where relative paths resolve from. Loads its `loadVariables`, as `run` does. */
export async function runSettings(): Promise<any> {
  const [{ discoverConfigPath, setConfig }, { loadEnvs }, { replaceEnvs }] = await Promise.all([
    import("../utils.js"),
    import("../core/nodeHost.js"),
    import("../core/portable/helpers.js"),
  ]);
  const config = await setConfig({ configPath: discoverConfigPath(), args: {}, readCredentials: false });
  if (config.loadVariables) await loadEnvs(config.loadVariables, { override: false });
  return replaceEnvs(config);
}

export type StepOpenApi = (step: any, test?: number | null) => Promise<{ step: any; openApiDefinitions?: any[]; config?: any }>;

/**
 * Returns a function that takes a step, and the index of its test in `opened`,
 * and gives the step's definitions. A step's own relative `descriptionPath`
 * comes back resolved, and `config` is what joins a path to its origin. The config and the descriptions load on the first step
 * that needs them, and once.
 */
export function stepOpenApi(opened?: OpenedSpec): StepOpenApi {
  const cache = new Map<string, Promise<any>>();
  let settings: Promise<any> | undefined;
  return async (step, test) => {
    const settle = () =>
      (settings ??= runSettings().catch((error) => {
        // So the next step reads the config again, once it's fixed.
        settings = undefined;
        throw error;
      }));
    const origins = ({ origin, originParams }: any) => ({ origin, originParams });
    const openApi = step?.httpRequest?.openApi;
    // A step that needs nothing else from the config still runs when the config is broken.
    if (!openApi) return { step, config: origins(await settle().catch(() => ({}))) };
    const [{ openApiDefinitionsFor }, { nodeHost }, { replaceEnvs }] = await Promise.all([
      import("../core/portable/openapiDefinitions.js"),
      import("../core/nodeHost.js"),
      import("../core/portable/helpers.js"),
    ]);
    const config = await settle();
    // As `run` resolves them: from the spec's folder, unless the config says `relativePathBase: "cwd"`.
    const base = opened?.base ?? (opened && config.relativePathBase !== "cwd" ? path.dirname(opened.path) : process.cwd());
    // Variables first: one can hold a URL or an absolute path.
    const locate = (entry: any) => {
      if (!entry?.descriptionPath) return entry;
      const at = String(replaceEnvs(entry.descriptionPath));
      return { ...entry, descriptionPath: /^https?:\/\//i.test(at) ? at : path.resolve(base, at) };
    };
    const found = await openApiDefinitionsFor({
      config,
      spec: { openApi: opened?.spec.openApi?.map(locate) },
      test: { openApi: opened?.spec.tests?.[test ?? -1]?.openApi?.map(locate) },
      host: nodeHost,
      cache,
    });
    return {
      step: { ...step, httpRequest: { ...step.httpRequest, openApi: locate(openApi) } },
      openApiDefinitions: found.integrations?.openApi ?? [],
      config: origins(config),
    };
  };
}
