---
status: proposed
date: 2026-12-14
decision-makers: doc-detective maintainers
---

# Report `audit` coverage per procedure

## Context and Problem Statement

`doc-detective audit` ([ADR 01213](01213-static-coverage-audit.md)) counts procedure steps: "8 of
42 have a step". A docs lead who runs a testing programme also asks the next question up. How many
documented procedures are fully covered, partly covered, or not covered at all? The report can't
answer it. Each `procedureStep` item has a file and a line, but nothing says which list it belongs
to. A consumer can't group steps into procedures without parsing the docs again. On a 942-page
GitBook docs set, 1,545 lists read as procedures. How many of them had a step on every item was the
number the reader wanted, and the report couldn't give it.

How should `audit` report procedures, and how do item states roll up to a procedure?

## Decision Drivers

- The drivers of ADR 01213 still hold. The report is deterministic, uses one engine, and gives no
  single score or percentage.
- A consumer of `--json` can group items into procedures without parsing the docs.
- A procedure's state follows from its items' states. It never re-reads the docs.
- `inTest` stays apart from `hasStep`, at the procedure level as at the step level.
- "Possible" lists stay out of the headline, as their steps do.
- `-q` output and exit codes don't change.

## Considered Options

For identifying a step's list in JSON:

1. A per-file `procedures` array, and an index into it on each procedure-step item.
2. Each item repeats its list's start line.
3. Nest items under their list.

For rolling up states:

1. Three buckets, for all, some, and no items covered.
2. One procedure state per item state, plus `partial`.

## Decision Outcome

For JSON, option 1 is chosen. For states, option 2 is chosen.

An index keeps `files[].items` flat, so existing consumers are unaffected, and the list's facts live
in one record. A start line would repeat in every item and can't carry the per-state counts. Nesting
would move every `procedureStep` item and break consumers.

Three buckets would hide two differences ADR 01213 keeps visible: credit from a wrapping test, and
lists the author ignored.

### Procedure states

A procedure is one list that `audit` finds: explicit, tagger, or possible. Its counted items are
those that aren't `ignored`. Its state is the first that matches:

1. `ignored`: it has items, and every item is ignored.
2. `hasStep`: every counted item has a step.
3. `inTest`: every counted item has a step or is inside a test, and at least one is inside a test.
4. `partial`: at least one counted item has a step or is inside a test.
5. `untested`: no counted item has a step or is inside a test.

A `skipped` item's steps don't run, so it counts as not covered. A procedure whose items are all
unsafe-skipped is `untested`, and a procedure with a step on some items and unsafe steps on others is
`partial`. The procedure's record still counts its skipped items.

A `hasStep` procedure is navigation-only when every counted item is navigation-only. That matches the
item rule: its only credit is `goTo` or `checkLink`.

A code block tagged `procedure` outside a list is a procedure step but belongs to no list. It isn't a
procedure and has no `procedure` index. So `summary.procedures.total` is always
`lists.explicit + lists.tagged`, and `summary.possibleProcedures.total` is always `lists.possible`.

### JSON

Each entry in `files` gains `procedures`, one record per list in document order. A file that isn't
measured has `[]`. Each record has its tier (`source`), its start line, its state, and its item
counts. The counts use the same keys as `summary.procedureSteps`:

```json
{
  "source": "tagger",
  "line": 12,
  "state": "partial",
  "total": 4,
  "hasStep": 1,
  "ignored": 0,
  "inTest": 0,
  "skipped": 0,
  "untested": 3,
  "navigationOnly": 0
}
```

Each `procedureStep` item in a list gains `procedure`, the index of its list in the file's
`procedures`:

```json
{ "kind": "procedureStep", "source": "tagger", "line": 13, "text": "Open a terminal.", "state": "hasStep", "procedure": 0 }
```

`summary` gains `procedures` for explicit and tagger lists, and `possibleProcedures` for possible
lists. Each counts procedures by state. The five states sum to `total`, and `navigationOnly` is a part
of `hasStep`:

```json
"procedures": { "total": 9, "hasStep": 2, "inTest": 1, "partial": 3, "untested": 2, "ignored": 1, "navigationOnly": 1 },
"possibleProcedures": { "total": 10, "hasStep": 0, "inTest": 0, "partial": 2, "untested": 8, "ignored": 0, "navigationOnly": 0 }
```

### Text

Two lines follow the procedure-step lines, in the same "N of M" style. The clauses after the first
count appear only when they're more than 0, as on the step line:

```text
Procedure steps      8 of 42 have a step, 6 more are inside a test (3 only by navigation or a link check)
                     21 untested, 5 ignored, 2 skipped as unsafe
Procedures           2 of 9 have a step on every item, 1 more is inside a test (1 only by navigation or a link check)
                     3 partly covered, 2 untested, 1 ignored
Possible procedures  31 items in 10 lists, 4 have a step
```

The possible-procedures line doesn't change. Its procedure counts are in JSON only.

### Command contract

No flag, config key, message, or exit code changes.

| Command | Prints |
|---|---|
| `doc-detective audit docs/` | The text report, with the two `Procedures` lines. Exit 0. |
| `doc-detective audit docs/ --json` | The JSON report, with `summary.procedures`, `summary.possibleProcedures`, `files[].procedures`, and `procedure` on items in a list. Exit 0. |
| `doc-detective audit docs/ -q` | The procedure-step line only, as before. Exit 0. |
| `doc-detective audit empty/` | ``Couldn't find any files to audit in `<input>`. Pass a file or folder with `--input`.`` on stderr. Exit 2, as before. |

### Consequences

- Good, because a docs lead gets procedure counts from the report alone.
- Good, because a script can group steps by list with no second parser.
- Good, because the additions are new keys, so existing consumers keep working.
- Bad, because the report gains two lines and a larger JSON document.
- Neutral, because a procedure inherits the tagger's errors. A list the tagger misreads is one
  procedure in the wrong tier, as its items were before.

### Confirmation

- `test/audit.test.js` checks the JSON records, the item index, the summary, the text lines, and that
  `-q` is unchanged.
- `test/audit-coverage.test.js` checks the state roll-up for each rule above.
- The `test/core-artifacts/audit/` fixtures run each procedure state, possible lists, a standalone
  `procedure` code block, and the text lines through the real CLI.

## Pros and Cons of the Options

### A `procedures` array with an index on each item

- Good, because each list's facts are stored once.
- Good, because `files[].items` keeps its shape.
- Bad, because a consumer joins two arrays.

### The list's start line on each item

- Good, because it's one field.
- Bad, because the per-state counts still need a home, and a start line isn't a key a reader expects to
  join on.

### Items nested under their list

- Good, because the grouping is visible.
- Bad, because it moves every `procedureStep` item, which breaks consumers. A standalone `procedure`
  code block has no list to sit under.

### Three buckets

- Good, because it's the smallest answer.
- Bad, because it merges procedures covered by a wrapping test with those covered step by step, which
  ADR 01213 keeps apart. It also has no place for a list the author ignored.

### One state per item state, plus `partial`

- Good, because every procedure state has the same meaning as the item state it's named after.
- Bad, because it has five states to learn.
