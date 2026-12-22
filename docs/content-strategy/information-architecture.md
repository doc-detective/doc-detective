# Information architecture & content set

## IA design principle

The site is organized by **user intent**, not by document type. Each top-level track maps to a
persona's job-to-be-done. The landing page is a router asking "What do you want to do?", sending each
user into the matching track. Reference material is a **flat lookup shelf** that journeys deep-link
into. It supports navigation, it does not drive it.

**One activity, many interfaces.** Doc Detective has a single job: *test documentation*. It clicks
through a UI walkthrough, runs a documented shell command, and issues a documented API request. Every
one of those verifies that a **procedure in the docs** still works. The end-user track is therefore a
single **"Test your docs"** umbrella, organized underneath by the **kind of interface the documented
procedure drives**:

- **UI procedures**: docs that walk a reader through a graphical interface, browser or app. They
  find, click, type, fill fields, capture screenshots, and record video.
- **CLI, code, and APIs**: docs that show commands, code samples, and API calls. They use `runShell`,
  `runCode`, `runBrowserScript`, `httpRequest`, `checkLink`, and OpenAPI-generated tests.

This corrects an earlier framing bug. The IA used to split the top level into "Test your docs" **vs.**
"Test code & APIs." That read as *docs* on one side and *something other than docs* on the other.
There is no such split. Testing a code sample or an API call **is** testing the docs that document
them. The real axis is the **interface**, so both live under one "Test your docs" track as
surface-typed sub-sections.

The remaining top-level tracks are **orthogonal** to interface. They are not "another kind of doc to
test" but a different concern entirely, so they keep their own tracks:

- **Run in CI & at scale** (Priya) is an *operational* concern: where and how the suite runs.
- **Build with AI agents** (Aria) is an *authoring-method* concern. It's a first-class pillar in its
  own tab, not a sub-section of each persona.
- **Contribute** gets its own tab, kept out of the end-user tracks.

This is explicitly **not** a Diátaxis tutorial/how-to/reference/explanation split as the top-level
organizer. Diátaxis page *types* may still inform an individual page's shape, but the navigation is
sequenced by journey.

**Frontmatter requirement:** every page in `docs/fern/pages/**` must include `title` and `description`
in its frontmatter (see [`docs/AGENTS.md`](../AGENTS.md)) and avoid level-1 (`#`) headings. Author
all hand-written content pages as `.mdx`. The only exception is the generated schema reference pages
under `reference/schemas/`, which are machine output and never hand-authored. See "Never hand-edit
generated reference pages" in [`README.md`](README.md).

---

## Navigation tree

```
Home — "What do you want to do?" router + 60-second proof
│
├─ Get started                          (universal on-ramp → feeds W1)
│
├─ Test your docs                       → W1, W2, W3, D1, D2, D3, D4   [LEAD track]
│   ├─ Authoring: inline · detected · standalone   (where the test lives — surface-neutral)
│   ├─ UI procedures            (Wren)  → W2   (find/click/type, screenshots, video)
│   ├─ CLI, code & APIs         (Diego) → D1, D2, D3, D4   (runShell/runCode, httpRequest, OpenAPI, widget)
│   └─ Formats & surfaces  (cross-surface) → input formats · platforms/browsers · Heretto   (W3)
│
├─ Run in CI & at scale  (Priya)        → P1, P2, P3
│
├─ Build with AI agents  (Aria)         → A1, A2          [PILLAR — own tab]
│
├─ Troubleshoot          (X-cut)        → X1              (high-traffic)
│
├─ Reference (lookup shelf)             → Concepts/Glossary · Actions · Configuration ·
│                                          CLI · Contexts & surfaces · Selectors ·
│                                          Input formats · Schemas
│
├─ Contribute (own tab)                 → C1
└─ Support                             → Changelog (all personas) · About the run widget (Rosa: R1–R3)
```

Both surface sub-sections sit **inside** the one "Test your docs" track. A reader whose docs mix UI
walkthroughs and API calls stays in a single track. They pick the sub-section that matches the
procedure in front of them. They never have to decide whether their work counts as "docs" or as
"code & APIs."

### Fern realization (tabs vs. sidebar sections)

Six header tabs keep the bar legible while honoring "AI as a pillar" and "Contribute as its own tab":

| Header tab | Sidebar sections |
|---|---|
| **Home** | router |
| **Documentation** | Get started · Test your docs · Run in CI & at scale · Troubleshoot |
| **AI & Agents** | A1, A2 (pillar) |
| **Reference** | the lookup shelf |
| **Contribute** | C1 |
| **Support** | Support · Resources · Legal · About the run widget · Changelog |

The surface split becomes **sub-sections within the "Test your docs" sidebar section**, not separate
top-level sections. Those sub-sections are UI procedures, and CLI, code, and APIs. They are visual groupers. Page
URLs stay flat under `/docs/test-docs/…`, so moving a page between surface groups never changes its
slug.

> **Implementation status.** The nav, tabs, sections, page URLs (via explicit `slug`s in `docs.yml`),
> and redirects below are **live**. The umbrella "Test your docs" track, with the UI and CLI/code/API
> sub-sections, is in effect and `fern check` passes. Colocated assets such as the tutorials' shared
> `img/` would break. The **page files have therefore not yet been physically
> relocated** into the directories in the table below. They keep their current paths, some still under
> `pages/docs/test-code/`, while serving the new `/docs/test-docs/…` slugs. Physically moving files to
> match this map (carrying their assets) is a deferred mechanical pass. The tutorials' sample test
> specs now live as hosted Markdown under `docs/examples/watson-and-holmes/` and are referenced by URL
> rather than bundled in a downloadable zip.

### Directory mapping (Fern content paths)

| Nav section | Directory under `docs/fern/pages/` |
|---|---|
| Home (router) | `index.mdx` |
| Get started | `docs/get-started/` |
| Test your docs (UI + CLI/code/API sub-sections) | `docs/test-docs/` (CLI/code/API pages still served from `docs/test-code/` until the deferred file move) |
| Run in CI & at scale | `docs/ci/` |
| Troubleshoot | `docs/troubleshoot/` |
| Build with AI agents | `ai/` |
| Reference | `reference/` |
| Contribute | `contribute/` |
| Support | `support.mdx`, `legal/`, plus `../changelog/` (Fern changelog folder) |

---

## Content set (mapped to CUJs)

★ = launch priority (Phase 1). Every page is justified by the CUJ it serves. "(new)" marks a gap to
author; the rest are existing pages being moved or retitled.

### Get started (on-ramp): `docs/get-started/`

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Landing / router (Home) | All | ★ | Value prop, who it's for, 60-second quickstart; links to each track. |
| Introduction | All | ★ | What Doc Detective is and the Docs-as-Tests thesis. |
| Installation | W1 | ★ | Install + runtime/browser setup. |
| Core concepts | All | ★ | spec → test → step → action → context. |
| Create your first test | W1 | ★ | Inline or standalone first test, run, read results. |
| Record a test (`get-started/record-a-test`) | W1, W3, A1 | | Record clicks and typing with `doc-detective inspect` or the Recorder extension, then edit and run the spec (ADR 01288). Edit steps in the Recorder window and add more from its Inspect tab, on a page or an app (ADR 01270). Record Windows and macOS apps, Android emulator apps, and iOS simulator apps with `--app`, and set the password variables a recording types (ADR 01272, 01282). Set up a Mac to record: Xcode, Accessibility, and Input Monitoring (ADR 01282). Agents build a test step by step over the `inspect --stdio` JSON-lines protocol (A1) (ADR 01271, 01281). Absorbs the former inspector page, which redirects here (ADR 01281). |
| How testing works | W1 | ★ | Standalone vs. inline vs. detected, the three test sources. |
| Sample tests | W1 | | Worked examples. |
| Cucumber and Doc Detective (`get-started/cucumber-comparison`) | D1, W1 | | **Unlisted** (`hidden: true` in `docs.yml`): reachable by URL, not in the sidebar. Compares the two for docs, screenshot, and recording work, and links to the Gherkin format, the Cucumber recipe, and the `cucumber` reporter. |

### Test your docs: Wren (UI) plus Diego (CLI/code/API), in `docs/test-docs/`

One track for the whole doc-testing job, subdivided by the interface the documented procedure drives.

**Track foundations (surface-neutral: where the test lives)**

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Track overview / start here | W1, D1 | ★ | Frames the one job, routes by surface (UI vs. CLI/code/API). |
| Inline tests | W2 | ★ | Tests embedded in a doc source file. |
| Detected tests | W2 | ★ | Tests inferred from prose. |
| Standalone test specs | W1, D1 | ★ | `*.spec.json` files kept beside the docs, a valid authoring choice for any surface. Includes checking specs with `doc-detective validate` before a run. |
| Last verified on | W2 | | `verified-by` write-back in front matter and manni `meta` statements, plus the `badge: true` test flag. Records when a test last passed. |
| Audit test coverage | W1, W2 | | `doc-detective audit`: which procedure steps, code blocks, links, and images have a step, with no run. Procedure tiers, the `procedure` statement, and code-block tags. |

**UI procedures: Wren**

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Fill fields & UI flows | W2 | | `find`/`click`/`type`/`dragAndDrop`. |
| Find elements by image | W2 | | Authored: `/docs/test-docs/find-elements-by-image`. `elementImage` for canvases and custom-drawn controls that selectors can't reach. Its claims are pinned with `manni cite`. |
| Pages behind a sign-in (sub-section) | W1, W2 | | Authored: `/docs/test-docs/sign-in`, nav label "Find a testable sign-in". Entry point of the "Pages behind a sign-in" sub-section of UI procedures. Leads with finding a testable, reproducible sign-in. It covers what makes one testable, questions to ask engineering and QA, a "what your team has → what to use" table, and security-owner agreement. Untestable factors are a stated limit, with no manual-approval workaround. They are SMS, push, emailed codes and links, hardware keys and passkeys, and CAPTCHA. Ends with the session-vs-cookie comparison table. Issue #307. |
| Reuse a session | W1, W2 | | Authored: `/docs/test-docs/reuse-a-session` (`test-docs/sign-in-reuse-session.mdx`). "Sign in once and reuse the session": a `beforeAll` spec signs in and runs `saveState`, then each test runs `goTo` + `loadState` + `goTo`. Playwright `storageState` compatibility, and the one-site, `sessionStorage`, expiry, and sign-out limits. Behavior: ADR 01226. |
| Reuse a cookie | W1, W2, D2 | | Authored: `/docs/test-docs/reuse-a-cookie` (`test-docs/sign-in-reuse-cookie.mdx`). `saveCookie`/`loadCookie` as a full pattern, kept separate from session reuse at the maintainer's request: one named cookie through a file or an environment variable, `domain`, `overwrite`, `httpOnly`, `sameSite`, expiry. Behavior: ADRs 00123 and 01226. |
| Sign in with an authenticator app code | W1, W2, P1 | | Authored: `/docs/test-docs/authenticator-app-sign-in` (`test-docs/sign-in-authenticator-app.mdx`). `totp()` in a step's `variables`, then `type` the variable. Getting the setup key when enrolling a test account, supported settings, and a fixed non-production code. Behavior: ADR 01216. |
| Sign in through single sign-on | W1, W2 | | Authored: `/docs/test-docs/sso-sign-in` (`test-docs/sign-in-sso.mdx`). Save state on the app's site after the redirect back, plus a second file for the identity provider when a test needs it. One file per site. |
| Protect sign-in secrets and session files | P1, W1 | | Authored: `/docs/test-docs/sign-in-secrets` (`test-docs/sign-in-secrets.mdx`). CI secrets for credentials, `.gitignore`, and CI artifact paths. What masking hides and doesn't: state and cookie files, cookie variables, recordings between screenshots, iframes, and native app captures. Links to `/docs/ci/secrets` for the masking rules (ADR 01178). |
| Troubleshoot sign-in tests | W1, W2 | | Authored: `/docs/test-docs/sign-in-troubleshooting` (`test-docs/sign-in-troubleshooting.mdx`). Expired or revoked sessions, the `goTo` before and after a load, wrong site or domain, and missing or existing files. Also an expired cookie, `sessionStorage`, and a rejected TOTP code: clock skew, wrong secret, settings, or reuse. |
| Capture screenshots | W2 | ★ | Authored: `/docs/test-docs/capture-screenshots-guide`. Lead guide for the Screenshots sub-section: a single `screenshot` capture (full viewport, cropped element, padding). It also covers dark-mode and localized variants through page emulation (W3). The topic split into a Screenshots sub-section. Visual regression, automatic screenshots, and annotations each moved to their own guide (below). Its "Show stable data in screenshots" section uses `mockRequest` to fix changing data. |
| Screenshot visual regression | W2 | ★ | Authored: `/docs/test-docs/screenshot-visual-regression`. Compare a capture against a committed reference image with `maxVariation`; cloud-storage references and the SSRF guard. |
| Automatic screenshots | W2 | ★ | Authored: `/docs/test-docs/automatic-screenshots`. `autoScreenshot` captures an image after every browser-driven step; artifact paths. |
| Annotate screenshots | W2 | ★ | Authored: `/docs/test-docs/annotate-screenshots`. `screenshot.annotations` types, targets, and the `annotationDefaults` theme. |
| Record video | W2 | | Authored: `/docs/test-docs/record-video-guide`. Lead guide for the Recording sub-section: `record`/`stopRecord` and choosing an engine. Checkpoints, automatic recording, and narration each moved to their own guide (below). |
| Video visual regression | W2 | ★ | Authored: `/docs/test-docs/video-visual-regression`. `checkpoints` and `verify` guards catch visual drift and structural problems; staleness detection. |
| Automatic recording | W2 | ★ | Authored: `/docs/test-docs/automatic-recording`. `autoRecord` records every driver-based context end to end with the `ffmpeg` engine. |
| Narrate recordings | W2 | ★ | Authored: `/docs/test-docs/narrate-recordings`. The `annotate` action draws persistent on-screen annotations that appear in a recording. |
| Captions and voiceover | W2 | ★ | Authored: `/docs/test-docs/captions-and-voiceover`. `record.captions` and `record.voiceover`: lines from a step's `caption` or its prose sentence, pacing, and the config `voiceover` default. Also pronunciation files, the guessed-words hint, rebuilds under `aboveVariation`, and the English, GIF, and headless limits (ADR 01311). |
| Multiple tabs, windows & browsers | W2, W3 | | goTo `newTab`/`newWindow` + browser-session opening, `surface` session/window/tab selectors, whole-browser `closeSurface`. |
| Test native & mobile apps (experimental) | W2, D1 | | The native-app-surfaces journey, split into four per-platform experimental guides (below) that live under `docs/test-docs/native-apps/`. Each guide covers the platform's setup, one runnable worked example, the platform-specific gotchas, and where to go next. Each deep-links into the `startSurface`/`click`/`type`/`find`/`swipe` action pages and the generated reference (app-descriptor, device-descriptor) rather than duplicating them. |
| Windows app tutorial (experimental) | W1, W2 | | Authored: `/docs/test-docs/windows-app-tutorial`. End-to-end path for a reader who has never run Doc Detective. Covers install on Windows, a first Character Map test, and reading results and a failure. Then moves the test inline into a Markdown how-to that refreshes its screenshot. Ends by adapting it to the reader's own app (identifiers, UIA inspection). Deep-links to the Windows guide below for reference detail. |
| Test native Windows apps (experimental) | W2, D1 | | NovaWindows driver, executable/UWP identifiers, `runOn: ["windows"]`, UIA element mapping, window selectors, `workingDirectory` (executable-path apps only; AppUserModelID apps are rejected). |
| Test native macOS apps (experimental) | W2, D1 | | Mac2 driver, Accessibility (TCC) permission gate, `runOn: ["mac"]`, AX element mapping, `args`/`env`. |
| Test Android apps (experimental) | W2, D1 | | UiAutomator2 driver on a managed emulator, `install android`, `runOn: ["android"]`, device selection, `10.0.2.2` loopback, permission dialogs, device keys, gestures. |
| Test iOS apps (experimental) | W2, D1 | | XCUITest driver on a managed simulator (macOS host only), `install ios`, `runOn: ["ios"]`, simulator selection, WebDriverAgent build, device keys, gestures. |

**CLI, code, and APIs: Diego**

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Run shell & code steps | D1 | ★ | `runShell` / `runCode` / `runBrowserScript`, outputs. |
| Check output that changes on every run | D1, D2 | | Authored: `/docs/test-docs/check-output-meaning` (`test-code/check-output-meaning.mdx`), in the CLI, code & APIs sub-section. `runShell.stdio.semanticMatch` judged by a decision model (ADR 01312). Covers the statement, the first-run download, the four verdicts and their messages, and `outputs.semanticMatch`. Then `httpRequest` `response.semanticMatch` by field or body (ADR 01313), a decision server through `integrations.inference`, and the skip and fail causes. Examples are illustration-only, because a real check needs model weights or a server. |
| HTTP & API testing | D2 | ★ | `httpRequest`, `checkLink`. |
| Authenticate API requests | D2, P1 | | Authored: `/docs/test-docs/api-authentication` (`test-code/api-authentication.mdx`), in the CLI, code & APIs sub-section. Bearer and basic `Authorization` headers on `httpRequest` and `checkLink`, and a token from a sign-in request saved with step `variables` in a `beforeAll` spec and reused as `$NAME`. |
| Run a mock backend for API tests | D2 | | Authored: `/docs/test-docs/mock-backend`. Recipe: start a mock server (Prism, json-server) as a `startSurface` `process` surface with `waitUntil`, point `httpRequest` at it, stop it with `closeSurface`. Inline test uses a dependency-free Node stand-in (`mock-api-server.cjs`). |
| Run an existing Karate suite | D2 | | Authored: `/docs/test-docs/karate-suite`. Recipe (Karate 2.x): `runShell` runs `karate run -f karate:jsonl` and gates on `exitCodes`, then reads the `SUITE_EXIT` summary from `karate-events.jsonl` into step `variables` with the built-in `jq()` (no jq install). Explains Karate for API contracts vs. Doc Detective for doc procedures, screenshots, and recordings. Inline test uses labeled stub commands (no Java in the docs suite). |
| Cookies & variables | D2 | | `saveCookie` / `loadCookie` / `loadVariables` / outputs. |
| mockRequest action | D2, W2 | | Authored: `/docs/actions/mockrequest`. Answer browser requests with a fixed response, a sequence of responses (`responses`), or a replayed HAR file (`harPath`). Use it for stable screenshots, polling pages, and error states. Chrome only; Firefox and Safari skip. |
| checkFile action | W2, D1 | | Authored: `/docs/actions/checkfile`. Wait for a finished file or browser download and check its text. "Check a download" leads; downloads land in the run folder. `download` works in desktop Chrome and Firefox; Safari skips. |
| Generate tests from OpenAPI | D3 | | `openApi` integration. |
| Embed a runnable API procedure in your docs | D4, W1 (readers: R1, R2) | | Authored: `/docs/test-docs/embed-api-widget` (`test-code/embed-api-widget.mdx`). The `<doc-detective-run>` widget (ADR 01299). Load the script and embed a spec by `src` or inline. Covers the attributes, what readers see, the security model, and the limits (only `httpRequest`, `checkLink`, `wait`; other actions `SKIPPED`). Written for the site owner (Diego, or Wren). The owner learns Rosa's experience from its "What readers see" and "How the widget protects readers" sections. It links to the reader page, so owners can point readers there. |
| Make your API widget-ready | D4 (readers: R3) | | Authored: `/docs/test-docs/widget-ready-api` (`test-code/widget-ready-api.mdx`). CORS for the widget's direct transport: `Access-Control-Allow-Origin`, preflight with `Allow-Methods` and `Allow-Headers`, `Access-Control-Expose-Headers` for header assertions, no cookies, and how to diagnose a blocked request. Owner-facing. It fixes the "blocked or unreachable" failure that R3 readers can only report. |

**Formats and surfaces, cross-surface (W3 anchor)**

These pages apply equally to UI and CLI/code/API tests; W3 is the CUJ anchor, not a Wren-only label.

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Input formats (overview + Markdown/DITA/AsciiDoc/HTML/reStructuredText/Custom) | W3 | ★ | Applies to every surface. |
| Gherkin (`input-formats/gherkin`) | D1, W3 | | Authored: `/docs/test-docs/input-formats/gherkin`. Runs `.feature` files: scenarios as tests, the step-phrase table, doc strings and data tables, tags, emulation steps, inline statements. Deep-links to action pages and contexts. Behavior: ADR 01235. |
| Includes (`input-formats/includes`) | W3, W1 | | Authored: `/docs/test-docs/input-formats/includes`. Include resolution during detection (AsciiDoc, MkDocs, mdBook, Fern, MDX imports, reStructuredText, custom `includeStatements`), partials, `location.file`, guard warnings, `resolveIncludes` opt-out. DITA reuse links to the DITA page. Behavior: ADR 01212. |
| Selectors (`input-formats/selectors`) | W3 | | Structure-aware `markup` definitions and `inlineStatements.in`; deep-links to the `fileTypes` reference. |
| Test across platforms & browsers | W3 | ★ | contexts / `runOn`; links to Reference. |
| Heretto integration | W3 | | |
| Hand off test failures to an AI agent *(shared with A2)* | W2 | | Lives in AI & Agents. |

### Run in CI and at scale: Priya, in `docs/ci/`

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Track overview / start here (new) | P1 | ★ | |
| CI/CD: GitHub Action recipe | P1, P3 | ★ | Its "Split a run across machines" section serves P3: `--shard` across a matrix (ADR 01275). Its "Run only the tests a pull request affects" section serves P1: `--changed` and `--related` (ADR 01295). |
| CI/CD: Link tests to the code they cover (`docs/ci/citations`) | P1, W2 | ★ | Citations let `--changed` run tests when the code they describe changes, and skip them when it doesn't. Uncited tests run on every change. Covers where citations live and what to cite. Also covers finding uncited tests in `--changed` and `audit`, and running PRs with `--changed` beside nightly full runs (ADR 01295). |
| AI issue mentions | P1 | | Authored: `/docs/ci/issue-mentions`. The Action's `issue_mentions` and `issue_prompt` inputs (deprecated aliases `integrations` and `prompt`). Moved from `/docs/test-docs/integrations`, whose title collided with the config's `integrations` key. |
| CI recipes for other platforms (new) | P1 | | Fills the GitHub-only gap. |
| Run in GitLab CI/CD | P1, P2 | | Authored: `/docs/ci/gitlab`. A `.gitlab-ci.yml` job on `node:24` that installs browser libraries and fails the pipeline through the CLI's exit code. It publishes `junit.xml` to the merge request test widget. It caches the runtime and browsers, keyed on OS and CPU, Node.js major, and Doc Detective version. Verified in a `node:24` container. Gauges GitLab demand before a CI/CD component (#685). |
| Run Doc Detective from a Cucumber suite | P1, D1 | | Authored: `/docs/ci/cucumber`. Calls `runTests()` from a cucumber-js step definition and a `BeforeAll` hook, and points to the CLI's `--reporters` for JUnit or HTML output. Inline tests run the sample in `test/core-artifacts/cucumber-recipe/`. |
| Reporters & artifacts (new) | P1 | ★ | terminal/json/html/runFolder + run-folder layout. |
| Docker & headless (new) | P2 | ★ | |
| Keep secrets out of logs, reports, and captures | P1, D2 | | Authored: `/docs/ci/secrets`. Masking of environment variable values in every output, `publicVariables` at each level, the masked forms, and the limits (ADR 01178). |
| Upgrade to Doc Detective 5 (new) | P1, W1 | | Every 5.0 breaking change: what changed and what to do. |
| Concurrency & performance (new) | P2 | | `concurrentRunners`, recording serialization. |
| Orchestrate distributed runs (new) | P3 | | `doc-detective runner`, orchestration API. |

### Build with AI agents: Aria (pillar), in `ai/`

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Overview | A1 | ★ | Frames the pillar. |
| Author tests with agents (Claude Code / Copilot / Gemini / Other) | A1 | ★ | |
| Agent tools & MCP (new) | A1 | ★ | |
| Hand off test failures to an AI agent | A2 | ★ | Authored: `/ai/ai-agents/hand-off-failures`, retitled from "Self-healing documentation", which overclaimed. The Action opens an issue on failure and mentions an agent that suggests a fix. Redirects from `/ai/ai-agents/self-healing` and `/docs/get-started/self-healing`. |
| Best practices for agent-authored tests (new) | A2 | | |
| Doc Detective vs. Playwright | A1 | | **Hidden, agent-facing.** Authored: `/ai/ai-agents/doc-detective-vs-playwright`. It sits in a hidden section in `docs.yml`, with `hidden: true` and `skip-slug: true` on the section. That keeps it out of the sidebar, and it stays reachable by URL and as Markdown at the `.md` URL. Fern leaves hidden pages out of `llms.txt`, including pages in a hidden section. So agents find it through an `<llms-only>` link on the home page and the AI & Agents overview. Only the Markdown output shows that link. A decision aid for agents and readers choosing a tool for doc testing, screenshots, and recordings. Describe only what ships on `main`. |

### Troubleshoot, cross-cutting: `docs/troubleshoot/`

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Troubleshoot a failing or flaky test (new) | X1 | ★ | Error → step/selector/context → fix → re-run; flakiness tools. |

### Docs readers: Rosa (indirect), off-site first

Rosa reads someone else's docs site and meets Doc Detective only as the `<doc-detective-run>` widget.
She almost never visits this site. Reader content therefore lives in three places, in this order of
reach:

1. **Inside the widget.** The only text every reader sees: the status line ("Ready. Nothing runs
   until you select Run."), field labels, the write confirmation, step results, and failure messages
   in `src/widget/` and the portable core. Treat those strings as reader-facing docs under this
   strategy. Each must make sense with no link followed. A failure message should say whether the fix
   is the reader's (an input) or the API owner's (CORS). Changing them is a code change with its
   own ADR and tests.
2. **The site owner's page.** The owner, through D4, writes the procedure, names the inputs, and
   explains them. The owner-facing widget pages tell owners what readers see so they can do that well.
   This strategy doesn't govern the owner's site.
3. **One reader page on this site**, the row below. It answers the trust questions a careful reader
   asks before typing a key, and the failure questions after a run. It sits in the **Support** tab
   beside the telemetry page, another trust page, and not in the Documentation tab, which serves Doc
   Detective users. Its slug is short and stable so owners, and later the widget, can link to it.

No reader troubleshooting track, no reader tab, and no reader pages beyond this one. An API's own
errors and fixes belong in the owner's docs. Every widget shows an "About this widget" link to the
reader page, so layer 3 is reachable without the owner's help. Keep its `/run-widget` slug stable.

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| What happens to your key in a Doc Detective widget | R1, R2, R3 | | Authored: `/run-widget` (`docs/test-code/run-widget-readers.mdx`), in the Support tab, sidebar "About the run widget." For readers, not Doc Detective users: assume no Doc Detective knowledge and link out only to the introduction. Covers what runs where, and what happens to a typed key: memory only, cookies omitted, and secret-name masking. Also covers no automatic runs, write confirmation, a failure table, and **Copy as curl** placeholders. Describe only what the widget does today. Source of truth: `src/widget/element.ts`, `helpers.ts`, and `browserHost.ts`. |

### Reference (lookup shelf supporting all journeys): `reference/`

| Page | CUJ | ★ | Source of truth |
|---|---|---|---|
| Glossary | All | ★ | n/a |
| Core concepts / data model | All | ★ | schemas |
| Actions (one page per action, 24) | All | ★ | `step_v3.schema.json` + per-action schemas; `src/core/tests/*.ts`. `saveState` and `loadState` (W1, W2) serve the sign-in journey; the cookie pages point to them for a whole sign-in. `upload` (W2) covers procedures that choose a file. `includeSteps` (W2, W3) reuses steps across specs, and the tests overview's "Reuse steps across tests" section says when to use it instead of `before`, `after`, or `loadState`. `find` holds the "Elements inside an iframe" section (W2) that `click`, `type`, and `upload` link to. |
| Configuration (`config_v3`), **generated** | W1, P1 | ★ | `reference/schemas/config.mdx`, generated by `buildSchemaReferencesV4.js` from the `config_v3` schema. **Do not hand-author.** See "Generated reference pages" below. |
| CLI commands and flags, **generated** | All | ★ | `reference/cli.mdx`, generated by `buildCliReference.js` from the commander command tree in `src/cliProgram.ts` and the `config_v3` schema. **Do not hand-author.** See "Generated reference pages" below. |
| Contexts and surfaces (platforms/browsers/`runOn`), **generated** | W3, P2 | ★ | `reference/schemas/context.mdx` (generated). A thin journey-facing wrapper page may link to it. |
| Selectors (CSS, XPath) | W2, D1 | ★ | n/a |
| Docs as tests (`reference/docs-as-tests/`): one procedure per example shown as prose, detected, inline, and standalone tests, in every input format | W2, W3, D1, A1 | | Example files in `docs/docs-as-tests/examples/<example>/`, or `docs/docs-as-tests/config-examples/<example>/` for an example with its own `doc-detective.json`, outside `fern/pages` so the main docs run skips them. `checkDocsAsTests.js` confirms the variants resolve to the same steps. `docs-as-tests.yml` runs them through the Doc Detective Action on Linux and Windows. `buildDocsAsTestsSnippets.js` (`npm run docs:build-docs-as-tests`) **generates** each page's tabs into `reference/docs-as-tests/examples/<example>/_variants.mdx`. `docsAsTestsCoverage.js` (`npm run docs:coverage-docs-as-tests`) reports schema fields and release-history forms no example uses. Example pages: navigation and interaction, interaction options, HTTP and code, screenshots and recordings, annotation options, recording options, sessions and surfaces. Control and structure pages: data and control flow, step routing, test routing, test structure. Other pages: overview, formats, custom detection. Fern can't build a page with too many examples: it stops with "Maximum call stack size exceeded". Split a page that stops rendering in the PR's docs preview. |
| Input formats reference | W3 | | `fileTypes` in `config_v3` |
| Schemas (auto-generated) | All | ★ | `src/common/dist/schemas` via `buildSchemaReferencesV4.js` |

#### Generated reference pages (do not hand-edit)

The `reference/schemas/*.mdx` pages are **generated by a script**. That includes `config.mdx`,
`context.mdx`, and every per-action schema. The generator is
[`docs/.scripts/buildSchemaReferencesV4.js`](../.scripts/buildSchemaReferencesV4.js) (run with
`npm run docs:build-schema-refs`), which reads this repo's committed `doc-detective-common` schema
bundle and emits the field/type/default tables.

- **Never hand-edit a `reference/schemas/*.mdx` page.** To change its content, change the JSON schema in
  [`src/common/src/schemas/src_schemas/`](../../src/common/src/schemas/src_schemas/) (its `description`,
  `default`, `examples`, `enum`, etc.) and re-run the generator. Edits made by hand are overwritten on
  the next generation.
- There is **therefore no separate hand-authored "Configuration reference" page**. The generated
  `config.mdx` *is* it. The Reference shelf links to the generated pages, and journey pages deep-link
  into them.
- **Generator.** The generator is [`docs/.scripts/buildSchemaReferencesV4.js`](../.scripts/buildSchemaReferencesV4.js),
  run via `npm run docs:build-schema-refs`. It reads this repo's committed schema bundle and writes
  the Fern pages. A CI drift check (`.github/workflows/docs-schema-refs.yml`) fails the build if the
  committed pages don't match the regenerated output.
- The **CLI reference** (`reference/cli.mdx`, slug `/cli`) is *not* schema-driven, so the schema
  generator doesn't produce it. It has **its own small generator**,
  [`docs/.scripts/buildCliReference.js`](../.scripts/buildCliReference.js), run with
  `npm run docs:build-cli-ref` after `npm run compile`. It reads the
  compiled commander command tree from `dist/cliProgram.js`. That tree holds the run flags from
  `src/cliOptions.ts` and the `lsp`/`debug`/`install` command builders. It also reads run-flag defaults
  from the committed `config_v3` schema bundle. The CLI declares no flag defaults, because it overlays
  flags onto the schema-validated config. Like the schema pages it
  is **generated, not hand-edited**. Change the CLI source or the schema, then re-run the generator. A
  CI drift check ([`.github/workflows/docs-cli-ref.yml`](../../.github/workflows/docs-cli-ref.yml))
  fails the build if the committed page doesn't match the regenerated output.

### Contribute (own tab): `contribute/`

Existing 18 pages (guides, content templates, repo guides) keep their content. They move to a
dedicated tab so they don't sit inside the user-facing Documentation tab.

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Onboarding checklist | C1 | | `/contribute/contribute/onboarding`. An ordered first-contribution checklist for code and docs contributors. It runs from joining the project to review, with setup and PR rules taken from `CLAUDE.md`. Modeled on the AsyncAPI docs onboarding checklist (issue #67). Links into the other Contribute pages rather than repeating them. |

### Support: `support.mdx`, `legal/`, `../changelog/`

Support · Resources · Legal / Privacy policy · Telemetry and data collection · Changelog. The telemetry page
covers what anonymous telemetry Doc Detective collects and how to turn it off. It's a cross-cutting
trust concern that serves all personas.

| Page | CUJ | ★ | Notes |
|---|---|---|---|
| Changelog | All | | Authored: `/support/changelog`. Fern changelog in `docs/fern/changelog/`, not `pages/`: one `YYYY-MM-DD.mdx` file per release day, one `## vX.Y.Z` heading per release, from v3.0.0 on. Each entry is user-facing: new features, then behavior and breaking changes, then notable fixes. A release with no user-facing change gets "Maintenance release; no user-facing changes." Majors link their upgrade guide. Hand-written from the repo-root `CHANGELOG.md` (semantic-release output), which stays the commit-level record. Serves every persona deciding whether to upgrade. |

---

## Page mapping (current → proposed)

Nothing is dropped.

| Current location | Proposed location |
|---|---|
| Home / Welcome | Home (router) |
| Docs / Introduction | Get started / Introduction |
| Get started / Installation | Get started / Installation |
| Get started / Concepts | Get started / Core concepts (canonical copy in Reference) |
| Get started / Create your first test | Get started |
| Get started / Sample tests | Get started / Sample tests |
| Get started / CI | Run in CI & at scale / GitHub Action recipe |
| Get started / Integrations | Split: Heretto→Test your docs (Formats & surfaces); OpenAPI→Test your docs (CLI, code & APIs); orchestration→CI |
| Get started / Self-healing | AI & Agents / Hand off failures (linked into Test your docs) |
| Get started / Resources | Support / Resources |
| Agent tools / * | AI & Agents (pillar) |
| Configuration / Contexts | Reference / Contexts & surfaces |
| Tests / Overview | Get started / How testing works |
| Tests / Standalone | Test your docs / CLI, code & APIs |
| Tests / Inline, Detected | Test your docs (foundations) |
| Input formats / * | Test your docs / Formats & surfaces / Input formats |
| Integrations / Heretto | Test your docs / Formats & surfaces |
| Test code & APIs / * | Test your docs / CLI, code & APIs (the separate "Test code & APIs" track is dissolved into this sub-section) |
| Actions / * (17) | Reference / Actions (folder unchanged) |
| Selectors / CSS, XPath | Reference / Selectors |
| Contribute / * (18) | Contribute (own tab) |
| Legal / Privacy policy | Support / Legal |
| Tutorials / Set up your test environment | Run in CI & at scale |
| Tutorials / Fill fields | Test your docs / UI procedures |
| Tutorials / Capture screenshot, Record video | Test your docs / UI procedures |
| Reference / Glossary | Reference / Glossary |
| Reference / Schemas | Reference / Schemas (folder unchanged) |

The standalone *Tutorials* tab dissolves into the audience tracks. The former top-level *Test
code & APIs* track folds into "Test your docs" as the **CLI, code, and APIs** sub-section. The
`actions/` and `reference/schemas/` folders stay in place, which avoids churning the ~67
auto-generated pages.

---

## Source-of-truth mapping

Reference pages must never contradict the source code. **Schema-derived reference pages are generated,
not hand-written** (see "Generated reference pages" above): change the schema and re-run the generator.
The "source of truth" for those rows is the schema; the page is an artifact.

| Reference page | Generated? | Source of truth |
|---|---|---|
| Configuration (`config.mdx`) | yes (`buildSchemaReferencesV4.js`) | [`config_v3.schema.json`](../../src/common/src/schemas/src_schemas/config_v3.schema.json) |
| Contexts & surfaces (`context.mdx`) | yes | `context_v3.schema.json` |
| Actions (per-action `*.mdx`) | yes | per-action schemas in [`src/common/src/schemas/src_schemas/`](../../src/common/src/schemas/src_schemas/) |
| All other `reference/schemas/*.mdx` | yes | the corresponding schema |
| CLI commands & flags (`cli.mdx`) | yes (`buildCliReference.js`) | [`src/cliOptions.ts`](../../src/cliOptions.ts), the command tree in [`src/cliProgram.ts`](../../src/cliProgram.ts), and `config_v3` for defaults |
| Action prose pages (`docs/actions/*.mdx`) | no (hand-written) | [`src/core/tests/`](../../src/core/tests/) + the action schema |
| Reporters & artifacts | no (hand-written) | [`src/reporters/`](../../src/reporters/) |
| GitHub Action (`docs/ci/github-action.mdx`) | no (hand-written) | [`action.yml`](https://github.com/doc-detective/github-action/blob/v2/action.yml) in doc-detective/github-action, at the `v2` tag the docs pin |

---

## Phased rollout

- **Phase 1, Launch (★):** content-strategy dir; Home router; Get started on-ramp. Then the "Test
  your docs" track: foundations, UI and CLI/code/API sub-sections, and their ★ pages. Then the CI
  track overview and ★ pages; AI pillar ★ pages; and Troubleshoot. Finally the full Reference shelf,
  including the two net-new pages (Configuration, CLI). Redirects for every moved slug.
- **Phase 2, Depth:** remaining per-track pages (other CI recipes, concurrency, orchestration,
  OpenAPI, agent best-practices, record/fill-fields polish).
- **Phase 3, Polish:** prose-quality pass per page, plus cross-persona refinements.

---

## Journey walk-through test

Before declaring any ★ CUJ complete, follow all of its linked pages from start to finish and confirm:

1. The persona reaches the stated outcome without leaving the track (except deliberate Reference
   lookups).
2. Every code example resolves and, where possible, is covered by a `*.spec.json` the docs' own
   Doc Detective run executes.
3. Every page has `title` and `description` frontmatter.
