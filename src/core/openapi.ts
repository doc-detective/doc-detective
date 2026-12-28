import {
  localUrlPolicy,
  privateAddressOf,
  getGuarded,
  UrlGuardError,
  FETCH_TEXT_DEFAULTS,
  redactUrlForOutput,
} from "./utils.js";
import { readFile, parseFileContent, locationOf } from "./files.js";
import type { FileInfo } from "@apidevtools/json-schema-ref-parser";

// Operation lookup and examples are portable (ADR 01301); every host runs the
// same getOperation. Loading stays here: local files, YAML, and the guarded
// fetch with the local-URL policy are Node's.
import { getOperation, resolveServers } from "./portable/openapi.js";

/**
 * Dereferences an OpenAPI or Arazzo description
 *
 * @param {String} descriptionPath - The OpenAPI or Arazzo description to be dereferenced.
 * @param {String} [origin] - The config's origin. A relative server joins it, and without one, the URL the description ended at (ADR 01304).
 * @returns {Promise<Object>} - The dereferenced OpenAPI or Arazzo description.
 */
async function loadDescription(descriptionPath: string = "", origin?: string) {
  // Error handling
  if (!descriptionPath) {
    throw new Error("Couldn't load the OpenAPI description: `descriptionPath` is required.");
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
  // What its relative servers resolve against: the URL it ended at (ADR 01304).
  let servedFrom = /^https?:\/\//i.test(descriptionPath) ? descriptionPath : undefined;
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
    base = servedFrom = root.url;
  } else {
    // A local path, or in allow mode a remote root through readFile's plain
    // axios. Allow mode turns the guard off, its 50 MB cap and 30 s timeout
    // included. A read or parse failure throws one message, naming the cause.
    // Its redirects move `servedFrom`, not `base`: relative $refs here have
    // always resolved against the URL asked for.
    definition = await readFile({ fileURLOrPath: descriptionPath, throwOnError: true, onUrl: (url) => (servedFrom = url) });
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

  return resolveServers(dereferencedDefinition, { base: servedFrom, pathsOnly: true, origin });
}

export { getOperation, loadDescription };
