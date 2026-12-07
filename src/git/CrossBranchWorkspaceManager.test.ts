/* eslint-disable @typescript-eslint/no-unsafe-function-type */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { CrossBranchWorkspaceManager } from './CrossBranchWorkspaceManager';
import { GitBranchCoordinator } from './GitBranchCoordinator';
import { VsCodeStateManager } from '../state/VsCodeStateManager';
import { Workspace } from '../types/Workspace';
import { Orientation } from '../types/Orientation';
import { createBranchContext, BranchContext } from '../types/BranchContext';

// ── Helpers ────────────────────────────────────────────────────────

class MockMemento implements vscode.Memento {
    private store = new Map<string, unknown>();

    keys(): readonly string[] {
        return Array.from(this.store.keys());
    }

    get<T>(key: string): T | undefined;
    get<T>(key: string, defaultValue: T): T;
    get<T>(key: string, defaultValue?: T): T | undefined {
        if (this.store.has(key)) {
            return this.store.get(key) as T;
        }
        return defaultValue;
    }

    async update(key: string, value: unknown): Promise<void> {
        if (value === undefined) {
            this.store.delete(key);
            return;
        }
        this.store.set(key, value);
    }
}

function makeWorkspace(id: number, name: string): Workspace {
    return {
        id,
        name,
        groups: [],
        layout: { groups: [], orientation: Orientation.HORIZONTAL },
    };
}

function ctx(repoKey: string, branch: string): BranchContext {
    return createBranchContext([{ repoKey, branch }])!;
}

function makeSut(trackedRepos: vscode.Uri[] = []) {
    const memento = new MockMemento();
    const stateManager = new VsCodeStateManager(memento);
    const gitCoordinator = new GitBranchCoordinator();

    // Stub getTrackedRepos so we don't need a real Git extension
    (
        gitCoordinator as unknown as { getTrackedRepos: () => vscode.Uri[] }
    ).getTrackedRepos = () => trackedRepos;

    const manager = new CrossBranchWorkspaceManager(
        stateManager,
        gitCoordinator
    );
    return { manager, stateManager, gitCoordinator };
}

// ── Tests ──────────────────────────────────────────────────────────

suite('CrossBranchWorkspaceManager', () => {
    test('getOtherBranches excludes the current branch', async () => {
        const { manager, stateManager } = makeSut();
        const current = ctx('r', 'main');
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(current);
        await stateManager.updateTabWorkspaces([
            makeWorkspace(1, 'Current WS'),
        ]);
        await stateManager.addToBranchIndex(current.compositeKey);

        stateManager.setBranchContext(other);
        await stateManager.updateTabWorkspaces([makeWorkspace(2, 'Other WS')]);
        await stateManager.addToBranchIndex(other.compositeKey);

        stateManager.setBranchContext(current);
        const branches = manager.getOtherBranches();

        assert.strictEqual(branches.length, 1);
        assert.strictEqual(
            branches[0].context.compositeKey,
            other.compositeKey
        );
    });

    test('getOtherBranches excludes empty branches', async () => {
        const { manager, stateManager } = makeSut();
        const current = ctx('r', 'main');
        const empty = ctx('r', 'empty');

        stateManager.setBranchContext(current);
        await stateManager.updateTabWorkspaces([makeWorkspace(1, 'WS')]);
        await stateManager.addToBranchIndex(current.compositeKey);
        await stateManager.addToBranchIndex(empty.compositeKey);

        // empty branch has no workspaces

        stateManager.setBranchContext(current);
        const branches = manager.getOtherBranches();

        assert.strictEqual(branches.length, 0);
    });

    test('getAllCrossBranchWorkspaces returns all non-current workspaces', async () => {
        const { manager, stateManager } = makeSut();
        const current = ctx('r', 'main');
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(other);
        await stateManager.updateTabWorkspaces([
            makeWorkspace(1, 'Feat WS 1'),
            makeWorkspace(2, 'Feat WS 2'),
        ]);
        await stateManager.addToBranchIndex(other.compositeKey);

        stateManager.setBranchContext(current);
        await stateManager.addToBranchIndex(current.compositeKey);

        const all = manager.getAllCrossBranchWorkspaces();
        assert.strictEqual(all.length, 2);
        assert.ok(
            all.every(
                (x) => x.branchContext.compositeKey === other.compositeKey
            )
        );
    });

    test('moveToCurrentBranch returns false when no current context', async () => {
        const { manager, stateManager } = makeSut();
        const other = ctx('r', 'feat');

        // No current branch context
        stateManager.setBranchContext(undefined);

        let warningShown = false;
        const origWarn = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () => {
            warningShown = true;
            return Promise.resolve(undefined);
        };

        try {
            const result = await manager.moveToCurrentBranch(other);
            assert.strictEqual(result, false);
            assert.strictEqual(warningShown, true);
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                origWarn;
        }
    });

    test('moveToCurrentBranch moves workspaces to current branch', async () => {
        const { manager, stateManager } = makeSut();
        const current = ctx('r', 'main');
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(other);
        await stateManager.updateTabWorkspaces([makeWorkspace(1, 'FeatWS')]);
        await stateManager.addToBranchIndex(other.compositeKey);

        stateManager.setBranchContext(current);
        await stateManager.addToBranchIndex(current.compositeKey);

        const result = await manager.moveToCurrentBranch(other);

        assert.strictEqual(result, true);

        stateManager.setBranchContext(current);
        assert.ok(
            stateManager
                .getTabWorkspaceItems()
                ?.some((ws) => ws.name === 'FeatWS')
        );
    });

    test('copyToCurrentBranch returns false when no current context', async () => {
        const { manager, stateManager } = makeSut();
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(undefined);

        let warningShown = false;
        const origWarn = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () => {
            warningShown = true;
            return Promise.resolve(undefined);
        };

        try {
            const result = await manager.copyToCurrentBranch(other);
            assert.strictEqual(result, false);
            assert.strictEqual(warningShown, true);
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                origWarn;
        }
    });

    test('copyToCurrentBranch preserves source after copy', async () => {
        const { manager, stateManager } = makeSut();
        const current = ctx('r', 'main');
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(other);
        await stateManager.updateTabWorkspaces([makeWorkspace(1, 'FeatWS')]);
        await stateManager.addToBranchIndex(other.compositeKey);

        stateManager.setBranchContext(current);
        await stateManager.addToBranchIndex(current.compositeKey);

        await manager.copyToCurrentBranch(other);

        // Source still has its workspace
        const sourceItems = stateManager.getWorkspacesForBranch(other);
        assert.ok(sourceItems.some((ws) => ws.name === 'FeatWS'));

        // Target also has a copy
        stateManager.setBranchContext(current);
        assert.ok(
            stateManager
                .getTabWorkspaceItems()
                ?.some((ws) => ws.name === 'FeatWS')
        );
    });

    test('deleteWorkspace returns false when user cancels', async () => {
        const { manager } = makeSut();
        const other = ctx('r', 'feat');

        const origWarn = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () =>
            Promise.resolve('Cancel');

        try {
            const result = await manager.deleteWorkspace(other, 'Some WS');
            assert.strictEqual(result, false);
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                origWarn;
        }
    });

    test('deleteWorkspace deletes on confirmation', async () => {
        const { manager, stateManager } = makeSut();
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(other);
        await stateManager.updateTabWorkspaces([
            makeWorkspace(1, 'KeepWS'),
            makeWorkspace(2, 'DeleteWS'),
        ]);
        await stateManager.addToBranchIndex(other.compositeKey);

        const origWarn = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () =>
            Promise.resolve('Delete');

        try {
            const result = await manager.deleteWorkspace(other, 'DeleteWS');
            assert.strictEqual(result, true);

            stateManager.setBranchContext(other);
            const remaining = stateManager.getTabWorkspaceItems();
            assert.strictEqual(remaining?.length, 1);
            assert.strictEqual(remaining?.[0].name, 'KeepWS');
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                origWarn;
        }
    });

    test('deleteAllFromBranch returns false when user cancels', async () => {
        const { manager } = makeSut();
        const other = ctx('r', 'feat');

        const origWarn = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () =>
            Promise.resolve('Cancel');

        try {
            const result = await manager.deleteAllFromBranch(other);
            assert.strictEqual(result, false);
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                origWarn;
        }
    });

    test('deleteAllFromBranch deletes all on confirmation', async () => {
        const { manager, stateManager } = makeSut();
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(other);
        await stateManager.updateTabWorkspaces([
            makeWorkspace(1, 'WS1'),
            makeWorkspace(2, 'WS2'),
        ]);
        await stateManager.addToBranchIndex(other.compositeKey);

        const origWarn = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () =>
            Promise.resolve('Delete All');

        try {
            const result = await manager.deleteAllFromBranch(other);
            assert.strictEqual(result, true);
            assert.strictEqual(
                stateManager.hasBranchState(other.compositeKey),
                false
            );
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                origWarn;
        }
    });

    test('getOrphanedBranches treats untracked repos as orphaned', async () => {
        // No tracked repos → all branch contexts with repos shall be "orphaned"
        const { manager, stateManager } = makeSut([]);
        const current = ctx('r', 'main');
        const other = ctx('r', 'feat');

        stateManager.setBranchContext(other);
        await stateManager.updateTabWorkspaces([makeWorkspace(1, 'FeatWS')]);
        await stateManager.addToBranchIndex(other.compositeKey);

        stateManager.setBranchContext(current);
        await stateManager.addToBranchIndex(current.compositeKey);

        const orphans = manager.getOrphanedBranches();
        assert.ok(orphans.length >= 1);
    });
});
