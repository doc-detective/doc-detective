---
status: proposed
date: 2026-12-29
decision-makers: Doc Detective maintainers
---

# Preserve literal nulls and omit missing captures in markup actions

## Context and Problem Statement

An action in `fileTypes[].markup[].actions` can use a capture such as `$1` inside a nested
value. A literal `null` in that action stops detection for the document because the substitution
code tries to read its keys. If a capture is missing from an array entry, deleting the entry
leaves a hole that serializes as `null`. That can change a request body or invalidate a step.

## Decision Drivers

- Keep the data the author supplied, including literal nulls.
- Handle missing captures consistently in objects and arrays.
- Keep the action reusable for later matches.

## Considered Options

1. Omit only strings that reference a missing capture.
2. Replace missing array entries with `null`.

## Decision Outcome

Choose option 1. Before step validation, omit an object property or array entry when its
string value needs a capture the match lacks. Keep the order of the remaining entries.
An empty capture is a match. A literal `null` stays in place.

For example, if only the first group matched, with the text `blue`, a request body of
`["$1", "$2", null, "end"]` becomes `["blue", null, "end"]`. The same action can still
use both groups on the next match. No config keys, flags or messages change.

### Consequences

Arrays can shrink when optional groups don't match. Authors who need a fixed position
can supply a literal value. Step validation still decides which values the action accepts.

### Confirmation

Check the substitution helper with nested arrays, missing captures and literal nulls.
Run the detection fixture with `--dry-run` to check the resulting steps.

## Pros and Cons of the Options

### Omit the entry

This follows the existing object rule and keeps arrays dense. Later entries shift left.

### Substitute null

Positions stay fixed, but the result loses the distinction between a missing capture and a
literal null. A list that only accepts strings can then fail validation.
