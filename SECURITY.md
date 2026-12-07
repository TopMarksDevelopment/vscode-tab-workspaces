# Security policy

## Supported versions

Fixes are released in a new version, on the Marketplace and Open VSX; older versions are not
patched.

| Version                                        | Supported |
| ---------------------------------------------- | --------- |
| The latest release, and the latest pre-release | Yes       |
| Anything older                                 | No        |

## Report a vulnerability

Do not open a public issue for a suspected vulnerability. Report it privately through
[GitHub private vulnerability reporting](https://github.com/TopMarksDevelopment/vscode-tab-workspaces/security/advisories/new),
and include:

- the extension version (and whether it is a pre-release), the VS Code version and the platform;
- steps to reproduce, with the relevant settings;
- what an attacker could achieve; and
- any mitigation you have found.

Leave out real credentials and private paths; use redacted examples. Reports are acknowledged as
soon as practical. A fix and its disclosure are coordinated with the reporter, and a security
advisory is published when users need to act.

## What the extension trusts

Tab Workspaces saves the tabs you have open and opens them again when you ask. It is meant to do
nothing until you trust a workspace, and to open only what you saved once you do.

- **Restricted Mode.** `package.json` declares no support for untrusted workspaces, so VS Code does
  not run the extension in a workspace you have not trusted.
- **What it stores.** Tab workspaces are kept in VS Code's storage for the folder or workspace you
  have open: names, the address of each file and diff, the editor each was open in, the editor
  layout, and Git repository locations and branch names. For a terminal, only its name and the
  folder it started in are kept: never the command it ran, its arguments or its environment.
- **What it reads.** Its own saved state, checked as it is read, so damaged or older state is
  dropped rather than acted on; its four `tabWorkspaces.*` settings, with any value that is not
  documented treated as the default; and the current branch of each repository, from VS Code's
  built-in Git extension.
- **What it opens and runs.** It opens the tabs you saved, in the editor they were in, when you open
  a tab workspace. A saved terminal opens with your default shell, in its folder. It starts no other
  process and builds no command from a setting, a file or a branch name.
- **What it writes.** Its own saved state, and, the first time you choose how tab workspaces follow
  Git branches, `tabWorkspaces.gitBranchMode` in the folder's (or workspace's) settings.
- **Network.** The extension makes no network requests and sends no telemetry.

## What it does not defend against

- **A workspace you trust**, whose settings and repositories it acts on as documented.
- **A machine that is already compromised**, or another extension with the same access.

## The extension itself

- The bundle (`out/extension.js`) is built by Rollup from `src/` alone: the extension has no runtime
  dependencies. A VSIX holds the bundle, `package.json`, the README, changelog, licence, this file,
  `docs/settings.md` and two images: no source, test, source map or credential.
  `.github/scripts/check-vsix.js` refuses to publish a VSIX holding anything else.
- A publishing credential is never stored in the repository or in GitHub. Releases are built and
  published by `.github/workflows/publish.yml`, with short-lived credentials from Trusted
  Publishing, after a reviewer approves the run.
- Dependabot security updates are on.
