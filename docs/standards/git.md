# Git conventions

## Branches

`main` is the only long-lived branch. It is the default branch, every release is tagged on it, and
GitHub, Dependabot and AI agents read their configuration from it.

The channel comes from the version, not the branch. The Marketplace accepts only
`major.minor.patch`, so, as VS Code recommends, an odd minor is a pre-release (0.1.x) and an even
minor a release (0.2.x).

Name a branch `type/short-description`, in kebab-case, off the latest `main`:

| Type        | Use for                                |
| ----------- | -------------------------------------- |
| `feat/`     | New functionality                      |
| `fix/`      | Bug fixes                              |
| `refactor/` | Restructuring with no behaviour change |
| `chore/`    | Tooling, configuration, dependencies   |
| `test/`     | Test-only changes                      |
| `docs/`     | Documentation-only changes             |
| `ci/`       | Workflows and the scripts they run     |

Delete a branch once its pull request is merged.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/):

```text
type(scope): imperative subject

Optional body: why the change was made, not a restatement of the diff.
```

For example: `fix(state): drop a saved group with no column`. The scope is the area touched
(`state`, `git`, `tree`, `commands`, `release`); leave it out for a change across the repository.
Keep the `Co-Authored-By` trailer on commits made with AI assistance.

## Pull requests

Every change to `main` goes through a pull request, including release fixes. Pull requests are
squash-merged, so each becomes one commit on `main`:

- The pull request title becomes the commit subject, followed by its number (`(#12)`). Write the
  title as a Conventional Commit subject.
- The commit body lists the pull request's commits, so their messages and `Co-Authored-By` trailers
  are kept.
- Keep a mechanical change (formatting, a regenerated lockfile, a dependency bump) in a pull request
  of its own, so that the commits that change behaviour can be read alone.

The one required check is **all checks passed**, from `.github/workflows/ci.yml`. Before merging,
bring the branch up to date with `main` and let the checks run again on the result. Do not merge a
change whose checks passed only before the update.

Use `.github/pull_request_template.md`. Say what was verified and how, and what was not.

## Hand-off

Before a pull request is opened, `npm run format:check`, `npm run vscode:prepublish` and `npm test`
pass locally. Report the files changed and the exact commands run. Before switching branches,
merging or deleting a branch, check `git status` and keep any work in progress.
