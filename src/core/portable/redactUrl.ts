// No imports, so dependency-light modules such as src/runtime/archiveUtils.ts can
// redact without loading the schemas. src/core/portable/helpers.ts re-exports it.
// Strip query string and fragment from a URL for display/logging. S3
// pre-signed URLs carry tokens/signatures in the query; leaking them into
// step descriptions, debug logs, or result outputs exposes credentials.
// The full URL with query is still used for the fetch itself — only the
// *reported* form is redacted.
export function redactUrlForOutput(value: string): string {
  try {
    const url = new URL(value);
    url.search = "";
    url.hash = "";
    // `toString()` re-serializes userinfo, so a basic-auth URL would publish
    // its password alongside the host. These strings land in step descriptions,
    // warnings, reports and CI logs, so clear both before serializing.
    url.password = "";
    url.username = "";
    return url.toString();
  } catch {
    const stripped = value.split("?")[0].split("#")[0];
    // Nothing parsed this, so match the authority textually: userinfo sits
    // between `//` and the first `/`. `[^/]*` cannot cross that boundary, so it
    // stops at the last `@` of the authority and leaves a later `@` in the path
    // alone.
    return stripped.replace(
      /^((?:[a-zA-Z][a-zA-Z0-9+.-]*:)?\/\/)[^/]*@/,
      "$1"
    );
  }
}
