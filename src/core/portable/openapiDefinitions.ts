// The OpenAPI definitions a test's httpRequest steps see, gathered the way the
// CLI gathers them (ADR 01292): config.ts loads `integrations.openApi`,
// resolveTests.ts adds the spec's then the test's `openApi` (a later entry
// replaces an earlier one with the same name), and runContext appends the
// config entries again. A description that won't load is logged and left out.
import { log } from "./helpers.js";
import type { Host } from "./host.js";

export { openApiDefinitionsFor };

type Load = (descriptionPath: string) => Promise<any>;

/**
 * Returns `config` with `integrations.openApi` set to the test's definitions.
 * `cache` holds each description's load, by path, for the whole run.
 */
async function openApiDefinitionsFor({
  config,
  spec,
  test,
  host,
  cache,
}: {
  config: any;
  spec: any;
  test: any;
  host: Host;
  cache: Map<string, Promise<any>>;
}): Promise<any> {
  const fromConfig: any[] = config.integrations?.openApi ?? [];
  if (!host.openApi || (!fromConfig.length && !spec.openApi?.length && !test.openApi?.length)) return config;
  const load: Load = (key) => {
    let pending = cache.get(key);
    if (!pending) {
      // A failed load isn't cached, so the next test tries again (as resolveTests does).
      pending = host.openApi!.loadDescription(key).catch((error) => {
        cache.delete(key);
        throw error;
      });
      cache.set(key, pending);
    }
    return pending;
  };
  // config.ts: entries that don't load are dropped.
  const loaded: any[] = [];
  // A loaded description goes on a copy of the entry: the caller's config may
  // be reused with another host.
  for (const entry of fromConfig) {
    if (entry.definition) loaded.push(entry);
    else {
      try {
        loaded.push({ ...entry, definition: await load(entry.descriptionPath) });
      } catch (error: any) {
        log(config, "error", `Failed to load OpenAPI description from ${entry.descriptionPath}: ${error.message}`);
      }
    }
  }
  const forSpec = await merge(config, loaded, spec.openApi, load);
  const forTest = await merge(config, loaded, [...forSpec, ...(test.openApi ?? [])], load);
  return { ...config, integrations: { ...config.integrations, openApi: [...forTest, ...loaded] } };
}

// fetchOpenApiDocuments in resolveTests.ts.
async function merge(config: any, base: any[], documents: any[] = [], load: Load) {
  const merged = [...base];
  for (let document of documents) {
    if (!document.definition) {
      try {
        document = { ...document, definition: await load(document.descriptionPath) };
      } catch (error: any) {
        log(config, "error", `Failed to load OpenAPI definition from ${document.descriptionPath}: ${error.message}`);
        continue;
      }
    }
    const existing = merged.findIndex((entry) => entry.name === document.name);
    if (existing > -1) merged.splice(existing, 1);
    merged.push(document);
  }
  return merged;
}
