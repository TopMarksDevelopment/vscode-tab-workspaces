# Top Marks Tab Workspaces

[![CI](https://github.com/TopMarksDevelopment/vscode-tab-workspaces/actions/workflows/ci.yml/badge.svg)](https://github.com/TopMarksDevelopment/vscode-tab-workspaces/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-0d6258)](LICENSE)

Save the tabs and editor groups you have open as a named **tab workspace**, and switch between tab
workspaces without rebuilding your editor layout. Keep one for the feature you are writing, one for
the bug you are chasing and one for the documentation, and open each when you need it.

> [!IMPORTANT]
>
> Tab Workspaces is in pre-release. Report problems through
> [GitHub Issues](https://github.com/TopMarksDevelopment/vscode-tab-workspaces/issues).

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Git branches](#git-branches)
- [Known limits](#known-limits)
- [Settings and commands](docs/settings.md)
- [Security](SECURITY.md)
- [Change log](CHANGELOG.md)

## Features

- **Save what you have open**, as a new tab workspace: all tabs, only the active tab of each group,
  tabs you choose, or none.
- **Add to a tab workspace** from a tab's context menu, an editor group's menu or a file's context
  menu in the Explorer.
- **Open a tab workspace** and get back its editor groups, their layout and orientation, and which
  tab was active or in preview.
- **Close a tab workspace** to return to the tabs you had open before you opened it.
- **Stay in step:** while a tab workspace is open, the tabs and groups you open, close and move are
  saved to it.
- **Rename, delete and reorder** tab workspaces, with the context menu or by dragging them in the
  **Tab Workspaces** view.
- **Follow your files:** a file renamed on disk is renamed in every tab workspace; a file deleted on
  disk is marked as deleted, and opens as a page saying so.
- **Git branches:** keep one set of tab workspaces for every branch, or the same set across them
  all. See [Git branches](#git-branches).

## How it works

1. Open the **Tab Workspaces** view in the Explorer, and select **New workspace**, or run **Tab
   Workspaces: Create a new tab workspace** from the Command Palette.
2. Name it, choose which of the open tabs it holds, and choose whether to open it now.
3. Select a tab workspace in the view to open it. The tabs you had open are kept, and come back
   when you close it.

The view can be dragged to another side bar or panel. Tab workspaces are saved in VS Code's storage
for the folder or workspace you have open, so each project has its own.

## Git branches

The first time you switch branches with tab workspaces saved, you are asked how they should behave,
and your choice is saved to the folder's settings (`tabWorkspaces.gitBranchMode`):

- **Ignore branch switches**, or **bring workspaces with me**: the same tab workspaces on every
  branch.
- **Branch-specific workspaces:** each branch has its own. A branch you have not used before starts
  empty or with a copy of the current ones (`tabWorkspaces.newBranchBootstrap`).

In a folder with several repositories, each combination of their branches has its own tab
workspaces. Tab workspaces saved on other branches are listed under **Workspaces on Other
Branches**, where you can move, copy or delete them. Every setting is described in
[Settings and commands](docs/settings.md).

## Known limits

- A terminal opens again with your default shell, in the folder it started in. The command it was
  started with is not run again.
- Terminals with the same name may open in a different order.
- Previews such as the Markdown preview, and other web views, are not saved.
- Closing a tab workspace with unsaved changes shows VS Code's usual prompt to save or discard them.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report a security problem privately, as
[SECURITY.md](SECURITY.md) explains.

## Licence

[MIT](LICENSE), © Top Marks Development Limited.
