---
status: accepted
date: 2026-12-21
decision-makers: hawkeyexl
---

# Stop publishing prereleases from feature branches

## Context and Problem Statement

Every push to a `feat/**` branch ran `release.yml`. That's the full test matrix and every platform's fixtures. Then
it published an npm prerelease on a dist-tag named after the branch. A pull request from the same branch runs
its own checks too, so each push was tested twice. The account runs about 20 jobs at once. These releases held
runners that `main` and pull requests about to merge were waiting for.

The prereleases mattered while 5.0 was built on `feat/v5-rc`. Since 5.0 shipped, work merges to `main` directly.

## Decision Drivers

* Runner time goes to pull requests about to merge, and to `main`.
* A maintainer can still publish a prerelease on purpose.
* Dist-tags already published from feature branches still get cleaned up.

## Considered Options

* **A. Stop publishing from `feat/**`, and keep `next`** (chosen).
* **B. Keep publishing, but only from a manual run.**
* **C. Leave it as is.**

## Decision Outcome

Chosen: **option A**. `release.yml` no longer triggers on `feat/**`, and `.releaserc.json` drops the branch. With the
branch gone from the config, a manual run of `release.yml` on a feature branch publishes nothing either. `main`, `4.x`,
and `next` are unchanged.

`cleanup-dist-tag.yml` stays. It removes the dist-tag of a deleted `feat/**` branch, and branches that published
before this change still have one.

### Consequences

* Good, because a push to a feature branch no longer starts a second full test and fixture run.
* Good, because npm stops collecting prereleases nobody installs.
* Bad, because trying a feature branch now means checking it out and building it. A prerelease for other people goes
  through `next`.
* Neutral, because GitHub reads a push's workflow from the pushed branch. An existing `feat/**` branch keeps
  publishing until it merges `main`.

### Confirmation

`test/release-config.test.js`: the branches in `.releaserc.json` and the push trigger in `release.yml` are both exactly
`main`, `4.x`, and `next`.

## Pros and Cons of the Options

### A. Stop publishing from `feat/**`

* Good, because it removes the cost and the config.
* Bad, because there's no one-line install for a feature branch.

### B. Publish from a manual run

* Good, because a one-off prerelease stays possible from any branch.
* Bad, because it keeps the channel config for something `next` already covers.

### C. Leave it

* Good, because nothing changes for anyone who installs a branch's dist-tag.
* Bad, because every push costs a full release run.
