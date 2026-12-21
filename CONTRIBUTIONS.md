# How to contribute

`doc-detective` welcomes contributions of all sorts (as do all Doc Detective projects). If you can't contribute code, you can still help by reporting issues, suggesting new features, improving the documentation, or sponsoring the project. Please follow the guidelines below.

## Reporting issues

If you find a bug, report it on the [GitHub issue tracker](https://github.com/doc-detective/doc-detective/issues).

## Contributing code

To contribute code,

1. Fork the project.
2. Create a new branch.
3. Make your changes.
4. Submit a pull request to the `main` branch.
5. Wait for your pull request to be reviewed.
6. Make any necessary changes to your pull request.
7. Your pull request will be merged once it has been reviewed and approved.

Only `main` publishes to npm, under the `latest` tag, so target `main`. Other branches, such as `next` and `feat/**`, don't publish. To try one, check it out in a clone of this repository and run `npm ci && npm run build`. See [Release channels](CLAUDE.md#release-channels).

## Rules every pull request meets

CI and the commit hooks enforce most of these. The details live in [CLAUDE.md](CLAUDE.md), which is written for AI agents but applies to every contributor.

- **Conventional Commits.** Every commit message follows [Conventional Commits](https://www.conventionalcommits.org/), such as `fix(screenshot): ...` or `docs: ...`. A husky `commit-msg` hook checks it locally, and CI checks it on the pull request. The commit type decides the release version, so pick it deliberately. Run `npm ci` first so the hook works, and don't skip it with `--no-verify`.
- **Tests first.** Write a failing Mocha test, then the code that makes it pass (red, then green). See [test/AGENTS.md](test/AGENTS.md).
- **An ADR for behavior changes.** A change to observable behavior or a public contract ships with an Architecture Decision Record in [adrs/](adrs/). Refactors, dependency bumps, and typo fixes don't need one.
- **Feature fixtures.** A user-facing feature, such as a new step type, option, flag, or engine, also gets Doc Detective fixtures in [test/core-artifacts/](test/core-artifacts/) that cover each permutation.
- **A docs-impact assessment.** Say in the pull request whether the change affects users. If it does, update the docs in the same pull request. See [docs/AGENTS.md](docs/AGENTS.md).

Package-specific rules are in [src/common/AGENTS.md](src/common/AGENTS.md), [src/hints/AGENTS.md](src/hints/AGENTS.md), and [src/runtime/AGENTS.md](src/runtime/AGENTS.md). The pull request template has a checklist for these rules.

## License

By contributing to `doc-detective`, you agree that your contributions will be licensed under the [AGPL license](https://github.com/doc-detective/doc-detective/blob/main/LICENSE).

## Thank you

Thank you for your contributions! We appreciate your help in making the project better.
