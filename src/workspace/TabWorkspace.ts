import * as vscode from 'vscode';
import { Workspace } from '../types/Workspace';
import { WorkspaceFile } from '../types/WorkspaceFile';
import { WorkspaceGroup } from '../types/WorkspaceGroup';
import { WorkspaceCore } from '../types/WorkspaceCore';
import { BranchContext } from '../types/BranchContext';
import { Orientation } from '../types/Orientation';
import { TwDragAndDropController } from '../tree/TwDragAndDropController';
import { TwTreeDataProvider, TreeNode } from '../tree/TwTreeDataProvider';
import { convertCurrentTabs, openWorkspaceGroups } from './WorkspaceActions';
import { VsCodeStateManager } from '../state/VsCodeStateManager';
import { WorkspaceStats } from '../types/WorkspaceStats';
import {
    BranchChangeEvent,
    GitBranchCoordinator,
    getGitBranchMode,
    getBranchSwitchPolicy,
    getNewBranchBootstrap,
} from '../git/GitBranchCoordinator';
import { GitBranchMode } from '../types/GitBranchMode';
import { CrossBranchWorkspaceManager } from '../git/CrossBranchWorkspaceManager';
import { isTerminalTab } from '../types/WorkspaceTab';
import { plainText } from '../ui/plainText';

export class TabWorkspace implements vscode.Disposable {
    private _items: Workspace[];
    private _activeItem?: Workspace;
    private _originalWorkspace?: WorkspaceCore;
    private _stateManager: VsCodeStateManager;
    private _isManipulatingGroups: boolean = false;
    private _onDidChangeTreeData: vscode.EventEmitter<undefined> =
        new vscode.EventEmitter<undefined>();
    private _tabGroupsDisposable?: vscode.Disposable;

    private _twTreeView: vscode.TreeView<TreeNode>;
    private _treeDataProvider: TwTreeDataProvider;
    private _crossBranchManager?: CrossBranchWorkspaceManager;
    /** Branch changes are handled one at a time, in the order they happened. */
    private _branchChanges: Promise<void> = Promise.resolve();

    constructor(workspaceState: vscode.Memento) {
        this._stateManager = new VsCodeStateManager(workspaceState);
        this._items = [];

        // The state manager checks what it reads, so this only guards against the unforeseen: the
        // extension must start, with no tab workspaces at worst, whatever state it finds
        try {
            this._items = this._stateManager.getTabWorkspaceItems() ?? [];
            this._originalWorkspace =
                this._stateManager.getTabWorkspaceOriginalItems();

            const activeWorkspaceName =
                this._stateManager.getActiveTabWorkspaceName();
            if (activeWorkspaceName) {
                this.establishActiveItemByName(activeWorkspaceName);
            }
        } catch (error) {
            console.error('Error loading saved tab workspaces:', error);
            this._items = [];
            this._activeItem = undefined;
            this._originalWorkspace = undefined;
        }

        this._treeDataProvider = new TwTreeDataProvider(
            () => this._items,
            this._onDidChangeTreeData.event
        );

        this._twTreeView = vscode.window.createTreeView('tabWorkspaces', {
            treeDataProvider: this._treeDataProvider,
            showCollapseAll: false,
            canSelectMany: false,
            dragAndDropController: new TwDragAndDropController(
                (draggedName, targetName) => {
                    this.moveItemToTarget(draggedName, targetName);
                }
            ),
        });

        this._tabGroupsDisposable =
            vscode.window.tabGroups.onDidChangeTabGroups(async () => {
                if (this._activeItem && !this._isManipulatingGroups) {
                    // Update the active workspace groups to match current tab groups
                    const core = await convertCurrentTabs();

                    this._activeItem.groups = core.groups;
                    this._activeItem.layout = core.layout;

                    try {
                        await this.persistWorkspacesStates();
                    } catch (error) {
                        console.error('Error persisting state:', error);
                    }
                }
            });

        this.updateWorkspaceCountContext().catch((error) => {
            console.error('Error setting workspace count:', error);
        });

        // If there's a new item, a rename or a delete, persist the state
        this.onDidChangeTreeData(async () => {
            await this.persistWorkspacesStates();
        });
    }

    /**
     * Attempts to add a workspace item to the collection.
     *
     * If the item's name is valid, it is added to the internal list and the tree data is refreshed.
     * Optionally opens the workspace after adding it.
     *
     * @param item - The workspace item to add.
     * @param open - Whether to open the workspace after adding it.
     * @returns `true` if the item was successfully added; otherwise, `false`.
     */
    async tryAddItem(item: Workspace, open: boolean) {
        if (this.nameIsValid(item.name)) {
            this._items.push(item);

            if (open) {
                await this.tryOpen(item.name, true);
            }

            this._onDidChangeTreeData.fire(undefined);

            return true;
        }
        return false;
    }

    async tryOpen(name: string, closeCurrent: boolean) {
        if (this._activeItem && this._activeItem.name === name) {
            // Already open, but ensure state is correct
            this._activeItem.isActive = true;
            this._onDidChangeTreeData.fire(undefined);

            return true;
        }

        if (closeCurrent) {
            await this.close(true);
        }

        this.establishActiveItemByName(name);

        if (this._activeItem) {
            this._isManipulatingGroups = true;
            try {
                await openWorkspaceGroups(
                    this._activeItem.groups,
                    this._activeItem.layout
                );
            } finally {
                this._isManipulatingGroups = false;
            }

            this._onDidChangeTreeData.fire(undefined);

            return true;
        } else if (closeCurrent && this._originalWorkspace) {
            await this.openOriginalGroups();

            this._onDidChangeTreeData.fire(undefined);

            return true;
        }

        return false;
    }

    async openOriginalGroups() {
        if (this._originalWorkspace) {
            this._isManipulatingGroups = true;
            try {
                await openWorkspaceGroups(
                    this._originalWorkspace.groups,
                    this._originalWorkspace.layout
                );
            } finally {
                this._isManipulatingGroups = false;
            }

            this._originalWorkspace = undefined;
        }
    }

    async close(closeGroups: boolean) {
        const core = await convertCurrentTabs();

        try {
            this._isManipulatingGroups = closeGroups;

            if (closeGroups) {
                await vscode.commands.executeCommand(
                    'workbench.action.closeAllEditors'
                );
            }
        } catch (error) {
            console.error('Error closing tabs:', error);
        } finally {
            this._isManipulatingGroups = false;
        }

        try {
            if (this._activeItem) {
                this._activeItem.groups = core.groups;
                this._activeItem.layout = core.layout;
                this._activeItem.isActive = false;

                this._onDidChangeTreeData.fire(undefined);
            } else if (closeGroups) {
                this._originalWorkspace = {
                    groups: core.groups,
                    layout: core.layout,
                };
            }

            await this.persistWorkspacesStates();
        } catch (error) {
            console.error('Error persisting state:', error);
        }

        this._activeItem = undefined;

        try {
            await Promise.all([
                this._stateManager
                    .updateActiveTabWorkspaceName(undefined)
                    .catch((error) => {
                        console.error(
                            'Error updating active workspace name:',
                            error
                        );
                    }),
                vscode.commands.executeCommand(
                    'setContext',
                    'vscode-tab-workspaces.hasActiveWorkspace',
                    undefined
                ),
                vscode.commands.executeCommand(
                    'setContext',
                    'vscode-tab-workspaces.activeWorkspace',
                    undefined
                ),
            ]);
        } catch (error) {
            console.error('Error setting context:', error);
        }
    }

    async tryDeleteItem(name: string) {
        const index = this._items.findIndex((i) => i.name === name);

        if (index !== -1) {
            const confirm = await vscode.window.showWarningMessage(
                `Are you sure you want to delete the workspace "${plainText(name)}"?`,
                { modal: true, detail: 'This action cannot be undone.' },
                'Delete',
                'Cancel'
            );

            if (confirm !== 'Delete') {
                return false;
            }

            this._items.splice(index, 1);

            this._onDidChangeTreeData.fire(undefined);

            return true;
        }

        return false;
    }

    tryRename(oldName: string, newName: string) {
        const item = this._items.find((item) => item.name === oldName);

        if (item && this.nameIsValid(newName)) {
            item.name = newName;

            this._onDidChangeTreeData.fire(undefined);

            return true;
        }

        return false;
    }

    /** A name is valid when it is not blank and no other tab workspace has it. */
    nameIsValid(name: string): boolean {
        return (
            typeof name === 'string' &&
            name.trim() !== '' &&
            !this._items.find((item) => item.name === name)
        );
    }

    onDidChangeTreeData: vscode.Event<Workspace | undefined> =
        this._onDidChangeTreeData.event;

    getNextId(): number {
        return this._items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
    }

    getTabWorkspaceStats(): WorkspaceStats {
        return {
            count: this._items.length,
            hasActiveWorkspace: this.hasActiveItem(),
        };
    }

    /**
     * Update the tree view title (e.g. to append branch name).
     */
    setTreeViewTitle(title: string): void {
        this._twTreeView.title = title;
    }

    getWorkspaceGroups(name: string): WorkspaceGroup[] | undefined {
        return this._items.find((item) => item.name === name)?.groups;
    }

    hasActiveItem(): boolean {
        return this._activeItem !== undefined;
    }

    addToWorkspace(name: string, core: WorkspaceCore): boolean {
        const item = this._items.find((workspace) => workspace.name === name);
        if (!item) {
            return false;
        }

        const groupMap = new Map<string, WorkspaceGroup>();
        item.groups.forEach((group) => {
            groupMap.set(this.getGroupKey(group), group);
        });

        core.groups.forEach((incomingGroup) => {
            const key = this.getGroupKey(incomingGroup);
            const existingGroup = groupMap.get(key);

            if (!existingGroup) {
                item.groups.push({
                    isActive: incomingGroup.isActive,
                    viewColumn: incomingGroup.viewColumn,
                    files: [...incomingGroup.files],
                });
                return;
            }

            const existingKeys = new Set(
                existingGroup.files.map((file) => this.getFileKey(file))
            );

            for (const file of incomingGroup.files) {
                const key = this.getFileKey(file);
                if (!existingKeys.has(key)) {
                    existingGroup.files.push(file);
                    existingKeys.add(key);
                }
            }

            if (incomingGroup.isActive) {
                existingGroup.isActive = true;
            }
        });

        item.layout = core.layout;
        this._onDidChangeTreeData.fire(undefined);
        return true;
    }

    addFilesToWorkspaceGroup(
        name: string,
        groupIndex: number,
        files: WorkspaceFile[],
        markActive: boolean
    ): boolean {
        const item = this._items.find((workspace) => workspace.name === name);
        if (!item) {
            return false;
        }

        const group = item.groups[groupIndex];
        if (!group) {
            return false;
        }

        const existingKeys = new Set(
            group.files.map((file) => this.getFileKey(file))
        );

        for (const file of files) {
            const key = this.getFileKey(file);
            if (!existingKeys.has(key)) {
                group.files.push(file);
                existingKeys.add(key);
            }
        }

        if (markActive) {
            group.isActive = true;
        }

        this._onDidChangeTreeData.fire(undefined);
        return true;
    }

    addGroupsToWorkspace(name: string, groups: WorkspaceGroup[]): boolean {
        const item = this._items.find((workspace) => workspace.name === name);
        if (!item) {
            return false;
        }

        for (const group of groups) {
            item.groups.push({
                isActive: group.isActive,
                viewColumn: group.viewColumn,
                files: [...group.files],
            });
        }

        // Rebuild as a simple equal-width horizontal layout so the new group
        // gets its own column rather than overlapping existing groups.
        const total = item.groups.length;
        item.layout = {
            orientation: Orientation.HORIZONTAL,
            groups: total <= 1 ? [] : Array.from({ length: total }, () => ({})),
        };

        this._onDidChangeTreeData.fire(undefined);
        return true;
    }

    async showQuickPick(
        matchesActiveStateOf: boolean | null,
        showCreateNew?: boolean
    ): Promise<string | undefined> {
        if (this._items.length === 0) {
            vscode.window.showInformationMessage(
                'There are no tab workspaces.'
            );
            return;
        }

        const items = this._items
            .slice()
            .sort(
                (a, b) =>
                    a.isActive === b.isActive
                        ? a.name.localeCompare(b.name)
                        : a.isActive
                          ? -1
                          : 1 // b is active
            )
            .map((item) => {
                return { label: item.name, isActive: item.isActive ?? false };
            });

        const selection = await vscode.window.showQuickPick(
            [
                ...(items.filter((item) =>
                    matchesActiveStateOf === null
                        ? false
                        : item.isActive !== matchesActiveStateOf
                ).length > 0
                    ? [
                          {
                              label:
                                  (matchesActiveStateOf
                                      ? 'Inactive'
                                      : 'Active') + ' workspaces are hidden',
                              kind: vscode.QuickPickItemKind.Separator,
                          } as vscode.QuickPickItem,
                      ]
                    : []),
                ...items
                    .filter((item) =>
                        matchesActiveStateOf === null
                            ? true
                            : item.isActive === matchesActiveStateOf
                    )
                    .map<vscode.QuickPickItem>((item) => ({
                        label: item.label,
                    })),
                ...(showCreateNew
                    ? [
                          {
                              label: 'Create New Workspace',
                              description: 'Use a new name',
                          } as vscode.QuickPickItem,
                      ]
                    : []),
            ],
            {
                placeHolder: 'Select a workspace',
            }
        );

        return selection?.label;
    }

    async fileRenameHandler(event: vscode.FileRenameEvent) {
        // Update all WorkspaceFile paths that match oldUri to newUri
        let changed = false;

        for (const { oldUri, newUri } of event.files) {
            for (const ws of this._items ?? []) {
                for (const group of ws.groups) {
                    for (const file of group.files) {
                        if (
                            file.tab &&
                            typeof file.tab === 'object' &&
                            'uri' in file.tab &&
                            file.tab.uri === oldUri.toString()
                        ) {
                            file.tab.uri = newUri.toString();
                            changed = true;
                        }
                    }
                }
            }
        }

        if (changed) {
            await this.persistWorkspacesStates();
        }
    }

    async fileDeleteHandler(e: vscode.FileDeleteEvent) {
        // Mark deleted files as a custom view
        let changed = false;

        for (const uri of e.files.map((f) => f.toString())) {
            for (const ws of this._items ?? []) {
                for (const group of ws.groups) {
                    for (const file of group.files) {
                        if (
                            file.tab &&
                            typeof file.tab === 'object' &&
                            'uri' in file.tab &&
                            file.tab.uri === uri
                        ) {
                            const currentName = file.name;
                            const deletedSuffix = ' (deleted)';

                            // Set to a custom view type
                            file.tab = { viewType: 'tw_deleted-file', uri };
                            file.name = currentName.endsWith(deletedSuffix)
                                ? currentName
                                : currentName + deletedSuffix;
                            changed = true;
                        }
                    }
                }
            }
        }

        if (changed) {
            await this.persistWorkspacesStates();
        }
    }

    // ── Cross-branch integration ───────────────────────────────────

    /**
     * Initialize the cross-branch workspace manager.  Call after
     * the GitBranchCoordinator is activated.
     */
    initializeCrossBranchManager(gitCoordinator: GitBranchCoordinator): void {
        this._crossBranchManager = new CrossBranchWorkspaceManager(
            this._stateManager,
            gitCoordinator
        );

        this._treeDataProvider.setCrossBranchSupplier(
            () => this._crossBranchManager?.getAllCrossBranchWorkspaces() ?? []
        );

        this.updateCrossBranchContext();
    }

    /**
     * Access the cross-branch manager (for command handlers).
     */
    getCrossBranchManager(): CrossBranchWorkspaceManager | undefined {
        return this._crossBranchManager;
    }

    /**
     * Move a workspace from another branch to the current branch.
     */
    async crossBranchMoveToCurrentBranch(
        branchContext: BranchContext,
        workspaceName: string
    ): Promise<void> {
        if (!this._crossBranchManager) {
            return;
        }

        const moved = await this._crossBranchManager.moveToCurrentBranch(
            branchContext,
            [workspaceName]
        );

        if (moved) {
            await this.reloadFromState();
            this.updateCrossBranchContext();
        }
    }

    /**
     * Copy a workspace from another branch to the current branch.
     */
    async crossBranchCopyToCurrentBranch(
        branchContext: BranchContext,
        workspaceName: string
    ): Promise<void> {
        if (!this._crossBranchManager) {
            return;
        }

        const copied = await this._crossBranchManager.copyToCurrentBranch(
            branchContext,
            [workspaceName]
        );

        if (copied) {
            await this.reloadFromState();
            this.updateCrossBranchContext();
        }
    }

    /**
     * Delete a workspace from another branch.
     */
    async crossBranchDeleteWorkspace(
        branchContext: BranchContext,
        workspaceName: string
    ): Promise<void> {
        if (!this._crossBranchManager) {
            return;
        }

        const deleted = await this._crossBranchManager.deleteWorkspace(
            branchContext,
            workspaceName
        );

        if (deleted) {
            this._onDidChangeTreeData.fire(undefined);
            this.updateCrossBranchContext();
        }
    }

    /**
     * Delete all workspaces from a specific branch.
     */
    async crossBranchDeleteAllFromBranch(): Promise<void> {
        if (!this._crossBranchManager) {
            return;
        }

        const entries = this._crossBranchManager.getOtherBranches();

        if (entries.length === 0) {
            vscode.window.showInformationMessage(
                'No workspaces on other branches.'
            );
            return;
        }

        // Let user pick which branch to purge
        const pick = await vscode.window.showQuickPick(
            entries.map((e) => ({
                label: e.context.label,
                description: `${e.workspaceCount} workspace${e.workspaceCount === 1 ? '' : 's'}${e.isOrphaned ? ' (deleted branch)' : ''}`,
                context: e.context,
            })),
            {
                placeHolder: 'Select a branch to delete all its workspaces',
            }
        );

        if (!pick) {
            return;
        }

        const deleted = await this._crossBranchManager.deleteAllFromBranch(
            (pick as { context: BranchContext }).context
        );

        if (deleted) {
            this._onDidChangeTreeData.fire(undefined);
            this.updateCrossBranchContext();
        }
    }

    /**
     * Browse all workspaces across branches (quick pick).
     */
    async crossBranchBrowseAll(): Promise<void> {
        if (!this._crossBranchManager) {
            vscode.window.showInformationMessage(
                'Cross-branch browsing requires branch-specific mode.'
            );
            return;
        }

        await this._crossBranchManager.browseAllWorkspaces(async () => {
            await this.reloadFromState();
            this._onDidChangeTreeData.fire(undefined);
            this.updateCrossBranchContext();
        });
    }

    /**
     * Trigger orphan detection and prompt. Called after branch
     * changes when in branchSpecific mode.
     */
    async checkForOrphanedBranches(): Promise<void> {
        if (!this._crossBranchManager) {
            return;
        }

        await this._crossBranchManager.promptOrphanedBranches(async () => {
            await this.reloadFromState();
            this._onDidChangeTreeData.fire(undefined);
            this.updateCrossBranchContext();
        });
    }

    /**
     * Update the `hasCrossBranchData` context used for menu/command
     * enablement.
     */
    private updateCrossBranchContext(): void {
        const hasData =
            (this._crossBranchManager?.getOtherBranches().length ?? 0) > 0;

        vscode.commands.executeCommand(
            'setContext',
            'vscode-tab-workspaces.hasCrossBranchData',
            hasData || undefined
        );
    }

    dispose() {
        try {
            this._twTreeView.dispose();
            this._tabGroupsDisposable?.dispose();
            this._onDidChangeTreeData.dispose();
        } catch (error) {
            console.error('Error disposing tree view:', error);
        }
    }

    moveItem(name: string, direction: 'up' | 'down'): boolean {
        const index = this._items.findIndex((item) => item.name === name);
        if (index === -1) {
            return false;
        }

        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= this._items.length) {
            return false;
        }

        const [item] = this._items.splice(index, 1);
        this._items.splice(targetIndex, 0, item);
        this._onDidChangeTreeData.fire(undefined);
        return true;
    }

    moveItemToTarget(draggedName: string, targetName?: string): boolean {
        if (draggedName === targetName) {
            return false;
        }

        const sourceIndex = this._items.findIndex(
            (item) => item.name === draggedName
        );
        if (sourceIndex === -1) {
            return false;
        }

        if (!targetName) {
            if (sourceIndex === this._items.length - 1) {
                return false;
            }

            const [dragged] = this._items.splice(sourceIndex, 1);
            this._items.push(dragged);
            this._onDidChangeTreeData.fire(undefined);
            return true;
        }

        const targetIndex = this._items.findIndex(
            (item) => item.name === targetName
        );
        if (targetIndex === -1) {
            return false;
        }

        const [dragged] = this._items.splice(sourceIndex, 1);
        this._items.splice(targetIndex, 0, dragged);
        this._onDidChangeTreeData.fire(undefined);

        return true;
    }

    /** Saves the tab workspaces in memory under a namespace other than the current one. */
    private async persistWorkspacesStatesIn(namespace: BranchContext) {
        try {
            await Promise.all([
                this._stateManager.updateItemsIn(namespace, this._items),
                this._stateManager.updateOriginalIn(
                    namespace,
                    this._originalWorkspace
                ),
                this._stateManager.updateActiveNameIn(
                    namespace,
                    this._activeItem?.name
                ),
            ]);
        } catch (error) {
            console.error('Error persisting state:', error);
        }
    }

    private async persistWorkspacesStates() {
        try {
            await Promise.all([
                this._stateManager.updateTabWorkspaces(this._items),
                this._stateManager.updateTabWorkspaceOriginal(
                    this._originalWorkspace
                ),
                this._stateManager.updateActiveTabWorkspaceName(
                    this._activeItem?.name
                ),
                this.updateWorkspaceCountContext(),
            ]);
        } catch (error) {
            console.error('Error persisting state:', error);
        }
    }

    private async updateWorkspaceCountContext() {
        await vscode.commands.executeCommand(
            'setContext',
            'vscode-tab-workspaces.workspaceCount',
            this._items.length
        );
    }

    private getGroupKey(group: WorkspaceGroup): string {
        return String(group.viewColumn ?? 'unknown');
    }

    private getFileKey(file: WorkspaceFile): string {
        const tab = file.tab;

        if (tab === 'TERMINAL') {
            return `terminal:${file.name}`;
        }

        if (typeof tab === 'object') {
            const uri = 'uri' in tab && tab.uri ? tab.uri : '';
            const viewType =
                'viewType' in tab && tab.viewType ? tab.viewType : '';
            const notebookType =
                'notebookType' in tab && tab.notebookType
                    ? tab.notebookType
                    : '';
            const original =
                'original' in tab && tab.original ? tab.original : '';
            const modified =
                'modified' in tab && tab.modified ? tab.modified : '';
            const name = isTerminalTab(tab) ? tab.name : '';
            const cwd = isTerminalTab(tab) ? (tab.cwd ?? '') : '';

            return [
                'tab',
                uri,
                viewType,
                notebookType,
                original,
                modified,
                name,
                cwd,
            ].join('|');
        }

        return `tab:${file.name}`;
    }

    private establishActiveItemByName(name: string) {
        this._activeItem = this._items.find((item) => item.name === name);

        if (this._activeItem) {
            this._activeItem.isActive = true;

            vscode.commands.executeCommand(
                'setContext',
                'vscode-tab-workspaces.hasActiveWorkspace',
                true
            );

            vscode.commands.executeCommand(
                'setContext',
                'vscode-tab-workspaces.activeWorkspace',
                this._activeItem.name
            );

            this._stateManager
                .updateActiveTabWorkspaceName(this._activeItem?.name)
                .catch((error) => {
                    console.error(
                        'Error updating active workspace name:',
                        error
                    );
                });
        }
    }

    // ── Branch-aware helpers ───────────────────────────────────────

    /**
     * Called once after GitBranchCoordinator activation to restore
     * the correct branch context when VS Code restarts with
     * `branchSpecific` mode already configured.
     *
     * Without this the constructor would load from global keys and
     * the user would see stale/empty data until their next branch
     * switch.
     *
     * @param composite  The composite context from the coordinator,
     *                   or `undefined` when no repos have a known
     *                   branch yet.
     * @param settingsScope  A repo URI used for reading resource-scoped
     *                       settings, or `undefined` for the global scope.
     */
    async initializeBranchContext(
        composite: BranchContext | undefined,
        settingsScope: vscode.Uri | undefined
    ): Promise<void> {
        const mode = getGitBranchMode(settingsScope);

        if (mode !== 'branchSpecific' || !composite) {
            return;
        }

        // First time entering branch-specific mode for this composite?
        // Migrate global data so nothing is lost.
        if (!this._stateManager.hasBranchState(composite.compositeKey)) {
            await this._stateManager.migrateGlobalToBranch(composite);
        }

        this._stateManager.setBranchContext(composite);
        await this.reloadFromState();
    }

    /**
     * Called whenever a Git branch change is detected. Changes are handled one at a time, in the
     * order they happened, even when one waits on a prompt: two handled at once could each save
     * one branch's tab workspaces under the other's name.
     *
     * 1.  Read the configured `gitBranchMode`.
     * 2.  If `prompt`, show first-time selection and persist it.
     * 3.  If `ignore` or `carry`, do nothing (workspaces follow the user).
     * 4.  If `branchSpecific`, swap workspace state to the target composite namespace
     *     (bootstrapping if unseen).
     */
    handleBranchChange(event: BranchChangeEvent): Promise<void> {
        const handled = this._branchChanges.then(() =>
            this.applyBranchChange(event)
        );

        this._branchChanges = handled.catch((error) => {
            console.error('Error handling a branch change:', error);
        });

        return handled;
    }

    private async applyBranchChange(event: BranchChangeEvent): Promise<void> {
        let mode = getGitBranchMode(event.repoUri);

        // ── First-time prompt ──────────────────────────────────────
        if (mode === 'prompt') {
            const chosen = await this.showFirstTimeBranchPrompt();
            if (!chosen) {
                // User dismissed — treat this switch as "ignore" but
                // don't persist; they will get prompted again next time.
                return;
            }
            mode = chosen;
            await this.persistBranchModeSetting(chosen, event.repoUri);
        }

        // ── Ignore / Carry ─────────────────────────────────────────
        if (mode === 'ignore' || mode === 'carry') {
            // If we were previously in branch-specific mode, revert
            // to the global namespace so data is shared across branches.
            if (this._stateManager.getBranchContext()) {
                this._stateManager.setBranchContext(undefined);
                await this.reloadFromState();
            }
            return;
        }

        // ── Branch-specific ────────────────────────────────────────
        const policy = getBranchSwitchPolicy(event.repoUri);

        if (policy === 'ask') {
            const proceed = await this.askBranchSwitchConfirmation(
                event.currentLabel
            );
            if (!proceed) {
                return;
            }
        }

        // Save the tab workspaces in memory under the composite the change left
        if (event.previousCompositeKey && event.previousLabel) {
            const previous: BranchContext = {
                compositeKey: event.previousCompositeKey,
                label: event.previousLabel,
            };

            await this.persistWorkspacesStatesIn(previous);
            await this._stateManager.addToBranchIndex(
                event.previousCompositeKey
            );
        }

        if (!event.currentCompositeKey || !event.currentLabel) {
            // All repos detached HEAD — fall back to global namespace
            this._stateManager.setBranchContext(undefined);
            await this.reloadFromState();
            return;
        }

        const newContext: BranchContext = {
            compositeKey: event.currentCompositeKey,
            label: event.currentLabel,
        };

        if (this._stateManager.hasBranchState(newContext.compositeKey)) {
            this._stateManager.setBranchContext(newContext);
            await this.reloadFromState();
            return;
        }

        // A composite with no saved state: decide how it starts before switching to it, so
        // nothing is saved under it while the question is open
        const bootstrap = await this.chooseNewBranchBootstrap(
            newContext.label,
            event.repoUri
        );

        if (bootstrap === 'fresh') {
            this._items = [];
            if (this._activeItem) {
                this._activeItem.isActive = false;
                this._activeItem = undefined;
            }
            this._originalWorkspace = undefined;
        }

        this._stateManager.setBranchContext(newContext);
        await this.persistWorkspacesStatesIn(newContext);
        await this._stateManager.addToBranchIndex(newContext.compositeKey);

        this._onDidChangeTreeData.fire(undefined);
        await this.updateWorkspaceCountContext();
    }

    /**
     * Reload items / active workspace from the current state-manager
     * context (which may be branch-scoped or global).
     */
    private async reloadFromState(): Promise<void> {
        // Close visually (remove active marker) without touching tabs
        if (this._activeItem) {
            this._activeItem.isActive = false;
            this._activeItem = undefined;
        }

        this._items = this._stateManager.getTabWorkspaceItems() ?? [];

        this._originalWorkspace =
            this._stateManager.getTabWorkspaceOriginalItems();

        const activeWorkspaceName =
            this._stateManager.getActiveTabWorkspaceName();
        if (activeWorkspaceName) {
            this.establishActiveItemByName(activeWorkspaceName);
        }

        this._onDidChangeTreeData.fire(undefined);
        await this.updateWorkspaceCountContext();
    }

    /**
     * How a composite seen for the first time starts: with no tab workspaces, or a copy of the
     * ones in memory.
     */
    private async chooseNewBranchBootstrap(
        label: string,
        scope: vscode.Uri
    ): Promise<'fresh' | 'cloneCurrent'> {
        const bootstrap = getNewBranchBootstrap(scope);

        if (bootstrap !== 'ask') {
            return bootstrap;
        }

        return (await this.askNewBranchBootstrap(label)) ?? 'fresh';
    }

    // ── Prompt helpers ─────────────────────────────────────────────

    private async showFirstTimeBranchPrompt(): Promise<
        GitBranchMode | undefined
    > {
        const pick = await vscode.window.showQuickPick(
            [
                {
                    label: 'Ignore branch switches',
                    description:
                        'Tab workspaces are not affected by Git branches',
                    value: 'ignore' as GitBranchMode,
                },
                {
                    label: 'Bring workspaces with me',
                    description:
                        'Keep the same tab workspaces when switching branches',
                    value: 'carry' as GitBranchMode,
                },
                {
                    label: 'Branch-specific workspaces',
                    description:
                        'Each branch gets its own set of tab workspaces',
                    value: 'branchSpecific' as GitBranchMode,
                },
            ],
            {
                title: 'Tab Workspaces — Git Branch Behavior',
                placeHolder:
                    'How should Tab Workspaces handle branch switches?',
                ignoreFocusOut: true,
            }
        );

        return pick?.value;
    }

    private async persistBranchModeSetting(
        mode: GitBranchMode,
        scope: vscode.Uri
    ): Promise<void> {
        const config = vscode.workspace.getConfiguration(
            'tabWorkspaces',
            scope
        );

        // The folder's settings when the repository is in a workspace folder; otherwise (a
        // repository above the folders of a multi-root workspace) the workspace's. If neither can
        // be written, the choice still applies to this switch and is asked again next time.
        let saved = false;

        for (const target of [
            vscode.ConfigurationTarget.WorkspaceFolder,
            vscode.ConfigurationTarget.Workspace,
        ]) {
            try {
                await config.update('gitBranchMode', mode, target);
                saved = true;
                break;
            } catch {
                // Try the next target
            }
        }

        if (!saved) {
            return;
        }

        // Inform user they can change scope
        vscode.window
            .showInformationMessage(
                `Tab Workspaces will now "${mode === 'ignore' ? 'ignore' : mode === 'carry' ? 'carry workspaces across' : 'use branch-specific'}" branch switches. This has been saved to your workspace settings — you can change it in your User Settings to apply it everywhere.`,
                'Open Settings'
            )
            .then((action) => {
                if (action === 'Open Settings') {
                    vscode.commands.executeCommand(
                        'workbench.action.openSettings',
                        'tabWorkspaces.gitBranchMode'
                    );
                }
            });
    }

    private async askBranchSwitchConfirmation(
        label: string | undefined
    ): Promise<boolean> {
        const display = plainText(label ?? 'detached HEAD');
        const answer = await vscode.window.showInformationMessage(
            `Switch Tab Workspaces to "${display}"?`,
            { modal: false },
            'Yes',
            'No'
        );
        return answer === 'Yes';
    }

    private async askNewBranchBootstrap(
        branch: string
    ): Promise<'fresh' | 'cloneCurrent' | undefined> {
        const pick = await vscode.window.showQuickPick(
            [
                {
                    label: 'Start fresh',
                    description: 'Begin with no tab workspaces',
                    value: 'fresh' as const,
                },
                {
                    label: 'Clone current workspaces',
                    description: 'Copy existing tab workspaces to this branch',
                    value: 'cloneCurrent' as const,
                },
            ],
            {
                title: `New branch "${plainText(branch)}" — Bootstrap Tab Workspaces`,
                placeHolder: 'How should the new branch start?',
                ignoreFocusOut: true,
            }
        );

        return pick?.value;
    }
}
