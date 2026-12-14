# Personas

Six concrete personas, one per audience. Each writing task should be anchored to the persona(s) it
serves. Names are chosen so the Critical User Journey codes are mnemonic (W / D / P / A / C / R). See
`cujs.md` for the end-to-end journeys each persona must complete.

---

## Wren, Documentation Engineer (LEAD persona)

Wren owns a large docs-as-code site for a platform product. She is fluent in Markdown, YAML, Git, and
reading a CI config. She is not a JSON Schema expert and doesn't want to hand-write test internals.
Her docs mostly walk readers through a **graphical interface**. She therefore lives in the
**UI procedures** sub-section of the "Test your docs" track. Diego uses that same track for CLI,
code, and API docs.

**Goal:** every procedure, UI flow, and screenshot in the docs stays accurate as the product ships.

**Pains:**
- A UI change silently breaks a documented procedure; nobody notices until a reader files an issue.
- Screenshots go stale and no longer match the product.
- Metadata and steps drift as the team and the product grow, but she has no enforcement mechanism.
  She has only review fatigue.

**How she uses Doc Detective:** writes inline or detected tests in her source files, runs them
locally, and wires a CI gate. She lets the tool auto-capture fresh screenshots and video. She returns
when adding coverage, supporting a new platform or browser, or tightening the suite.

**Why she is the lead persona:** she is the primary adopter and touches every layer. That covers
authoring tests, contexts, configuration, recording, and CI. Her anchor journey (W1) threads install →
authoring → contexts → CI in a single coherent path.

---

## Diego, Developer and SDK/API Engineer

Diego maintains code samples and API reference content. He has high technical proficiency and scripts
freely. He does the same job as Wren, keeping the docs correct. The procedures in his docs drive a
**terminal or an HTTP endpoint** rather than a UI. He therefore lives in the **CLI, code, and APIs**
sub-section of the shared "Test your docs" track.

**Goal:** prove that every sample, command, and API call documented in the docs works against the real
product.

**Pains:**
- Code samples drift from the SDK as it changes.
- API responses change shape and the documented examples quietly become wrong.
- He has no fast, repeatable way to assert that a doc's commands still run and still produce the
  expected output.

**How he uses Doc Detective:** authors standalone `*.spec.json` files. He uses `runShell`, `runCode`,
and `runBrowserScript` to execute commands and scripts, and `httpRequest` and `checkLink` to exercise
APIs. He captures `outputs`, asserts on them, and generates API tests from an OpenAPI spec.

---

## Priya, Platform and CI Engineer

Priya maintains CI/CD infrastructure for many repos across a mix of platforms. She automates
everything and optimizes for low per-repo maintenance.

**Goal:** drop in a doc-testing gate that runs identically everywhere, headless, and feeds results
into existing tooling without custom glue per repo.

**Pains:**
- Browser and display setup in CI is fiddly; headless runs go flaky.
- Per-tool config sprawl: a different recipe for every checker.
- She needs stable, documented reporters and exit behavior, plus artifacts (screenshots, video, JSON)
  that flow into PR review and dashboards.

**How she uses Doc Detective:** runs the GitHub Action or `doc-detective runner` in Docker. She sets
`--reporters json/html`, tunes `concurrentRunners`, and warms the cache with `install`. She can also
point at the orchestration API for distributed runs. She returns when adding a CI platform, or when
output formats change.

---

## Aria, AI-assisted Docs Author (PILLAR persona)

Aria writes and maintains docs with a coding agent in the loop. She is comfortable directing an agent
but wants the agent to do the mechanical test authoring.

**Goal:** generate and maintain Doc Detective tests from prose without hand-writing JSON, and keep them
green as the product changes.

**Pains:**
- Hand-authoring step JSON is tedious and error-prone.
- Tests break on minor UI churn and someone has to babysit them.
- She is unsure how to wire an agent or an MCP server to her project so the agent has the right tools
  and context.

**How she uses Doc Detective:** runs `install agents` and works through the Claude Code, Copilot CLI,
or Gemini CLI integrations. She connects agent tools and MCP, and hands failing tests to an agent
that suggests repairs. She follows best-practice prompts for agent-authored tests.

---

## Cole, Open-source Contributor (secondary)

Cole wants to fix a bug, add a feature, or improve the docs of Doc Detective itself. He has medium-to-
high proficiency but low context on the project's multi-repo layout.

**Goal:** set up the repo, follow the contribution and review process, and land a change.

**Pains:**
- The project spans several repos (core, common, action, docs) and it's unclear where a change goes.
- Local-development and test steps aren't obvious to a newcomer.

**How he uses Doc Detective:** follows the local-development guide and picks the standard or
substantial contribution flow. He consults the per-repo guides and content templates, then works
through the review process.

---

## Rosa, Docs Reader (indirect persona)

Rosa is a backend developer at a company that's integrating Acme's payments API. She's reading
Acme's API docs, which embed a `<doc-detective-run>` widget beside the "Create a refund" procedure.
She has never heard of Doc Detective, and she won't go looking for it. Acme's docs team, a Diego,
put the widget there for her.

**Goal:** confirm that the documented procedure works, with her own test key, before she writes code
against it.

**Pains:**
- Docs examples that don't run as written, and no quick way to tell whether the docs or she is wrong.
- Setting up an API client, environment variables, and auth just to try one call.
- Being asked to paste a key into a web page with no word on where the key goes.
- A failure that says only "Network Error". She can't tell whether her key is wrong, the API is
  down, or the browser blocked the request.

**Context:** she arrives from a search result or a link in Acme's own guide, and she may not be signed
in to anything. She reads the page, fills in the inputs form, and selects **Run**. Then she reads one
row per step, each marked `PASS`, `FAIL`, `WARNING`, or `SKIPPED`. She opens the request and response
on a step that fails. She copies a step as curl to retry it in her terminal or reuse it in her code.
When a step writes data, the widget lists the requests and asks her to confirm before it sends
them. Today the widget runs Doc Detective specs made of network steps. Arazzo workflows, OpenAPI
operations, and conditions and routing between steps are being added. The procedures she runs will
get longer and branch. That makes knowing *which* step failed, and why, matter more.

**Quote:** "Before I put my key in that box, tell me where it goes. And if it fails, tell me whether
it's me or you."

**Success signals:**
- She runs the procedure on the page and sees every step pass with her own values, in under a minute.
- She knows before she types that her key stays in her browser and goes only to the API shown in
  each step.
- When a step fails, she can tell which input was wrong. Or she can tell that the API blocked the
  request, and that the site owner needs to fix it.
- She leaves with a working curl command and doesn't file a support ticket.
