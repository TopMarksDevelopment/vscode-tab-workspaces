import * as vscode from 'vscode';
import * as path from 'path';
import {
    DELETED_FILE_SCHEME,
    buildSimpleLayout,
    convertCurrentTabs,
    convertEditorToItem,
    deletedFileText,
} from '../workspace/WorkspaceActions';
import { plainText } from '../ui/plainText';
import { TabWorkspace } from '../workspace/TabWorkspace';
import { Orientation } from '../types/Orientation';
import { WorkspaceCore } from '../types/WorkspaceCore';
import { Workspace } from '../types/Workspace';
import { TreeNode } from '../tree/TwTreeDataProvider';
import {
    promptForWorkspaceName,
    promptForWorkspaceTarget,
    promptOpenNow,
    promptForWorkspaceGroup,
} from '../ui/workspacePrompts';

// Commands register

export function registerSubscriptions(
    subscriptions: vscode.Disposable[],
    tw: TabWorkspace
) {
    subscriptions.push(
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.addTab',
            addTabCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.addGroupOfTabs',
            addGroupOfTabsCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.addFileToWorkspace',
            addFileToWorkspaceCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.create',
            createCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.open',
            openCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.close',
            closeCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.rename',
            renameCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.delete',
            deleteCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.moveUp',
            moveUpCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.moveDown',
            moveDownCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.browseAllWorkspaces',
            browseAllWorkspacesCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.moveToCurrentBranch',
            moveToCurrentBranchCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.copyToCurrentBranch',
            copyToCurrentBranchCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.deleteCrossBranchWorkspace',
            deleteCrossBranchWorkspaceCommand
        ),
        vscode.commands.registerCommand(
            'vscode-tab-workspaces.deleteAllFromBranch',
            deleteAllFromBranchCommand
        ),
        vscode.workspace.onDidRenameFiles(tw.fileRenameHandler.bind(tw)),
        vscode.workspace.onDidDeleteFiles(tw.fileDeleteHandler.bind(tw)),
        vscode.workspace.registerTextDocumentContentProvider(
            DELETED_FILE_SCHEME,
            { provideTextDocumentContent: deletedFileText }
        )
    );

    async function createCommand() {
        // Find any selected tabs
        const allGroupsPromise = new Promise<WorkspaceCore>((resolve) => {
            resolve(convertCurrentTabs());
        });

        const name = await promptForWorkspaceName(tw);

        if (!name) {
            return;
        }

        // Create quickpick for "What files to include?" with none, all or selected(if any)
        const items: vscode.QuickPickItem[] = [
            {
                label: 'All',
                description: 'Include all open tabs',
            },
            {
                label: 'None',
                description: 'Create an empty workspace',
            },
        ];

        const allGroupsCore = await allGroupsPromise,
            allGroups = allGroupsCore.groups;

        if (allGroups.length > 0) {
            items.splice(1, 0, {
                label: 'Choose',
                description: 'Choose which tabs to include',
            });

            if (allGroups.filter((tab) => tab.isActive).length > 0) {
                items.splice(2, 0, {
                    label: 'Active tabs',
                    description: 'Include only active tabs',
                    detail: 'The tabs you can see the contents of',
                });
            }
        }

        const whatToIncludePicker = await vscode.window.showQuickPick(items, {
            placeHolder: 'What tabs do you want to include?',
        });

        if (whatToIncludePicker === undefined) {
            // User cancelled prompt, so must have been a mistake
            return;
        }

        let workspaceCore: WorkspaceCore;
        switch (whatToIncludePicker.label) {
            case 'All':
                workspaceCore = await convertCurrentTabs();
                break;

            case 'Active tabs':
                workspaceCore = { groups: [], layout: allGroupsCore.layout };

                // Create a group per-active tab
                for (const group of allGroups) {
                    workspaceCore.groups.push({
                        isActive: group.isActive,
                        viewColumn: group.viewColumn,
                        files: group.files.filter((f) => f.isActive),
                    });
                }
                break;

            case 'Choose': {
                const whichTabsPicker = await vscode.window.showQuickPick(
                    allGroups
                        .map((group, index) => {
                            return [
                                {
                                    label: `Group ${index + 1}`,
                                    kind: vscode.QuickPickItemKind.Separator,
                                },
                                ...group.files.map<vscode.QuickPickItem>(
                                    (f) => {
                                        return {
                                            label: f.name,
                                            detail:
                                                f.tab instanceof Object &&
                                                'uri' in f.tab
                                                    ? f.tab.uri
                                                    : undefined,
                                        };
                                    }
                                ),
                            ];
                        })
                        .flat(),
                    {
                        placeHolder: 'What tabs do you want to include?',
                        canPickMany: true,
                    }
                );

                if (whichTabsPicker === undefined) {
                    // User cancelled prompt, so must have been a mistake
                    return;
                }

                const chosenGroups = allGroups
                    .map((group) => {
                        return {
                            isActive: group.isActive,
                            viewColumn: group.viewColumn,
                            files: group.files.filter((file) =>
                                whichTabsPicker.find(
                                    (item) => item.label === file.name
                                )
                            ),
                        };
                    })
                    .filter((group) => group.files.length > 0);

                workspaceCore = {
                    groups: chosenGroups,
                    layout: buildSimpleLayout(chosenGroups.length),
                };

                break;
            }

            default:
                workspaceCore = {
                    groups: [],
                    layout: { groups: [], orientation: Orientation.HORIZONTAL },
                };
                break;
        }

        // Ask if they want to open it
        const open = await promptOpenNow();

        const result = await tw.tryAddItem(
            {
                id: tw.getNextId(),
                name,
                groups: workspaceCore.groups,
                layout: workspaceCore.layout,
            },
            open
        );

        if (!result) {
            vscode.window.showErrorMessage('Failed to add workspace');
        }
    }

    async function openCommand(name: string | Workspace | undefined) {
        if (name === undefined) {
            name = await tw.showQuickPick(false);
        }

        if (name === undefined) {
            // No name still, user must have cancelled
            return;
        }

        await tw.tryOpen(getWorkspaceName(name), true);
    }

    async function closeCommand() {
        if (!tw.hasActiveItem()) {
            vscode.window.showErrorMessage('No active workspace to close');
            return;
        }

        await tw.close(true);
        await tw.openOriginalGroups();
    }

    async function renameCommand(
        oldName: string | Workspace | undefined,
        newName: string | undefined
    ) {
        if (oldName === undefined) {
            oldName = await tw.showQuickPick(null);

            if (oldName === undefined) {
                // No name still, user must have cancelled
                return;
            }
        }

        if (newName === undefined) {
            const currentName = getWorkspaceName(oldName);
            newName = await vscode.window.showInputBox({
                prompt: 'Enter new workspace name',
                value: currentName,
                valueSelection: [0, currentName.length],
            });

            if (newName === undefined) {
                // No name still, user must have cancelled
                return;
            }
        }

        const currentName = getWorkspaceName(oldName);

        if (!tw.tryRename(currentName, newName)) {
            await vscode.window.showErrorMessage(
                `Failed to rename workspace from "${plainText(currentName)}" to "${plainText(newName)}". The new name may be blank or already in use.`
            );
        }
    }

    async function deleteCommand(
        workspaceName: string | Workspace | undefined
    ) {
        if (workspaceName === undefined) {
            workspaceName = await tw.showQuickPick(false);

            if (workspaceName === undefined) {
                // No name still, user must have cancelled
                return;
            }
        }

        await tw.tryDeleteItem(getWorkspaceName(workspaceName));
    }

    function getWorkspaceName(input: string | Workspace): string {
        return input instanceof Object && 'name' in input ? input.name : input;
    }

    async function addTabCommand(tab?: vscode.Tab) {
        const target = await promptForWorkspaceTarget(tw, false);
        if (!target) {
            return;
        }

        let workspaceCore: WorkspaceCore;

        if (tab) {
            // Called from tab context menu — only add the right-clicked tab
            const group = vscode.window.tabGroups.all.find((g) =>
                g.tabs.includes(tab)
            );
            if (!group) {
                return;
            }

            const file = convertEditorToItem(tab, [...vscode.window.terminals]);
            if (!file) {
                vscode.window.showInformationMessage(
                    'Cannot add this tab type to a workspace.'
                );
                return;
            }

            workspaceCore = {
                groups: [
                    {
                        isActive: group.isActive,
                        viewColumn: group.viewColumn,
                        files: [file],
                    },
                ],
                layout: { groups: [], orientation: Orientation.HORIZONTAL },
            };
        } else {
            workspaceCore = await convertCurrentTabs();
            if (workspaceCore.groups.length === 0) {
                vscode.window.showInformationMessage('No open tabs to add.');
                return;
            }
        }

        if (target.isNew) {
            const result = await tw.tryAddItem(
                {
                    id: tw.getNextId(),
                    name: target.name,
                    groups: workspaceCore.groups,
                    layout: workspaceCore.layout,
                },
                await promptOpenNow()
            );

            if (!result) {
                vscode.window.showErrorMessage('Failed to add workspace');
                return;
            }
        } else {
            const updated = await addTabsToExistingWorkspace(
                target.name,
                workspaceCore
            );
            if (!updated) {
                vscode.window.showErrorMessage(
                    'Failed to add tabs to workspace.'
                );
                return;
            }

            if (await promptOpenNow()) {
                await tw.tryOpen(target.name, true);
            }
        }
    }

    async function addGroupOfTabsCommand() {
        const target = await promptForWorkspaceTarget(tw, false);
        if (!target) {
            return;
        }

        const workspaceCore = await convertCurrentTabs();
        const activeGroups = workspaceCore.groups.filter(
            (group) => group.isActive
        );

        if (activeGroups.length === 0) {
            vscode.window.showInformationMessage(
                'No active editor group to add.'
            );
            return;
        }

        const openNow = await promptOpenNow();

        if (target.isNew) {
            // Use a simple layout — full editor layout includes slots for groups not being saved
            const result = await tw.tryAddItem(
                {
                    id: tw.getNextId(),
                    name: target.name,
                    groups: activeGroups,
                    layout: buildSimpleLayout(activeGroups.length),
                },
                openNow
            );

            if (!result) {
                vscode.window.showErrorMessage('Failed to add workspace');
                return;
            }
        } else {
            // Add as new group(s) — don't merge into an existing group
            const added = tw.addGroupsToWorkspace(target.name, activeGroups);
            if (!added) {
                vscode.window.showErrorMessage(
                    'Failed to add tabs to workspace.'
                );
                return;
            }

            if (openNow) {
                await tw.tryOpen(target.name, true);
            }
        }
    }

    async function moveUpCommand(item: Workspace) {
        if (!item) {
            return;
        }

        if (!tw.moveItem(item.name, 'up')) {
            vscode.window.showInformationMessage('Workspace already at top.');
        }
    }

    async function moveDownCommand(item: Workspace) {
        if (!item) {
            return;
        }

        if (!tw.moveItem(item.name, 'down')) {
            vscode.window.showInformationMessage(
                'Workspace already at bottom.'
            );
        }
    }

    // ── Cross-branch commands ──────────────────────────────────────

    async function browseAllWorkspacesCommand() {
        await tw.crossBranchBrowseAll();
    }

    async function moveToCurrentBranchCommand(item: TreeNode | undefined) {
        if (!item?.branchContext) {
            return;
        }
        await tw.crossBranchMoveToCurrentBranch(item.branchContext, item.name);
    }

    async function copyToCurrentBranchCommand(item: TreeNode | undefined) {
        if (!item?.branchContext) {
            return;
        }
        await tw.crossBranchCopyToCurrentBranch(item.branchContext, item.name);
    }

    async function deleteCrossBranchWorkspaceCommand(
        item: TreeNode | undefined
    ) {
        if (!item?.branchContext) {
            return;
        }
        await tw.crossBranchDeleteWorkspace(item.branchContext, item.name);
    }

    async function deleteAllFromBranchCommand() {
        await tw.crossBranchDeleteAllFromBranch();
    }

    async function addFileToWorkspaceCommand(resource?: vscode.Uri) {
        if (!resource) {
            vscode.window.showInformationMessage('No file selected.');
            return;
        }

        const target = await promptForWorkspaceTarget(tw, false);
        if (!target) {
            return;
        }

        const fileName = path.basename(resource.fsPath || resource.path);
        const file = {
            name: fileName,
            isActive: true,
            isPreview: false,
            tab: { uri: resource.toString() },
        };

        // Don't `promptOpenNow` yet, Tab Workspace might have groups to choose from

        if (target.isNew) {
            const viewColumn =
                vscode.window.activeTextEditor?.viewColumn ??
                vscode.ViewColumn.One;
            const result = await tw.tryAddItem(
                {
                    id: tw.getNextId(),
                    name: target.name,
                    groups: [
                        {
                            isActive: true,
                            viewColumn,
                            files: [file],
                        },
                    ],
                    layout: {
                        orientation: Orientation.HORIZONTAL,
                        groups: [],
                    },
                },
                await promptOpenNow()
            );

            if (!result) {
                vscode.window.showErrorMessage('Failed to add workspace');
                return;
            }
        } else {
            const updated = await addTabsToExistingWorkspace(target.name, {
                groups: [
                    {
                        isActive: true,
                        viewColumn:
                            vscode.window.activeTextEditor?.viewColumn ??
                            vscode.ViewColumn.One,
                        files: [file],
                    },
                ],
                layout: await vscode.commands.executeCommand(
                    'vscode.getEditorLayout'
                ),
            });

            if (!updated) {
                vscode.window.showErrorMessage(
                    'Failed to add file to workspace.'
                );
                return;
            }

            if (await promptOpenNow()) {
                await tw.tryOpen(target.name, true);
            }
        }
    }

    async function addTabsToExistingWorkspace(
        workspaceName: string,
        core: WorkspaceCore
    ): Promise<boolean> {
        const groups = tw.getWorkspaceGroups(workspaceName) ?? [];
        const files = core.groups.flatMap((group) => group.files);
        const markActive = core.groups.some((group) => group.isActive);

        if (files.length === 0) {
            return false;
        }

        if (groups.length <= 1) {
            const groupIndex = 0;
            return tw.addFilesToWorkspaceGroup(
                workspaceName,
                groupIndex,
                files,
                markActive
            );
        }

        const selection = await promptForWorkspaceGroup(workspaceName, groups);
        if (selection === undefined) {
            return false;
        }

        return tw.addFilesToWorkspaceGroup(
            workspaceName,
            selection,
            files,
            markActive
        );
    }
}
