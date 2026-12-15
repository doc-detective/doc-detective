<!-- Agent guidance for src/. Moved from CLAUDE.md, which every review loads, so it stays short. -->

# CLI flags ↔ config (required pattern)

Every user-facing knob flows through the merged `config` object. CLI flags do **not** bypass it. They override it. Runtime code, meaning the runner, reporters, and integrations, reads from `config` only, never from `args`. That's what lets config files and `DOC_DETECTIVE_CONFIG` reach the same code paths the CLI does.

The wiring:

- [src/cliOptions.ts](cliOptions.ts) declares run flags in `addRunOptions()`, using [commander](https://github.com/tj/commander.js).
- `setConfig()` in [src/utils.ts](utils.ts) runs file config + env config through AJV (`config_v3`) **first**, then overlays CLI overrides on top of the validated object.

## Adding a subcommand

Reserve the namespace: the bare `doc-detective` command takes flags only, so any word can become a subcommand.

1. **Export a builder** from the feature's folder, returning a `Command` (see [src/debug/command.ts](debug/command.ts)). Load the implementation with a dynamic `import()` inside the action, so other commands don't pay for it. [test/startup-modules.test.js](../test/startup-modules.test.js) guards this.
2. **Mount it** with `program.addCommand()` in [src/cliProgram.ts](cliProgram.ts). The tree is built there, with no heavy imports, because the CLI reference generator reads it.
3. **Scope its flags.** The root uses `enablePositionalOptions()`, so a subcommand gets only the flags it declares. Read them with `cliArgv(command)`.
4. **Follow the exit-code and stream contract** in [ADR 01146](../adrs/01146-cli-v5-contract.md).
5. **Regenerate the reference** with `npm run compile`, then `npm run docs:build-cli-ref`.

## Adding a new flag

1. **Schema first.** Add the field to [src/common/src/schemas/src_schemas/config_v3.schema.json](common/src/schemas/src_schemas/config_v3.schema.json) using the same camelCase name as the config key. Run `npm run build:common` to regenerate types and output schemas. Add a positive + negative case to [src/common/test/validate.test.js](common/test/validate.test.js).
2. **Commander flag.** Add `.option("-x, --flag-name <value>", "…")` in `addRunOptions()`. For a boolean with a `--no-` form, use `addBooleanOption()`.
3. **Override block.** Add a single `if (typeof args.flagName === "string" && args.flagName.length > 0) { config.flagName = …; }` block in `setConfig()`, after the existing overrides. Don't add per-flag validation or `process.exit` calls inside your block. The existing `validate(config_v3)` earlier in `setConfig` already handles invalid file and env config, and exits on failure.
4. **Runtime helper.** Put any parsing / regex compilation / list-splitting in a small pure helper in [src/core/utils.ts](core/utils.ts) (e.g. `compileFilter`, `appendQueryParams`). Keeps `setConfig` boring and the logic unit-testable without the runner.
5. **Read from `config.flagName`** at the consumption site. Never reach back into `args`.

## Multi-value flags (`-r`, `-i`, `-t`, `-s`, `--agent`)

A list flag takes one comma-separated value, given once ([ADR 01166](../adrs/01166-one-separator-per-list-flag.md)). This is the convention for **new** strict-array fields. `--input` predates it in config. For backward compatibility it uses a permissive `stringOrArray` shape, accepting a string or an array with no item-level constraints. Don't model new config fields on `--input`.

- **Schema**: `type: "array", items: { type: "string", minLength: 1, pattern: "\\S" }`. The `\\S` blocks whitespace-only entries that would otherwise compile into accidentally-matching regexes.
- **Commander**: `<values>` with `.argParser(commaList())`, which rejects a repeated flag and, given choices, checks each item. Not variadic `<value...>`. The parser returns the raw string, and the comma split lives in `setConfig`, so file and env users land on the same array shape.
- **`setConfig` override**: split on `,`, trim each, **drop empties**, store as `string[]`. See the `--test` and `--spec` blocks for the canonical pattern. `--input` splits and trims but does not drop empties, because its laxer shape predates this convention.
- **Runtime helper**: defense-in-depth. Also trim and drop empty entries inside the helper, since env and CLI paths could in theory bypass AJV.

## Order of precedence (memorize)

Highest first ([ADR 01165](../adrs/01165-one-config-env-var-and-one-precedence-order.md)):

```
flags
→ shell env: single-purpose vars (DOC_DETECTIVE_CACHE_DIR, DOC_DETECTIVE_DEBUG/DEBUG, DO_NOT_TRACK,
  DOC_DETECTIVE_SKIP_AUTO_UPDATE) over DOC_DETECTIVE_CONFIG
→ project .env (fills unset variables only)
→ project config (-c, or .doc-detective.*)
→ user config ($XDG_CONFIG_HOME/doc-detective/config.json)
→ schema defaults
```

Config layers merge deeply: objects key by key, arrays replace. Each source is validated against `config_v3` on its own, so an error names it. Flags then override the validated result.

## TDD cycle per flag

Each step is its own red→green:

1. Parse test (`setArgs(["node","x","--flag","v"]).flag === "v"`, from `dist/cliOptions.js`).
2. `setConfig` override test (`config.flagName` deep-equals the expected shape).
3. Schema test (positive + a negative for malformed values).
4. Runtime-helper unit test (pure, no driver / HTTP).
5. Integration: wire the helper into the runner, with an empty-result short-circuit test.

See [PR #286](https://github.com/doc-detective/doc-detective/pull/286), the `--test` and `--spec` filters, for a worked example covering all five.

## Don't

- ❌ Don't read `args.foo` from runner or reporter code. Read `config.foo`.
- ❌ Don't add per-flag validation or `process.exit` calls in your override block. The upstream `validate(config_v3)` step in `setConfig` already handles invalid config.
- ❌ Don't compile regexes inside `setConfig`. Defer to a runtime helper.
- ❌ Don't use a variadic `<value...>` for comma-list flags. Keep the split in `setConfig`.
- ❌ Don't skip schema-side defenses (`pattern`, `minLength`) and rely on the runtime helper alone. The schema is the only contract config-file users see.
