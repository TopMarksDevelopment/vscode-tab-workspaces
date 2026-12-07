# Code style

Formatting and static checks belong to tools, not to review. Run them rather than formatting by
hand.

## Tools

- **Prettier** formats TypeScript, JavaScript, JSON, YAML and Markdown with `.prettierrc` (four
  spaces; two in Markdown). `npm run format` rewrites the repository; `npm run format:check`, which
  CI runs, reports what differs.
- **ESLint** (`eslint.config.mjs`) checks `src/`. `npm run lint` must pass; `npm run
vscode:prepublish` runs it before every build. Change a rule centrally in the configuration rather
  than disabling it inline, and give the reason when an inline disable is unavoidable.
- **TypeScript** is strict for the extension (`src/tsconfig.rollup.json`) and its tests
  (`src/tsconfig.tests.json`). Avoid `any`; take `unknown` at a boundary and narrow it.
- **Rollup** (`rollup.config.ts`) bundles `src/extension.ts` into one CommonJS file,
  `out/extension.js`, with `vscode` left external. Use ES module syntax in source and let Rollup
  produce the bundle.

## Comments

Comments explain **why**, not what: a constraint, an invariant, or the reason for a workaround that
would otherwise look deletable.

- Don't narrate a fix next to the code. The story of what broke belongs in the commit message or the
  pull request.
- Don't reference an issue, pull request or task in a comment (`// fixes #12`); git history keeps
  that, and the comment goes stale.
- Use TSDoc for an exported function whose parameters, results or side effects are not clear from
  its types and name.
- A wrong comment is worse than none. Update or remove comments with the code they describe.

## Extension boundaries

- Register commands, views and listeners through `ExtensionContext.subscriptions` so they are
  disposed on deactivation.
- **Keep activation light and certain.** `activate` loads saved state and registers commands and
  the view; anything that waits (the Git extension) starts after it and is not awaited by it.
- **Saved state is untrusted input.** Read it only through `VsCodeStateManager`, which checks it
  with `parseState.ts` and returns fresh objects. A value that cannot be used is dropped, never
  thrown on. A new field in the saved shape gets a reader there and a test.
- **Settings are untrusted input.** Read a setting through a function that accepts only its
  documented values (`GitBranchCoordinator.ts`) and treats anything else as the default.
- **Text from outside the extension** (branch names, tab workspace names, file names) goes through
  `plainText` before it is put in a notification, where VS Code would otherwise render a markdown
  link that runs a command.
- **Open nothing the user did not save, and run nothing.** A saved terminal keeps its name and folder
  only; tab types that cannot be reopened (web views) are not saved.
- Handle multi-root workspaces: settings can differ per folder, and each repository is tracked.

## Secrets

Never commit a token, credential, `.env` file or generated authentication file, in code, tests or
documentation. A publishing credential never goes in the repository; `.github/workflows/publish.yml`
shows how publishing signs in. If a secret is ever exposed, revoke it at once, then remove it from
history where needed, and record only the remediation, never the value.
