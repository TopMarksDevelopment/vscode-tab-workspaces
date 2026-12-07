# Testing

## Stack

Tests use [Mocha](https://mochajs.org/) with its `tdd` interface (`suite`, `test`, `setup`) and
Node's `assert`. They all run inside a real VS Code Extension Host, started by
[`@vscode/test-cli`](https://www.npmjs.com/package/@vscode/test-cli):

1. `npm test` runs `pretest` first: it cleans `out/`, compiles every `*.test.ts` and
   `src/test/*.ts` with `src/tsconfig.tests.json`, and builds a test bundle with source maps
   (`npm run rollup-testing`).
2. `.vscode-test.mjs` names the VS Code version to download, the oldest the extension supports
   (`engines.vscode` in `package.json`), and loads every compiled `out/**/*.test.js`.

On Linux without a display, run `xvfb-run -a npm test`. A test that needs no VS Code API still runs
in the Extension Host; there is no separate unit-test runner.

## Where tests go

- Put a test beside the module it covers: `parseState.test.ts` next to `parseState.ts`. A module
  with several concerns can have one file for each (`TabWorkspace.branch.test.ts`).
- `src/test/extension.test.ts` covers activation and the manifest.
- `src/test/workflows.test.ts` enforces the rules in the workflows' header comments, and tests the
  scripts in `.github/scripts/`.
- Use an in-memory `vscode.Memento` for saved state. Replace a `vscode.window` prompt by assigning
  a stub and restore it in `teardown`. A test that changes a setting writes it to the test
  profile's user settings and resets it in `teardown`.

## What to test

Use the cheapest layer that proves the behaviour, and prioritise what would hurt a user most:

- **Losing or mixing up tab workspaces**: branch switches (including two at once), copying and
  moving between branches, renames and deletes of files and tab workspaces.
- **Not starting**: any saved state, damaged or from another version, must load.
- **Running or opening something unexpected**: what a saved tab opens (`restoreAction`), and what is
  saved of a terminal.
- **A setting ignored or misread**: each setting's default, its documented values, and an
  undocumented value.
- **A broken release**: the VSIX check and release check in `src/test/workflows.test.ts`.

Every bug fix gets a regression test, run once without the fix to see it fail. Assert on observable
results rather than private implementation details, and keep tests independent of each other and of
the network.

## What CI runs

The workflows under `.github/workflows/` are the source of truth for what runs, on which systems and
when; each one's header comment says what it does and why. In every case a pull request runs the
formatting check, lint, the test suite on Linux, Windows and macOS, and the production build, and
must pass them before it is merged.

## Before hand-off

```sh
npm ci
npm run format:check
npm run vscode:prepublish
xvfb-run -a npm test   # or: npm test, where there is a display
```

If VS Code cannot be downloaded where you are working, say so in the pull request rather than
reporting the tests as passing.
