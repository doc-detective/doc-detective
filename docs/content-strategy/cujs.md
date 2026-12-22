# Critical User Journeys (CUJs)

A CUJ is a complete, end-to-end outcome a persona must be able to reach using Doc Detective and its
documentation. The CUJs are the organizing principle for the IA, and every page is justified by the
CUJ it serves.

Most top-level nav tracks map to one persona's set of journeys. The exception is the lead **"Test your
docs"** track, which carries **both** Wren's journeys (W1–W3) and Diego's (D1–D4). Both are testing
documentation, so they share one track. Underneath, it splits by the **interface the documented
procedure drives**: UI procedures for Wren, and CLI, code, and APIs for Diego. See
`information-architecture.md` for the page-level content set and which pages carry each CUJ.

Rosa's journeys (R1–R3) map to no track at all. They run on other people's docs sites.

---

## Wren, documentation engineer (UI procedures)

Wren's docs walk readers through a graphical interface; her journeys live in the **UI procedures**
sub-section of the "Test your docs" track.

### W1 · Stand up doc testing for my docs

Wren needs to go from zero to a working CI gate. She evaluates whether Doc Detective fits her use
case, installs it, and writes a first test, inline in a doc or as a standalone spec. She then runs it,
reads the output, adds a config file, and lands a passing CI step.

This is the anchor CUJ. It is the first thing the lead persona does, and it threads install →
authoring → config → CI in a single coherent journey.

### W2 · Stop my procedures and screenshots from rotting

Wren wants to add tests across her existing docs so that drift is caught automatically. She authors
inline and detected tests in her source files, and auto-captures fresh screenshots and video. She
recognizes when the product UI has drifted from the docs. A failing run can open an issue that hands
the failure to an AI agent. The agent suggests a fix for her to review, so small UI churn doesn't
stall the suite for long.

### W3 · Test across formats and surfaces

Wren's docs span formats (Markdown, DITA, AsciiDoc, HTML, reStructuredText, or a custom format) and her product runs on
multiple platforms and browsers. She detects and tests content regardless of source format, and
targets multiple platform and browser contexts through `runOn`. When her content lives in a CMS, she
round-trips through the Heretto integration.

---

## Diego, developer (CLI, code, and APIs)

Diego is testing docs too. The procedures in his docs are commands, code samples, and API calls
rather than UI flows. His journeys live in the **CLI, code, and APIs** sub-section of the same
"Test your docs" track.

### D1 · Verify code samples and CLI commands

Diego needs to confirm the commands and snippets in his docs actually run. He authors standalone specs
that use `runShell`, `runCode`, and `runBrowserScript`, captures the results as `outputs` or variables,
and asserts on them so a broken sample fails the build.

### D2 · Test API requests and responses

Diego needs to exercise APIs from his docs. He issues `httpRequest` calls of any method, with a body
and a response expectation, tolerating allowed variation through `maxVariation`. He validates links
with `checkLink`, and carries auth across steps with cookies and `loadVariables`.

### D3 · Generate API tests from an OpenAPI spec

Diego wants to derive tests directly from an OpenAPI definition rather than writing each one by hand,
using the `openApi` integration.

### D4 · Embed a runnable procedure for my readers

Diego, or Wren when her docs include API calls, wants readers to run a documented API procedure on the
docs page. He writes the procedure as a spec of network steps, or reuses one his CI already runs. He
loads the widget script and embeds the spec with `<doc-detective-run>`. Then he makes his API
widget-ready: CORS for the docs origin, answered preflights, and exposed response headers. Last, he
checks the page the way a reader would, with a test key.

This journey sets up the reader journeys R1–R3. Every input the reader sees comes from a `$VAR` in the
spec, and each row's text comes from a step `description`. `confirm-writes` decides whether writes ask
first. The API's CORS headers decide whether a step can reach the API at all. A
D4 page should therefore show the owner what the reader will see. It should also link to the reader
page, so the owner can point readers at it.

**Done when:** a reader with no Doc Detective knowledge runs the embedded procedure, and the same spec
passes in CI.

**Breaks when:** the API sends no CORS headers for the docs origin, or a preflight demands auth. It
also breaks when an asserted header isn't exposed, or variable names don't say what to type.

---

## Priya, CI and scale

### P1 · Add doc testing to our CI

Priya needs working recipes for the CI systems her org runs, starting with the GitHub Action. She
also needs the exit and result contract documented precisely. The `--reporters` options (json, html,
runFolder) need explaining, and the run-folder artifacts (screenshots, video, results) need surfacing
for PR review.

### P2 · Run headless and containerized at scale

Priya needs Doc Detective to run reliably in Docker and headless. That means understanding headless
contexts, `ffmpeg` recording for headless captures, and warming runtime assets with `install` and the
cache. It also means `allowUnsafeSteps` behavior in containers, and tuning `concurrentRunners`.

### P3 · Orchestrate distributed runs

Priya needs to scale beyond one machine. She runs through `doc-detective runner` and points at the
orchestration API (`integrations.docDetectiveApi`) for remote, distributed execution.

---

## Aria, AI agents (pillar)

### A1 · Author tests with an AI agent

Aria needs to wire an agent to her project and have it write tests for her. She runs `install agents`
and follows the Claude Code, Copilot CLI, or Gemini CLI integration for her tool of choice. She then
connects agent tools and MCP, and generates tests from prose.

### A2 · Keep tests healthy with an agent

Aria needs the suite to stay green with minimal babysitting. She has failing runs open an issue that
hands the failure to an agent, and lets the agent suggest repairs that she reviews. She follows best
practices for agent-authored tests so they hold up against product churn.

---

## Cole, contributor

### C1 · Contribute to Doc Detective or its docs

Cole needs to set up the project and land a change. That covers local development setup and choosing
the standard or substantial contribution flow. It also covers navigating the per-repo guides, using
the content templates, and working through the review process.

---

## Rosa, docs reader (indirect)

Rosa reads a third-party docs site that embeds the `<doc-detective-run>` widget. She isn't a Doc
Detective user, and her journeys happen on that site, not ours. The site owner's D4 work decides most
of what she sees. These journeys therefore govern three things: the text inside the widget, the
owner-facing widget pages, and the one reader page on our site. See the "Docs readers" section of
`information-architecture.md`.

### R1 · Run an embedded procedure to check the docs work

Rosa wants to know the procedure on the page works before she relies on it. She reads the steps,
fills in the inputs form, and selects **Run**. Nothing ran before she asked. She watches each step's
row resolve to `PASS`, `FAIL`, `WARNING`, or `SKIPPED`, and sees the overall result. Values one step
saves, such as an ID, carry into the later steps' requests.

**Done when:** every step passes and she trusts the procedure enough to build on it.

**Breaks when:** an input's name doesn't tell her what to type, or a step shows `SKIPPED` with no
sense of why. That happens when the spec includes an action the browser can't run, such as
`runShell`.

### R2 · Try the API with my own credentials, safely

Rosa wants to call the API with her own key without handing it to anyone but the API. Before she
types, she needs to know where the key goes. It stays in the page's memory and goes only to the URLs
shown in each step. Her browser cookies aren't sent. Fields whose names look like a key, token,
secret, password, or auth value are hidden as she types, and masked in the step details. When a step
would create, change, or delete data, the widget lists those requests and waits for her to confirm.

**Done when:** she runs the procedure with a test key and knows what the widget did with it.

**Breaks when:** the page gives her no way to learn where the key goes. It also breaks when the field
name doesn't mark it as secret, so the value shows in plain text. Or the owner turned off write
confirmation, and a write surprises her.

### R3 · Understand and act on a failing step

Rosa's run fails and she needs to know whether it's her, the API, or the browser. She opens the
failing step's request and response. A `401` or `403` points at her key or its scopes, and a `404`
points at an ID she typed. A message that the request "was blocked … or the server was unreachable"
means the browser stopped it or the API is down. She can't fix that one herself. She selects **Copy
as curl** and runs the same request in her terminal, which also tells her whether CORS was the cause.

**Done when:** she knows which input to fix, or knows the problem is the API's and who to tell.

**Breaks when:** the failure text doesn't separate "your input" from "the API's CORS setup." It also
breaks when the copied command leaves out what she needs to rerun it.

---

## Cross-cutting

### X1 · Troubleshoot a failing or flaky test

A high-traffic journey that serves Wren, Diego, Priya, and Aria. When a test fails, the user maps the
failure to the step, selector, or context that caused it, then fixes it. They handle flakiness with
the right tools, such as `maxVariation`, waits, headed versus headless, and timeouts. They then
confirm the run is green again.

This is cross-cutting. The person hitting the failure configured Doc Detective themselves, so it isn't
a separate audience. It lives in a Troubleshooting section that every track links into.
