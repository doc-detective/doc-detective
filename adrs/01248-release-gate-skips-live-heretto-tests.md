---
status: accepted
date: 2026-11-29
decision-makers: hawkeyexl
---

# The release gate doesn't run the live Heretto tests

## Context and Problem Statement

`test/core-heretto-upload.test.js` calls Heretto's real API with the `HERETTO_*` repository
secrets. Without them it skips. `release.yml` forwarded the secrets on `main`, so every release ran
the suite. PR CI forwards them only on a manual dispatch, so PRs skip it.

Between 02:10Z and 03:20Z on 2026-11-28 the token stopped authenticating. Every release run after
5.8.0 then failed 6 tests with HTTP 401, on every OS, while every PR stayed green. No code had
changed. The release was blocked on the state of one third-party account, which nobody sees until a
release fails.

## Decision Drivers

* A release should depend on the repository, not on a credential that expires out of sight.
* What blocks a release should already have blocked the PR that merged it.
* The live Heretto suite should still be runnable on demand.

## Considered Options

* Stop forwarding `HERETTO_*` from `release.yml` (chosen).
* Rotate the token and keep gating.
* Skip the suite on a 401.

## Decision Outcome

Chosen option: `release.yml` passes no secrets to `test.yml`, so the Heretto suite skips in release
runs, as it does on PRs. It still runs on a manual `workflow_dispatch` of `npm-test.yaml`, which
forwards the secrets.

### Consequences

* Good, because an expired third-party token can no longer block a release.
* Good, because the release gate and the PR gate now run the same tests.
* Bad, because a Heretto API change surfaces only when someone dispatches `npm-test.yaml` or a user
  reports it. The suite's mocked tests in `test/core-heretto-loader.test.js` and `test/core-heretto-upload-gate.test.js` still run everywhere.

### Confirmation

`test/release-config.test.js` asserts the `test` job in `release.yml` forwards no secrets.

## Pros and Cons of the Options

### Stop forwarding `HERETTO_*` from `release.yml`

* Good, because it removes the hidden dependency.
* Bad, because the live suite runs only on demand.

### Rotate the token and keep gating

* Good, because each release keeps live Heretto coverage.
* Bad, because the next expiry blocks releases again, unseen until a release fails.

### Skip the suite on a 401

* Good, because the suite still runs when the token works.
* Bad, because a real authentication bug in the uploader would also skip.
