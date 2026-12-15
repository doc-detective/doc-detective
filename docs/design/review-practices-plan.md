# Plan: adopt the Claude Code team's review practices

Source: "How the Claude Code team does code review" (claude.dev blog, 2026-10-15).
Status: **decisions recorded 2026-12-14**. Phases 1 to 3 are implemented. Phase 1 is ADR 01290 and Phase 2 is ADR 01291. Phase 3 is ADR 01292 (tiers and the `all-checks` gate) and ADR 01293 (the merge queue). Phase 4 is ADR 01294. ADR 01292's tier table replaces items 12, 14, and 15 below. Item 10's formatter hook is skipped: the repo has no formatter. Item 6 is a ruleset change a maintainer applies in GitHub settings. See [Decisions](#decisions).

Goal (from the post): least human review time per PR **without** raising revert or incident rates.

## Where we are today

| Area | Current state | Gap |
|---|---|---|
| AI review | `claude-pr-review.yml`: one Sonnet 4.6 pass, Blocking/Important/Nit, posts APPROVE/REQUEST_CHANGES | Single pass, no finding verification, no Pre-existing tag, no round cap, no diff-only re-review. **Prompt is copied from another project**: it asks about Supabase RLS and `checkSession`, neither exists here. Its APPROVE is a bot approval. |
| Copilot review | Ruleset `main` runs Copilot review on push | Overlaps Claude review; doubles noise for agent authors |
| Security review | None | Whole layer missing |
| Required checks | `lint` + 4 test shards + coverage ratchet | Fixtures, Windows/macOS, build/pack not required. `strict` is off, so PRs merge on stale main |
| Approval | 1 approval, `require_code_owner_review: true` | **No CODEOWNERS file exists**, so code-owner review is a no-op. `dismiss_stale_reviews_on_push: false`, `required_review_thread_resolution: false`. Admins bypass always |
| Instructions | Long `CLAUDE.md` + 5 `AGENTS.md` | No `REVIEW.md`. CLAUDE.md is long; post says keep it short and link out |
| PR template | None | No Testing / Risk / How-to-revert sections |
| Release | semantic-release, `feat/**` → `next` → `main` channels | Already staged. No feature-flag system (likely YAGNI for a CLI) |
| Feedback loop | None | No incident/revert eval set, no review metrics |

## Phase 1: fix what's broken and cheap (1–2 days)

1. **Rewrite the review prompt for this repo.** Drop Supabase/`checkSession`. Point it at `REVIEW.md` (item 3). Add the post's output rules. Every finding cites file:line evidence. The summary opens with a count and says "nothing to fix" plainly. Cap nits, for example at 3. Tag each finding **Important / Nit / Pre-existing**. For bug fixes, check the root cause.
2. **Stop the bot approving.** Submit `COMMENT` or `REQUEST_CHANGES` only, never `APPROVE` (post: an agent's approval never counts as a person's).
3. **Add `REVIEW.md`** (repo root). Short. Defines failure per area. Runner: "a step passes when it should fail". Schemas: "a config that validated now doesn't", or the reverse. Docs: "it lies". CI workflows: "it misroutes or skips a gate". Fixtures: "FAIL or zero-spec". Paths to skip: generated schemas/types, lockfiles, `dist/`. Seed it from repeated comments in the last ~30 merged PRs.
4. **Add `.github/CODEOWNERS`.** Makes the existing `require_code_owner_review` real. Owners on: `.github/workflows/**`, `.releaserc.json`, `scripts/sync-common-version.js`, `src/runtime/**` (installers), `bin/**`, `src/common/src/schemas/**` (public contract), `package.json`. Item 14 later widens this to `*` minus the Low paths.
5. **PR template** `.github/pull_request_template.md` with **Testing** (commands run + output), **Risk** (tier, see Phase 3), and **How to revert**. It also carries the ADR / fixtures / docs-impact checklist from CLAUDE.md.
6. **Ruleset tweaks**: `dismiss_stale_reviews_on_push: true`, `required_review_thread_resolution: true`, and remove the `copilot_code_review` rule so Claude is the only AI reviewer. Admin bypass stays.

## Phase 2: make AI review trustworthy (about 1 week)

7. **Security review layer.** Add `anthropics/claude-code-security-review` as a separate workflow. Its open threads block merge via item 6's thread-resolution rule. Dismiss false positives by resolving with a reason.
8. **Multi-agent review with verification, inside the GitHub Action.** Keep `claude-pr-review.yml`. Restructure the prompt into two stages. First, parallel finder subagents (allow the `Task` tool) each take one lens: correctness, contracts/schemas, tests and fixtures, or CLAUDE.md and `REVIEW.md` conformance. Second, separate verifier subagents each try to disprove every candidate. Only findings a majority confirm get posted, ranked by severity. Drop style-only, diagnostic, and cleanup-only findings. Effort by path: more finders and a stronger model for `src/core/**`, `src/runtime/**`, `.github/workflows/**`; a single pass for docs-only diffs. Before/after on the eval set (item 19) decides whether the extra cost stays.
9. **Convergence controls.** Already half-started (uncommitted Promptless loop fix on this branch).
   - Round counter: count prior Claude reviews on the PR; after 3, post "step back and reconsider the approach" and stop requesting changes.
   - After round 1, re-review **only the diff since the last reviewed commit**.
   - Never repeat a finding already posted; flag the bug *class* so the author fixes every instance.
   - Pre-existing findings don't block and don't trigger `@Promptless`.
10. **Pre-PR self-review for agents.** Add to CLAUDE.md "before opening a PR": run tests + build and paste output, run `/code-review` and `/security-review` locally (or a fresh-context subagent), run `/simplify`. Add a hook that runs the formatter/linter on edit.
11. **Trim CLAUDE.md.** Every review loads it. Move long sections (CLI flag pattern, fixtures detail) into the nearest `AGENTS.md` or `docs/maintenance/` and link. Have the reviewer flag CLAUDE.md lines that went stale.

## Phase 3: risk-tiered approval and merge queue (1–2 weeks)

12. **Write down tiers** (ADR, set by the change not the author, start strict):
    - **Low**: no human, **only when every CI check on the head commit passed**, not just the required ones. Paths: `docs/**` content, typo/copy, test-only, fixtures-only.
    - **Medium** (1 human): ordinary `src/**` changes.
    - **High** (2 humans, or 1 owner + explicit sign-off for a small team): workflows, release config, installers/runtime, schemas, auth/telemetry.
13. **"All CI green" gate.** New required check `all-checks`. It waits for every other check run and status on the head SHA, and on the `merge_group` SHA. It fails if any concluded `failure`, `cancelled`, `timed_out`, or `action_required`. `success`, `skipped`, and `neutral` pass, so path-filtered fixture bundles ([ADR 01055](../../adrs/01055-path-filtered-fixture-bundles.md)) that skip don't block. It ignores itself and the Claude review job, which reports through review threads instead. Required for every tier, so Medium and High also need full CI.
14. **Enforce tiers without a bot approval.** Set `required_approving_review_count: 0`. `CODEOWNERS` gives `*` to maintainers, then lists the Low paths with no owner. Code-owner review is then required for every PR that touches an owned file. A Low-only PR needs no approval, but it still needs `all-checks`, the security review, and resolved threads. High paths get a ruleset `required_reviewers` rule with `minimum_approvals: 2`. Any `.github/workflows/**` change always needs a person. Escalate to Claude Approvals (`.claude/approvals.yml`) only if path rules prove too coarse.
15. **Trusted authors.** Low tier only for maintainers. A PR from anyone else needs a maintainer approval, through a small check that fails until a maintainer approves. On an agent-authored PR, the person who directed the agent is the required reviewer.
16. **Re-approval on unvouched commits.** Covered by `dismiss_stale_reviews_on_push` (item 6) plus `require_last_push_approval: true`.
17. **Merge queue.** Enable on `main`. Prerequisite: **no workflow handles `merge_group` today**, so every workflow that reports a required check (`npm-test.yaml` and the reusable `test.yml`, `lint`, the new `all-checks`, fixture bundles) needs an `on: merge_group` trigger. Steps that read `github.event.pull_request.*` need a fallback, because that payload is empty in the queue. Path filters must compute the diff against the queue's base SHA. The Claude review and the security review stay `pull_request`-only. Their findings gate through thread resolution before a PR enters the queue.

## Phase 4: measure and improve the reviewer (ongoing)

18. **Metrics**, from a small scheduled workflow writing to a JSON/CSV artifact or issue. Human effort: approvals/PR (median, p95), comments/PR, and time waiting on a human. Reviewer: **review rounds to pass**. Outcomes: revert rate (reverts on `main`) and patch releases that fix a regression. Revert/regression rates are the guardrail for loosening tiers.
19. **Incident eval set.** `test/review-evals/`: each case = a past PR that caused a revert or fix-forward, plus the expert-confirmed bug location. Seed from `git log --grep "^revert\|^fix"` that reference a prior PR. Scheduled workflow runs the reviewer against the set when its prompt/model/tools change; keep the change only if score rises. Also run on known-clean PRs to count false positives.
20. **Comment outcome tagging.** Track per finding: fixed / wrong / intentional / didn't matter (thread resolution reason). Feed recurring "wrong" patterns back into `REVIEW.md`.
21. **Nightly old-code review.** Scheduled `/code-review` over one directory per night, filing issues for Pre-existing bugs rather than dumping them on unrelated PRs.
22. **Miss → fix at the source.** When a review misses something, add the fix to `REVIEW.md`, a skill, a lint rule, or a fixture. Record that rule in CLAUDE.md.

## Deliberately skipped (say if you disagree)

- **Feature flags + employee dogfooding.** Doc Detective is a CLI/library; the `next` and `feat/*` dist-tags already give staged rollout and `npm dist-tag` gives one-step rollback. Add flags when a feature needs a kill switch without a release.
- **On-call rotation / circuit breakers.** Team size doesn't justify it. Revisit when Low-tier zero-human merges are on.
- **Explainer/context-sharing practice.** Cultural, no repo change needed.

## Decisions

Recorded 2026-12-14:

1. **AI reviewer: keep the GitHub Action.** Verification is built into its prompt (item 8), not the managed Code Review product.
2. **Zero-human merge for Low tier: yes, but only when *all* CI passes**, not just the required checks (items 12–14).
3. **Copilot review: disable** (item 6).
4. **Merge queue**, not `strict` status checks (item 17).
5. **Admin bypass on `main`: keep.** Accepted gap: admins can skip every gate above. Revisit if reverts climb.
6. **The Claude bot approves.** It approves a maintainer's PR with no open Important finding. That's enough for Low and Medium.
7. **High tier: the bot and a maintainer.** `CODEOWNERS` lists only High paths, so code-owner review applies there alone.
8. **`package.json` is Medium. Schemas are High.**
9. **Promptless PRs need a maintainer's approval.** The bot never approves a PR a bot opened.

## Delivery shape

One PR per phase. Phases 2 and 3 change observable contributor behavior, so each gets an ADR (renumber at merge time). Docs impact: contributor-facing only (`CONTRIBUTING`/`docs/maintenance/`), no user-facing docs.
