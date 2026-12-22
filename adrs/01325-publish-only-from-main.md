---
status: accepted
date: 2026-12-21
decision-makers: hawkeyexl
---

# Publish only from `main`

## Context and Problem Statement

Four kinds of branch published to npm: `main`, `4.x`, `next`, and every `feat/**` branch. Each push to one ran
`release.yml`. That's the full test matrix and every platform's fixtures, and then the publish. A feature branch's pull
request runs its own checks too, so each push was tested twice. The account runs about 20 jobs at once. These releases
held runners that `main` and pull requests about to merge were waiting for.

The other channels no longer earn that cost:

* `feat/**` prereleases mattered while 5.0 was built on `feat/v5-rc`. Since 5.0 shipped, work merges to `main` directly.
* `4.x` shipped its final update, 4.43.1, which points users to 5
  ([ADR 01200](01200-final-4x-update-points-to-doc-detective-5.md)).
* `next` last published a 4.15 prerelease. `npm i doc-detective@next` installed something older than `latest`.

## Decision Drivers

* Runner time goes to pull requests about to merge, and to `main`.
* An emergency 4.x patch stays possible.
* Dist-tags already published from feature branches still get cleaned up.

## Considered Options

* **A. Publish only from `main`** (chosen).
* **B. Drop `feat/**` only.**
* **C. Leave it as is.**

## Decision Outcome

Chosen: **option A**. `release.yml` triggers only on `main`, and `.releaserc.json` lists only `main`. With the other
branches gone from the config, a manual run of `release.yml` on one of them publishes nothing either.

GitHub reads a push's workflow from the pushed branch. `4.x` and `next` carry their own copies of both files, so the
same change lands on each of them. An existing `feat/**` branch keeps publishing until it merges `main`.

The dist-tags stay where they are. `doc-detective@4` and the 4.x self-update still resolve to 4.43.1. `cleanup-dist-tag.yml`
stays too, to remove a deleted feature branch's old dist-tag.

To ship an emergency 4.x patch, revert this change on `4.x`, then push the fix.

### Consequences

* Good, because a push to any other branch no longer starts a full release run.
* Good, because npm stops collecting prereleases nobody installs.
* Bad, because trying unreleased work now means checking out a branch and building it.
* Bad, because a 4.x patch needs one more commit first. The 5.0 rollback steps say so.
* Neutral, because the `next` dist-tag still points to an old 4.15 prerelease until someone removes it.

### Confirmation

`test/release-config.test.js`: the branches in `.releaserc.json` and the push trigger in `release.yml` are both exactly
`main`.

## Pros and Cons of the Options

### A. Publish only from `main`

* Good, because it's one channel, with one path to `latest`.
* Bad, because there's no one-line install for unreleased work.

### B. Drop `feat/**` only

* Good, because `next` stays ready for a shared prerelease.
* Bad, because `next` and `4.x` have nothing left to publish.

### C. Leave it

* Good, because nothing changes for anyone who installs a branch's dist-tag.
* Bad, because every push to those branches costs a full release run.
