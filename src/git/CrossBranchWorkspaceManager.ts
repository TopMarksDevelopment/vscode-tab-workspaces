import * as vscode from 'vscode';
import { BranchContext, parseCompositeKey } from '../types/BranchContext';
import { VsCodeStateManager } from '../state/VsCodeStateManager';
import { Workspace } from '../types/Workspace';
import { GitBranchCoordinator } from './GitBranchCoordinator';
import { plainText } from '../ui/plainText';

/**
 * Represents a workspace from another branch, enriched with its
 * branch origin and orphan status.
 */
export interface CrossBranchWorkspace {
    workspace: Workspace;
    branchContext: BranchContext;
    isOrphaned: boolean;
}

/**
 * A branch entry with its orphan status and workspace count.
 */
export interface BranchEntry {
    context: BranchContext;
    isOrphaned: boolean;
    workspaceCount: number;
}

/**
 * Orchestrates cross-branch workspace operations: browsing,
 * migrating, copying, and deleting workspaces from other branches.
 */
export class CrossBranchWorkspaceManager {
    /**
     * Track orphaned branches we've already prompted about in this
     * session so we don't spam the user.
     */
    private _dismissedOrphans = new Set<string>();

    constructor(
        private readonly _stateManager: VsCodeStateManager,
        private readonly _gitCoordinator: GitBranchCoordinator
    ) {}

    // ── Discovery ──────────────────────────────────────────────────

    /**
     * Get all branch entries (excluding the currently active branch
     * context) with orphan status and workspace counts.
     */
    getOtherBranches(): BranchEntry[] {
        const currentCtx = this._stateManager.getBranchContext();
        const allContexts = this._stateManager.getAllBranchContexts();

        return allContexts
            .filter(
                (ctx) =>
                    !(
                        currentCtx &&
                        ctx.compositeKey === currentCtx.compositeKey
                    )
            )
            .map((ctx) => ({
                context: ctx,
                isOrphaned: this.isBranchOrphaned(ctx),
                workspaceCount:
                    this._stateManager.getWorkspacesForBranch(ctx).length,
            }))
            .filter((entry) => entry.workspaceCount > 0);
    }

    /**
     * Get all workspaces from other branches, enriched with metadata.
     */
    getAllCrossBranchWorkspaces(): CrossBranchWorkspace[] {
        const result: CrossBranchWorkspace[] = [];

        for (const entry of this.getOtherBranches()) {
            const workspaces = this._stateManager.getWorkspacesForBranch(
                entry.context
            );
            for (const ws of workspaces) {
                result.push({
                    workspace: ws,
                    branchContext: entry.context,
                    isOrphaned: entry.isOrphaned,
                });
            }
        }

        return result;
    }

    /**
     * Detect orphaned branches (in index but git branch deleted).
     */
    getOrphanedBranches(): BranchEntry[] {
        return this.getOtherBranches().filter((e) => e.isOrphaned);
    }

    /**
     * Check if a composite branch context is orphaned.
     * A composite is orphaned if ANY of its constituent repos is
     * no longer tracked (i.e. the workspace folder was removed).
     */
    private isBranchOrphaned(ctx: BranchContext): boolean {
        const trackedRepos = this._gitCoordinator.getTrackedRepos();

        let entries;
        try {
            entries = parseCompositeKey(ctx.compositeKey);
        } catch {
            return true; // Malformed composite key
        }

        for (const entry of entries) {
            const matchingRepo = trackedRepos.find(
                (uri) => uri.toString() === entry.repoKey
            );

            if (!matchingRepo) {
                // At least one repo is no longer tracked
                return true;
            }
        }

        // For non-current branches we can't definitively know if
        // the git branch exists without the full git API. We consider
        // them "available" (not orphaned) by default — users can
        // still browse, copy, move, or delete them.
        return false;
    }

    // ── Operations ─────────────────────────────────────────────────

    /**
     * Move workspaces from a source branch to the current branch.
     */
    async moveToCurrentBranch(
        from: BranchContext,
        names?: string[]
    ): Promise<boolean> {
        const current = this._stateManager.getBranchContext();
        if (!current) {
            vscode.window.showWarningMessage(
                'Cannot move workspaces: no branch context is active. ' +
                    'Enable branch-specific mode first.'
            );
            return false;
        }

        await this._stateManager.moveWorkspacesToBranch(from, current, names);
        return true;
    }

    /**
     * Copy workspaces from a source branch to the current branch.
     */
    async copyToCurrentBranch(
        from: BranchContext,
        names?: string[]
    ): Promise<boolean> {
        const current = this._stateManager.getBranchContext();
        if (!current) {
            vscode.window.showWarningMessage(
                'Cannot copy workspaces: no branch context is active. ' +
                    'Enable branch-specific mode first.'
            );
            return false;
        }

        await this._stateManager.copyWorkspacesToBranch(from, current, names);
        return true;
    }

    /**
     * Delete specific workspaces from a branch (with confirmation).
     */
    async deleteWorkspace(
        ctx: BranchContext,
        workspaceName: string
    ): Promise<boolean> {
        const confirm = await vscode.window.showWarningMessage(
            `Delete workspace "${plainText(workspaceName)}" from "${plainText(ctx.label)}"?`,
            { modal: true, detail: 'This action cannot be undone.' },
            'Delete',
            'Cancel'
        );

        if (confirm !== 'Delete') {
            return false;
        }

        await this._stateManager.deleteWorkspacesFromBranch(ctx, [
            workspaceName,
        ]);
        return true;
    }

    /**
     * Delete all workspaces for a branch (with confirmation).
     */
    async deleteAllFromBranch(ctx: BranchContext): Promise<boolean> {
        const workspaces = this._stateManager.getWorkspacesForBranch(ctx);

        const confirm = await vscode.window.showWarningMessage(
            `Delete all ${workspaces.length} workspace${workspaces.length === 1 ? '' : 's'} from "${plainText(ctx.label)}"?`,
            {
                modal: true,
                detail: 'This will permanently remove all stored tab workspaces for this branch. This action cannot be undone.',
            },
            'Delete All',
            'Cancel'
        );

        if (confirm !== 'Delete All') {
            return false;
        }

        await this._stateManager.deleteBranchState(ctx);
        return true;
    }

    // ── Prompts ────────────────────────────────────────────────────

    /**
     * Show a quick pick with all workspaces from all branches,
     * grouped by branch name.  Returns nothing — actions are taken
     * from within the picker.
     */
    async browseAllWorkspaces(onRefresh: () => void): Promise<void> {
        const entries = this.getOtherBranches();

        if (entries.length === 0) {
            vscode.window.showInformationMessage(
                'No workspaces found on other branches.'
            );
            return;
        }

        // Build quick pick items grouped by branch. Each item carries its branch combination, as
        // two combinations can share a label.
        const items: (vscode.QuickPickItem & { context?: BranchContext })[] =
            [];
        for (const entry of entries) {
            const suffix = entry.isOrphaned ? ' (deleted branch)' : '';
            items.push({
                label: `$(git-branch) ${entry.context.label}${suffix}`,
                kind: vscode.QuickPickItemKind.Separator,
            });

            const workspaces = this._stateManager.getWorkspacesForBranch(
                entry.context
            );
            for (const ws of workspaces) {
                items.push({
                    label: ws.name,
                    description: `${ws.groups.length} group${ws.groups.length === 1 ? '' : 's'}`,
                    detail: entry.context.label,
                    context: entry.context,
                });
            }
        }

        const selected = await vscode.window.showQuickPick(items, {
            title: 'Browse All Workspaces',
            placeHolder: 'Select a workspace to see options',
        });

        const branchCtx = selected?.context;

        if (!selected || !branchCtx) {
            return;
        }

        // Show action picker
        const action = await vscode.window.showQuickPick(
            [
                {
                    label: '$(arrow-right) Move to Current Branch',
                    value: 'move',
                },
                {
                    label: '$(copy) Copy to Current Branch',
                    value: 'copy',
                },
                {
                    label: '$(trash) Delete',
                    value: 'delete',
                },
            ],
            {
                title: `"${selected.label}" from "${branchCtx.label}"`,
                placeHolder: 'What would you like to do?',
            }
        );

        if (!action) {
            return;
        }

        let changed = false;
        switch ((action as { value: string }).value) {
            case 'move':
                changed = await this.moveToCurrentBranch(branchCtx, [
                    selected.label,
                ]);
                break;
            case 'copy':
                changed = await this.copyToCurrentBranch(branchCtx, [
                    selected.label,
                ]);
                break;
            case 'delete':
                changed = await this.deleteWorkspace(branchCtx, selected.label);
                break;
        }

        if (changed) {
            onRefresh();
        }
    }

    /**
     * Prompt the user about orphaned branches detected after a branch
     * change.  Only runs once per orphaned branch per session.
     */
    async promptOrphanedBranches(onRefresh: () => void): Promise<void> {
        const orphans = this.getOrphanedBranches().filter(
            (o) => !this._dismissedOrphans.has(this.entryKey(o.context))
        );

        if (orphans.length === 0) {
            return;
        }

        const branchNames = orphans
            .map((o) => plainText(o.context.label))
            .join(', ');
        const totalWs = orphans.reduce((sum, o) => sum + o.workspaceCount, 0);

        const answer = await vscode.window.showInformationMessage(
            `Found ${totalWs} workspace${totalWs === 1 ? '' : 's'} from deleted branch${orphans.length === 1 ? '' : 'es'} (${branchNames}). Would you like to recover them?`,
            'Browse & Recover',
            'Dismiss'
        );

        // Mark all as dismissed regardless of choice
        for (const o of orphans) {
            this._dismissedOrphans.add(this.entryKey(o.context));
        }

        if (answer === 'Browse & Recover') {
            await this.browseAllWorkspaces(onRefresh);
        }
    }

    private entryKey(ctx: BranchContext): string {
        return ctx.compositeKey;
    }
}
