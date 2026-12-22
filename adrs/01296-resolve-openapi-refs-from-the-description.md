---
status: accepted
date: 2026-12-15
decision-makers: hawkeyexl
---

# Resolve an OpenAPI description's relative `$ref`s from the description

## Context and Problem Statement

`loadDescription` reads an OpenAPI or Arazzo description, then passes the parsed object to the ref
parser without saying where it came from. The parser falls back to the working directory. So
`$ref: ./models.yaml` in `api/openapi.yaml` loads `./models.yaml`, not `api/models.yaml`, and the
description fails to load unless the run starts in `api/`. A remote description's relative `$ref`
is read as a local file. When the description is public, the fetch guard refuses that read, unless
`DOC_DETECTIVE_ALLOW_LOCAL_URLS=1` turns the guard off ([ADR 01162](01162-allow-local-urls-by-default-block-public-to-private-hops.md)).
Refs inside the referenced files already resolve from those files.

## Decision Drivers

* The OpenAPI specification resolves a relative reference against the document that holds it.
* A description that loads in other OpenAPI tools loads here, whatever folder the run starts in.
* The fetch guard's refusals don't change.

## Considered Options

* **A.** Resolve from the description's own path or URL.
* **B.** Do that, and try the working directory when the file isn't there.
* **C.** Keep the working directory, and document it.

## Decision Outcome

Chosen option: **A**.

* A local description's relative `$ref`s resolve from the description's folder.
* A remote description's resolve from its URL, after any redirects. With
  `DOC_DETECTIVE_ALLOW_LOCAL_URLS` set, the fetch doesn't report redirects, so they resolve from the
  URL as given.
* While the fetch guard is on, a public document still can't refer to a local file or a private
  address. `DOC_DETECTIVE_ALLOW_LOCAL_URLS=1` turns the guard off, so neither is refused.

### Consequences

* Good: multi-file descriptions load from any folder, and remote ones load at all.
* Bad: a description whose `$ref`s were written for the working directory stops loading when that
  isn't its folder. The error names the path it tried. Such a description didn't work in other tools.

* Neutral: a `$ref` can itself redirect. The relative `$ref`s inside the file it leads to still
  resolve from the URL that was asked for, not the final one. The parser has no way for a resolver to report
  the final URL. That was already so for an absolute `$ref`. An absolute URL inside that file avoids it.

### Confirmation

* Unit, `test/openapi-coverage.test.js`: a chain of relative refs, one back to the description, from
  an absolute and a relative path, in a folder whose name needs escaping.
* Unit, `test/fetchFile-binary.test.js`: a remote description, with and without a redirect. The
  guard's refusals still pass.
* Fixture, `test/core-artifacts/http/openapi-relative-refs.spec.json`: a description on the test and
  on the step.

## Pros and Cons of the Options

### A. The description's own location

* Good: matches the specification and other tools.
* Bad: breaks refs written for the working directory.

### B. Fall back to the working directory

* Good: nothing that loads today stops.
* Bad: a missing file can silently load a different one with the same name.

### C. Document the current behavior

* Good: no change.
* Bad: a valid description fails, depending on where the run starts.
