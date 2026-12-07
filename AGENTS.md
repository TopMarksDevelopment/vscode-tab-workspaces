# AGENTS.md

Canonical instructions for anyone, human or AI, working in this repository. `CLAUDE.md` and
`.github/copilot-instructions.md` are thin pointers back here: edit **this** file, not those.

## What this is

Top Marks Tab Workspaces is a VS Code extension, published as
`TopMarksDevelopment.top-marks-tab-workspaces` to the Visual Studio Marketplace and Open VSX. It
saves the open tabs and editor groups as named tab workspaces in VS Code's workspace state, opens
them again, and can keep a set for each Git branch. It is written in TypeScript, bundled with Rollup
into `out/extension.js`, and has no runtime dependencies. User documentation is `README.md` and
`docs/settings.md`; contributor guidance is `CONTRIBUTING.md` and `docs/standards/`.

## Where things are

| What                                                  | Where                                     |
| ----------------------------------------------------- | ----------------------------------------- |
| Activation entry point                                | `src/extension.ts`                        |
| Commands, and the file rename and delete listeners    | `src/commands/registerSubscriptions.ts`   |
| Tab workspaces: open, close, save, branch switches    | `src/workspace/TabWorkspace.ts`           |
| Reading the open tabs, and opening saved ones         | `src/workspace/WorkspaceActions.ts`       |
| Saved state: reading, checking and writing it         | `src/state/`                              |
| Git branches: watching them, and other branches' sets | `src/git/`                                |
| The **Tab Workspaces** view and its drag and drop     | `src/tree/`                               |
| Prompts, and text made safe for notifications         | `src/ui/`                                 |
| Shared types                                          | `src/types/`                              |
| Activation and workflow tests                         | `src/test/`                               |
| User documentation                                    | `README.md`, `docs/settings.md`           |
| Contributor standards                                 | `docs/standards/`                         |
| AI-facing instructions and memory                     | `ai/`, see [ai/README.md](ai/README.md)   |
| CI and publishing                                     | `.github/workflows/`, `.github/scripts/`  |
| Build configuration                                   | `rollup.config.ts`, `src/tsconfig.*.json` |

Settings are read in `src/git/GitBranchCoordinator.ts` from the `tabWorkspaces.*` namespace;
`docs/settings.md` is their reference and `package.json` (`contributes.configuration`) their
schema. Change all three together.

## Commands

| Command                     | What it does                                                      |
| --------------------------- | ----------------------------------------------------------------- |
| `npm ci`                    | Installs the exact dependencies in `package-lock.json`            |
| `npm run lint`              | ESLint over `src/`                                                |
| `npm run format:check`      | Prettier over the repository; `npm run format` rewrites           |
| `npm run rollup`            | Builds the production bundle, `out/extension.js`                  |
| `npm run vscode:prepublish` | Cleans `out/`, lints and builds: what packaging runs              |
| `npm test`                  | Compiles the tests, builds a test bundle and runs them in VS Code |

`npm test` downloads the VS Code version `.vscode-test.mjs` names (the oldest the extension supports)
and runs every `*.test.ts` in its Extension Host. On Linux without a display, run it under
`xvfb-run -a`.

## Code conventions

- **Comments explain why, not what.** Prefer clear names and small functions.
- **Formatting follows `.prettierrc`**: run `npm run format` rather than formatting by hand.
- **TypeScript is strict**, for the extension and its tests; ESLint (`eslint.config.mjs`) must pass.
- **Saved state is untrusted input.** It may be damaged or written by another version. Read it only
  through `src/state/VsCodeStateManager.ts`, which checks every value (`parseState.ts`). Activation
  must never fail or wait because of what it finds.
- **Keep VS Code at the edge.** Decide in plain functions (`parseState.ts`, `restoreAction` in
  `WorkspaceActions.ts`) and call VS Code around them, so the decision can be tested.
- **Text from outside goes through `plainText`** (`src/ui/plainText.ts`) before it is put in a
  notification: a branch name can come from someone else's repository.
- **Never save how a terminal was started**, only its name and folder: reopening a tab workspace
  must not run a command again.
- **Never commit secrets.** No tokens, credentials or `.env` files, in code, tests or docs.

Full detail: [docs/standards/code-style.md](docs/standards/code-style.md).

## Git conventions

- **Branches:** `type/short-description` off `main`, such as `fix/terminal-folder`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/), such as
  `fix(state): drop a saved group with no column`. Commits made with AI assistance keep the
  `Co-Authored-By` trailer.
- **Pull requests:** squash-merged. The title becomes the commit subject, so write it as one; keep a
  mechanical change in a pull request of its own.
- **One long-lived branch,** `main`, the default branch, where every release is tagged. See
  [docs/standards/git.md](docs/standards/git.md).
- **Hand off on local checks:** `npm run format:check`, `npm run vscode:prepublish` and `npm test`
  pass before a pull request is opened.

## Testing

Every behaviour change ships with a focused test in a `*.test.ts` beside the module it covers, and
every bug fix with a regression test that fails without the fix. Assert on what a user would see (the
tab workspaces listed, the command run to open a tab) rather than private details. See
[docs/standards/testing.md](docs/standards/testing.md).

## Docs index

| File or folder     | Purpose                                                         |
| ------------------ | --------------------------------------------------------------- |
| `README.md`        | Users: features, usage, known limits. Also the Marketplace page |
| `docs/settings.md` | Users: every setting and command                                |
| `CHANGELOG.md`     | Users: what changed in each release                             |
| `CONTRIBUTING.md`  | Contributors: setup, checks, pull requests, releases            |
| `SECURITY.md`      | Reporting a vulnerability, and what the extension trusts        |
| `docs/standards/`  | Git, code style, testing and documentation conventions          |
| `ai/`              | Engineering principles and memory for AI agents                 |

## Engineering principles

Git/DevOps, SOLID, risk-based testing, DRY and KISS, applied to this repository:
[ai/instructions/engineering-principles.md](ai/instructions/engineering-principles.md). **Standing
instruction, from the first message of every session:** call out when a request, an existing
pattern, or something the user proposes goes against one of these. Say so plainly rather than
complying silently, and give a real recommendation, not a neutral list of trade-offs, when asked for
an opinion.

## AI-specific context

See [ai/README.md](ai/README.md). Nothing under `ai/` may hold a secret, and the repository never
records tasks someone still has to do: those belong in issues or discussions.
