# Contributing

Thanks for helping improve Top Marks Tab Workspaces. Keep changes small and independently testable,
and follow [AGENTS.md](AGENTS.md) and the standards in [docs/standards](docs/standards/).

For a question or an idea, start a
[discussion](https://github.com/TopMarksDevelopment/vscode-tab-workspaces/discussions). For a bug,
open an [issue](https://github.com/TopMarksDevelopment/vscode-tab-workspaces/issues/new/choose).
For a security problem, see [SECURITY.md](SECURITY.md): never a public issue.

## Prerequisites

- Node.js 24 LTS (`.nvmrc`), and npm
- VS Code 1.116 or later
- Git

## Set up

```sh
git clone https://github.com/TopMarksDevelopment/vscode-tab-workspaces.git
cd vscode-tab-workspaces
npm ci
```

Branch from `main` as [docs/standards/git.md](docs/standards/git.md#branches) says.

To try a change, open the folder in VS Code and press `F5` (the **Run Extension** configuration). It
builds the extension and opens an Extension Development Host; open a folder there to see the **Tab
Workspaces** view in the Explorer.

## Check a change

```sh
npm run format:check
npm run vscode:prepublish
npm test
```

`vscode:prepublish` cleans `out/`, lints and builds the production bundle. `npm test` builds a test
bundle and runs every test in VS Code; on Linux without a display, run `xvfb-run -a npm test`.
`npm run format` fixes formatting. See [docs/standards/testing.md](docs/standards/testing.md) for
what to test and where tests go.

When you change a setting, change `package.json` (`contributes.configuration`), the code that reads
it and [docs/settings.md](docs/settings.md) together, and add the change to `CHANGELOG.md`.

## Pull requests

Complete the pull request template: why the change is needed, what it changes, and exactly what you
verified. Before merging, the branch is brought up to date with `main` and the checks run again.
Pull requests are squash-merged, so the title becomes the commit subject: write it as a
Conventional Commit subject. Put a mechanical change (formatting, a regenerated lockfile) in a pull
request of its own.

Never put tokens, credentials or private configuration in an issue, test, log or commit.

## Workflows and dependencies

- `npm ci` installs exactly what `package-lock.json` pins. Change dependencies with `npm install` and
  commit the lockfile in the same pull request.
- Dependabot opens monthly pull requests for npm packages and GitHub Actions, and security updates
  as advisories are published (`.github/dependabot.yml`).
- Read a workflow under `.github/workflows/` before changing it. Its header comment says what it
  runs, where, with which permissions and how it is gated; keep that comment current with it.
  `src/test/workflows.test.ts` enforces those rules, so a change that breaks one fails the tests.

## Releases

The Marketplace accepts only `major.minor.patch` versions, so, as VS Code recommends, an **odd minor
is a pre-release** (0.1.x) and an **even minor is a release** (0.2.x). Every release is tagged on
`main`.

A release is made by publishing a GitHub release:

1. On a branch, raise the version in `package.json` (and `package-lock.json`), and move the
   changelog's entries under the new version with today's date.
2. Merge that pull request, and wait for CI to pass on `main`.
3. Draft a GitHub release from `.github/release-template.md`: tag `v` + the version, on `main`, with
   **Set as a pre-release** ticked exactly when the minor is odd. Publish it.

Publishing the release starts `.github/workflows/publish.yml`, which builds, tests, packages and
(once the `marketplace` environment's reviewer approves) publishes the extension to the Marketplace
and Open VSX. Read it for what it checks before it publishes and how it signs in. The VSIX it
published is the run's `vsix` artifact.

A release tag names one commit for good. Never move or reuse one; if a release run fails because of
the code, fix it and release the next patch version. A run that failed for another reason (a
registry refused the upload for a while) can be re-run.

### Trusted Publishing

`publish.yml` stores no publishing token. For the Marketplace, `vsce publish --oidc` (`@vscode/vsce`
4.1.0 or later) asks GitHub for an OIDC token, which can be exchanged only once, and exchanges it
for a Marketplace credential that lasts 15 minutes. Open VSX does the same with `ovsx publish
--trusted-publishing`. Each registry accepts the token only from the repository, workflow and
environment its policy names, so a policy for a repository that is renamed or moved stops matching.

The owner sets this up once. On the
[publisher's management page](https://marketplace.visualstudio.com/manage), for the
`TopMarksDevelopment` publisher, open **Trusted Publishing**, expand **Create**, and fill in:

| Field            | Value                                     |
| ---------------- | ----------------------------------------- |
| Policy name      | A description, such as `Publish workflow` |
| Repository owner | `TopMarksDevelopment`                     |
| Repository       | `vscode-tab-workspaces`                   |
| Workflow         | `publish.yml`                             |
| Environment      | `marketplace`                             |

- **The policy covers the whole publisher.** It trusts any run of `publish.yml` in the `marketplace`
  environment, from any branch, for any of the publisher's extensions, so the environment's
  required reviewer is the gate. Restrict the environment's deployments to tags matching `v*`, and
  turn off "allow administrators to bypass".
- **For a private repository,** a publish must run within 48 hours of creating the policy: the first
  successful exchange activates it for good. A public repository has no such limit.
- **The environment must exist, with its reviewer, before the first release.** A run that names an
  environment that does not exist creates it, unprotected.

### If the Marketplace refuses a new extension

The Marketplace limits how many **new** extensions a publisher can create in a period, and can hold
a first publish for review. Nothing needs undoing: wait, then re-run the failed jobs of the publish
run. A re-run skips a version a registry already has.

### The first version on Open VSX

Open VSX registers a trusted publisher only for an extension it already has, so `publish.yml` skips
Open VSX, with a warning in the run's summary, until the extension is there. The owner uploads that
first version by hand: download the `vsix` artifact of the publish run and upload it at
<https://open-vsx.org/publish>, signed in with the account that owns the `TopMarksDevelopment`
namespace. Then register the trusted publisher (the header of `publish.yml` lists the values), and
every later release publishes to Open VSX by itself.
