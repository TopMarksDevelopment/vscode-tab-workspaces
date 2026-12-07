# Settings and commands

## Commands

Every command is in the **Tab Workspaces** category of the Command Palette.

| Command                                            | What it does                                                               |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| `vscode-tab-workspaces.create`                     | Create a tab workspace from the tabs you have open                         |
| `vscode-tab-workspaces.open`                       | Open a tab workspace                                                       |
| `vscode-tab-workspaces.close`                      | Close the open tab workspace and return to the tabs you had before         |
| `vscode-tab-workspaces.rename`                     | Rename a tab workspace                                                     |
| `vscode-tab-workspaces.delete`                     | Delete a tab workspace, after you confirm                                  |
| `vscode-tab-workspaces.moveUp`                     | Move a tab workspace up the list                                           |
| `vscode-tab-workspaces.moveDown`                   | Move a tab workspace down the list                                         |
| `vscode-tab-workspaces.addTab`                     | Add a tab, or every open tab, to a tab workspace                           |
| `vscode-tab-workspaces.addGroupOfTabs`             | Add the active editor group to a tab workspace                             |
| `vscode-tab-workspaces.addFileToWorkspace`         | Add a file selected in the Explorer to a tab workspace                     |
| `vscode-tab-workspaces.browseAllWorkspaces`        | List the tab workspaces saved on other branches                            |
| `vscode-tab-workspaces.moveToCurrentBranch`        | Move a tab workspace from another branch to this one                       |
| `vscode-tab-workspaces.copyToCurrentBranch`        | Copy a tab workspace from another branch to this one                       |
| `vscode-tab-workspaces.deleteCrossBranchWorkspace` | Delete a tab workspace saved on another branch, after you confirm          |
| `vscode-tab-workspaces.deleteAllFromBranch`        | Delete every tab workspace saved on a branch you choose, after you confirm |

## Settings

| Setting                               | Values                                        | Default  | What it does                                                                                      |
| ------------------------------------- | --------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `tabWorkspaces.gitBranchMode`         | `prompt`, `ignore`, `carry`, `branchSpecific` | `prompt` | How tab workspaces behave when you switch Git branches. See [Git branch modes](#git-branch-modes) |
| `tabWorkspaces.branchSwitchPolicy`    | `ask`, `always`                               | `always` | With `branchSpecific`, whether to ask before switching tab workspaces on every branch switch      |
| `tabWorkspaces.newBranchBootstrap`    | `ask`, `fresh`, `cloneCurrent`                | `ask`    | How a branch with no tab workspaces starts: empty, or with a copy of the current ones             |
| `tabWorkspaces.showBranchInTreeTitle` | `true`, `false`                               | `false`  | Show the current branch in the title of the **Tab Workspaces** view                               |

Every setting can be set per workspace folder. A value that is not one of those listed is treated as
the default.

### Git branch modes

- **`prompt`:** the first time a branch switch is seen, you are asked to choose one of the modes
  below. Your choice is saved to the settings of the folder that holds the repository, or of the
  workspace when the repository is outside its folders. Set it in your user settings to use it
  everywhere.
- **`ignore`:** branch switches do not affect tab workspaces.
- **`carry`:** tab workspaces come with you when you switch branches. It behaves as `ignore`.
- **`branchSpecific`:** each branch has its own tab workspaces. The first time you switch to a
  branch, it starts as `newBranchBootstrap` says; the tab workspaces you had before stay with the
  branch you left.

In a folder with several repositories, each combination of their branches has its own tab
workspaces. When every repository is in detached HEAD, the tab workspaces shared by all branches
are shown.
