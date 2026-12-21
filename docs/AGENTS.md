# Instructions for AI agents

This repository contains files to generate a [Fern Docs](https://buildwithfern.com) website to document the tool `doc-detective` tool. Doc Detective is a documentation testing framework.

## Content strategy (read first)

Before drafting or restructuring any page, consult the content strategy in [content-strategy/](content-strategy/). It holds the audiences, personas, Critical User Journeys (CUJs), and information architecture that govern this site. The site is **organized by user intent (persona + journey), not by document type**. Identify the persona and CUJ a page serves, then sequence the content by that journey. Deep-link into the Reference shelf rather than duplicating it, and record any new page in [content-strategy/information-architecture.md](content-strategy/information-architecture.md). See [content-strategy/README.md](content-strategy/README.md) for the full workflow.

Pages describe what the tool does today, and quoted messages follow one style. See ["Plans and interfaces"](../CLAUDE.md#plans-and-interfaces-required) (rule 4) and ["Messages"](../CLAUDE.md#messages-required) in the root guide.

## Repository layout

- `README.md` explains the repository, and provides onboarding instructions for working with the documentation.
- `.vale.ini` configures the Vale style linter.
- `.vale/styles` contains rules for the Vale style linter.
- `fern/fern.config.json` sets basic options for the Fern CLI.
- `fern/docs.yml` configures the Fern Docs site, including navigation and metadata.
- `fern/pages` contains documentation content.
- `fern/snippets` contains reusable Markdown snippets.
- `fern/assets` contains documentation-related files, such as images, that can be re-used or that need to be centralized.
- `fern/components` contains standalone React components for Fern Docs pages.

## Development setup

- Install dependencies with `npm install`.
- Start a local docs preview server with `fern docs dev`. The site will be available at `http://localhost:3000`.

## Testing documentation

This project uses Doc Detective to test its own documentation.

- Run documentation tests with `npm run doc-detective`.
- Tests are defined in `*.spec.json` files. These files contain a series of steps that Doc Detective executes against the live documentation site to ensure it's accurate.
- You can find a test example at `fern/pages/docs/get-started/sample.spec.json`.

- **DO:** When you change documentation related to a feature, review the corresponding `.spec.json` file to see if the test needs to be updated.
- **Example check.** [`test/doc-examples.test.js`](../test/doc-examples.test.js) runs in `npm test`. It validates every fenced `json` and `yaml` block in `fern/pages/**/*.mdx` and the READMEs that looks like a spec, test, step, or config against `doc-detective-common`. Fix an example that fails, don't skip it.
  - To keep a deliberately incomplete or wrong example, add `invalid` to the fence's info string, and always pair it with a title: ```` ```json title="first-test.spec.json" invalid ````. Fern renders the text after the language as the block title, so a bare ```` ```json invalid ```` shows "invalid" as the title. With a `title` set, Fern hides `invalid` before or after it (checked with `fern docs dev`).
  - The check skips fences nested inside a ```` ````markdown ```` sample. Fern renders those literally, so never mark them `invalid`: readers would see the marker.

### Test servers

Two Doc Detective configs live at the docs root:

- `.doc-detective.json` is used in CI ([`.github/workflows/test-docs.yml`](../.github/workflows/test-docs.yml)). The workflow runs the docs suite twice: on `ubuntu-latest`, and on `windows-latest` so the Windows-only tests (`runOn` platforms `windows`) run instead of being skipped. The Windows job fails if any Windows context is `SKIPPED`. Its `beforeAll` and `afterAll` start and stop only the static fixture server (`test/server/start.js`, port `8092`), which the inline tests on the action reference pages target. It sets `concurrentRunners: true` (up to 4 tests at once), so a docs test must not depend on another test's files, ports, or order. It also sets `autoRecord: false`: an FFmpeg recording makes every browser test run one at a time (ADR 01001), and the default would record every headed context. Pages that demonstrate recording set it in their own specs or tests.
- `.doc-detective.preview.json` is for local runs. It layers a second background process on top of the static server, starting the **Fern docs preview server** (`fern docs dev --legacy`, port `3000`). You can then write and run tests against the rendered docs site itself. Run with:

  ```bash
  npx doc-detective --config docs/.doc-detective.preview.json
  ```

The setup and teardown specs are in `test-setup/`. The docs preview uses the `--legacy` server for two reasons. The default preview bundle can take several minutes to build, and it's prone to a `pnpm` patch error on some platforms. The legacy server starts in seconds. This second server is intentionally **not** wired into the CI config, so `test-docs.yml` stays fast and network-independent.

### Affected tests and citations

On a pull request, `test-docs.yml` runs only the specs the change affects (ADR 01297). Every spec runs nightly, and when you start the workflow by hand.

Cite the source code that each new test exercises. This matters for tests that run commands or reach the app. When a pull request adds one to a page with no citation, the "Require citations for new tests" step fails. Add one, then commit the file it writes:

```bash
npx @hawkeyexl/manni cite add <page>:<line> <file>:<lines>
```

Editing an existing uncited page without adding a test only gives a warning. See [Citations](https://docs.doc-detective.com/docs/ci/citations).

### Docs-as-tests examples

The examples on the docs-as-tests reference pages live outside `fern/pages`, in two folders that [`.github/workflows/docs-as-tests.yml`](../.github/workflows/docs-as-tests.yml) runs through the Doc Detective Action (ADR 01277):

CI runs every file in an example's folder except `prose.*`. Prose is the docs as a reader sees them, with no test statements, so it isn't a test. The detected and inline variants add what detection can't infer.

- `docs-as-tests/examples/<name>/` runs with the shared `docs-as-tests/examples/.doc-detective.json`, split into shards. Its `input` lists every example's files but the prose: `npm run docs:build-docs-as-tests` writes it from the files git tracks, so `git add` a new example first. Put an example here unless it needs its own config.
- `docs-as-tests/config-examples/<name>/` holds the examples with their own `doc-detective.json`. Each runs in its own Action step in the `docs-as-tests-config` job, whose `input` lists the folder's files but the prose and the config. A new folder needs a new step there, in alphabetical order. `test/docs-as-tests-layout.test.js` fails until the steps match the folders. Keep the folder at the same depth as `examples/<name>/`, so relative paths such as `beforeAll` stay `../../../test-setup/…`, and set `"fileTypes": ["markdown"]` unless the example needs custom file types.

Both folders feed the same Fern pages (`fern/pages/reference/docs-as-tests/examples/<name>/`). After you change an example, run `npm run docs:build-docs-as-tests`, `npm run docs:check-docs-as-tests`, and `npm run docs:coverage-docs-as-tests -- --check`. To run the examples locally:

```bash
npx doc-detective -c docs/docs-as-tests/examples/.doc-detective.json --shard 2/8
npx doc-detective -c docs/docs-as-tests/config-examples/<name>/doc-detective.json -i <the step's input>
```

## Documentation pages

- Documentation pages are MDX (`.mdx`) files in subdirectories of `fern/pages`.
- Navigation settings are in `fern.docs.yml`.
- Documentation pages support [Fern frontmatter](https://buildwithfern.com/learn/docs/configuration/page-level-settings.md).
- Documentation pages support [Fern Docs MDX components](`https://buildwithfern.com/learn/docs/writing-content/components/overview.md`).

**DO:**
  - Use frontmatter titles instead of level 1 Markdown headings (`#`) to maintain consistency with Fern Docs conventions
  - Use frontmatter descriptions
  - Use short frontmatter sidebar titles if the main title is long
  - Use Fern Docs MDX components when they improve the reader experience
  - Use the context7 MCP server (if available) to learn about Fern Docs when writing documentation pages
**DO NOT:**
  - Use level 1 Markdown headings `#`
  - Use the `.md` file extension.

### Internal links (the published route is not the file path)

A link that looks right against the file tree can still 404. Fern builds a route from the
**tab slug plus the section slug plus the page slug**. A section with no explicit `slug:`
still contributes one, derived from its title. That doubles a segment whenever the two names
match. So `pages/reference/expressions.mdx` publishes at `/reference/reference/expressions`,
and `/reference/expressions` silently serves the **home page** rather than a 404.

Three rules, each one the cause of real broken links found in a sweep:

- **Routes are case-sensitive.** Action pages publish lowercased and unhyphenated, so
  `goTo.mdx` is `/docs/actions/goto` and `runShell.mdx` is `/docs/actions/runshell`.
  `/docs/actions/goTo` and `/docs/actions/run-shell` both serve the home page.
- **A `folder:` entry has no landing page.** `/docs/actions` is not a route. Link to a page
  that lists the actions, such as `/docs/get-started/how-testing-works`.
- **Check the slug, not the filename.** `pages/docs/config/contexts.mdx` publishes at
  `/docs/test-docs/platforms-and-browsers`, because `docs.yml` gives it that slug in that
  section.

To verify a route rather than guess it, read the deployed site's own list. Every PR gets a
Fern preview comment, and `curl -s <preview>/sitemap.xml` is the authoritative route set.
Deriving routes from `docs.yml` by hand produces false positives in both directions.

**One page is generated: `pages/reference/cli.mdx`.** Fix a link in
`.scripts/buildCliReference.js` and regenerate with `npm run docs:build-cli-ref`, after a build. Editing the
page directly looks like it worked, then the `cli-ref` gate regenerates it and fails on the
diff.

### Custom React components

No custom React components at this time.

### Content style

- Documentation must follow the [Google Developer Style Guide](https://developers.google.com/style).
- The Vale linter implements these style rules.
- Describe browser support by browser, never by protocol. Users don't need WebDriver BiDi, CDP, or
  classic WebDriver to understand a feature. Say "works in Chrome; other browsers skip the step",
  not "needs a BiDi connection". This applies to docs pages, schema descriptions, and messages. ADRs
  and code comments may name the protocol.

### User-impact lens (applies to every docs change, including bot-authored PRs)

Filter every addition through: **what does the user need to know, and does it solve their pain
point?** Do not document functionality merely because it exists. The code is the record of *what
it does*. Only document things with direct user impact: something users configure, run, rely on,
or get burned by.

- When a PR (especially a Promptless one) adds a paragraph, ask whether a real user hits it.
- Cut or soften narrow edge cases and internal-mechanics detail; keep the practical "here's what
  you set and what happens."
- Prefer trimming over documenting a corner case. Rare edge cases tied to internal mechanics are
  noise, as are those tied to unmerged behavior.

This aligns with the persona/CUJ organization in [content-strategy/](content-strategy/): pages
serve journeys, not an exhaustive mirror of the code surface.

Style guide key principles:

> Tone and content
> 
> - Be conversational and friendly without being frivolous.
> - Don't pre-announce anything in documentation.
> - Use descriptive link text.
> - Write accessibly.
> - Write for a global audience.
> 
> Language and grammar
> 
> - Use second person: "you" rather than "we."
> - Use active voice: make clear who's performing the action.
> - Use standard American spelling and punctuation.
> - Put conditions before instructions, not after.
> - For usage and spelling of specific words, see the word list.
> 
> Formatting, punctuation, and organization
> 
> - Use sentence case for document titles and section headings.
> - Use numbered lists for sequences.
> - Use bulleted lists for most other lists.
> - Use description lists for pairs of related pieces of data.
> - Use serial commas.
> - Put code-related text in code font.
> - Put UI elements in bold.
> - Use unambiguous date formatting.
> 
> Images
> 
> - Provide alt text.
> - Provide high-resolution or vector images when practical.
