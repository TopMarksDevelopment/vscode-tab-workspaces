import * as assert from 'assert';
import { VsCodeStateManager } from './VsCodeStateManager';
import { Workspace } from '../types/Workspace';
import { Orientation } from '../types/Orientation';
import * as vscode from 'vscode';
import {
    BranchContext,
    buildCompositeKey,
    createBranchContext,
} from '../types/BranchContext';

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

function createWorkspace(id: number, name: string): Workspace {
    return {
        id,
        name,
        groups: [],
        layout: { groups: [], orientation: Orientation.HORIZONTAL },
    };
}

/** Build a BranchContext for a single repo. */
function ctx(repoKey: string, branch: string): BranchContext {
    return createBranchContext([{ repoKey, branch }])!;
}

/** Build a composite BranchContext for two repos. */
function ctx2(r1: string, b1: string, r2: string, b2: string): BranchContext {
    return createBranchContext([
        { repoKey: r1, branch: b1 },
        { repoKey: r2, branch: b2 },
    ])!;
}

// ── Basic storage ──────────────────────────────────────────────────

suite('VsCodeStateManager', () => {
    test('stores and clears workspace items', async () => {
        const memento = new MockMemento();
        const state = new VsCodeStateManager(memento);

        const items: Workspace[] = [createWorkspace(1, 'Workspace 1')];

        await state.updateTabWorkspaces(items);
        assert.strictEqual(state.getTabWorkspaceItems()?.length, 1);

        await state.updateTabWorkspaces([]);
        assert.strictEqual(state.getTabWorkspaceItems(), undefined);
    });

    test('stores and clears active workspace name', async () => {
        const memento = new MockMemento();
        const state = new VsCodeStateManager(memento);

        await state.updateActiveTabWorkspaceName('Workspace 1');
        assert.strictEqual(state.getActiveTabWorkspaceName(), 'Workspace 1');

        await state.updateActiveTabWorkspaceName(undefined);
        assert.strictEqual(state.getActiveTabWorkspaceName(), undefined);
    });

    test('stores and clears original workspace items', async () => {
        const memento = new MockMemento();
        const state = new VsCodeStateManager(memento);

        const original = {
            groups: [{ isActive: true, viewColumn: 1, files: [] }],
        };

        await state.updateTabWorkspaceOriginal(original);
        assert.ok(state.getTabWorkspaceOriginalItems());

        await state.updateTabWorkspaceOriginal(undefined);
        assert.strictEqual(state.getTabWorkspaceOriginalItems(), undefined);
    });

    test('updateTabWorkspaceOriginal ignores empty groups', async () => {
        const memento = new MockMemento();
        const state = new VsCodeStateManager(memento);

        await state.updateTabWorkspaceOriginal({ groups: [] });
        assert.strictEqual(state.getTabWorkspaceOriginalItems(), undefined);
    });

    test('getBranchContext starts as undefined', () => {
        const state = new VsCodeStateManager(new MockMemento());
        assert.strictEqual(state.getBranchContext(), undefined);
    });

    test('setBranchContext and getBranchContext round-trip', () => {
        const state = new VsCodeStateManager(new MockMemento());
        const context = ctx('repo1', 'main');
        state.setBranchContext(context);
        assert.strictEqual(
            state.getBranchContext()?.compositeKey,
            context.compositeKey
        );
        state.setBranchContext(undefined);
        assert.strictEqual(state.getBranchContext(), undefined);
    });

    test('deleteWorkspacesFromBranch removes named items', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);
        const c = ctx('r', 'main');

        sm.setBranchContext(c);
        await sm.updateTabWorkspaces([
            createWorkspace(1, 'Keep'),
            createWorkspace(2, 'Remove'),
        ]);
        await sm.addToBranchIndex(c.compositeKey);

        await sm.deleteWorkspacesFromBranch(c, ['Remove']);

        assert.strictEqual(sm.getTabWorkspaceItems()?.length, 1);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'Keep');
    });

    test('deleteWorkspacesFromBranch removes branch from index when empty', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);
        const c = ctx('r', 'main');

        sm.setBranchContext(c);
        await sm.updateTabWorkspaces([createWorkspace(1, 'Solo')]);
        await sm.addToBranchIndex(c.compositeKey);

        await sm.deleteWorkspacesFromBranch(c, ['Solo']);

        assert.strictEqual(sm.hasBranchState(c.compositeKey), false);
    });

    test('copyWorkspacesToBranch avoids name collisions', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);
        const from = ctx('r', 'feat');
        const to = ctx('r', 'main');

        sm.setBranchContext(from);
        await sm.updateTabWorkspaces([createWorkspace(1, 'WS')]);

        sm.setBranchContext(to);
        await sm.updateTabWorkspaces([createWorkspace(2, 'WS')]);

        await sm.copyWorkspacesToBranch(from, to);

        sm.setBranchContext(to);
        const items = sm.getTabWorkspaceItems()!;
        assert.strictEqual(items.length, 2);
        assert.ok(items.some((ws) => ws.name === 'WS'));
        assert.ok(items.some((ws) => ws.name === 'WS (2)'));
    });

    test('moveWorkspacesToBranch removes from source after copy', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);
        const from = ctx('r', 'feat');
        const to = ctx('r', 'main');

        sm.setBranchContext(from);
        await sm.updateTabWorkspaces([createWorkspace(1, 'Mover')]);
        await sm.addToBranchIndex(from.compositeKey);

        sm.setBranchContext(to);
        await sm.addToBranchIndex(to.compositeKey);

        await sm.moveWorkspacesToBranch(from, to);

        sm.setBranchContext(from);
        assert.strictEqual(sm.hasBranchState(from.compositeKey), false);

        sm.setBranchContext(to);
        assert.ok(sm.getTabWorkspaceItems()?.some((ws) => ws.name === 'Mover'));
    });

    test('getAllBranchContexts parses the branch index', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);
        const c1 = ctx('r', 'main');
        const c2 = ctx('r', 'feat');

        await sm.addToBranchIndex(c1.compositeKey);
        await sm.addToBranchIndex(c2.compositeKey);

        const contexts = sm.getAllBranchContexts();
        assert.strictEqual(contexts.length, 2);
        assert.ok(contexts.some((c) => c.compositeKey === c1.compositeKey));
        assert.ok(contexts.some((c) => c.compositeKey === c2.compositeKey));
    });

    test('getWorkspacesForBranch does not change current context', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);
        const c = ctx('r', 'feat');

        sm.setBranchContext(c);
        await sm.updateTabWorkspaces([createWorkspace(1, 'BranchWS')]);

        sm.setBranchContext(undefined);
        const items = sm.getWorkspacesForBranch(c);
        assert.strictEqual(items.length, 1);
        assert.strictEqual(sm.getBranchContext(), undefined); // unchanged
    });

    test('deleteBranchState removes all keys and index entry', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);
        const c = ctx('r', 'feat');

        sm.setBranchContext(c);
        await sm.updateTabWorkspaces([createWorkspace(1, 'X')]);
        await sm.updateActiveTabWorkspaceName('X');
        await sm.addToBranchIndex(c.compositeKey);

        await sm.deleteBranchState(c);

        assert.strictEqual(sm.hasBranchState(c.compositeKey), false);
        const items = sm.getWorkspacesForBranch(c);
        assert.strictEqual(items.length, 0);
    });
});

// ── Branch-scoped storage ──────────────────────────────────────────

suite('VsCodeStateManager — branch context', () => {
    test('global and branch-scoped keys are independent', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);

        const globalItems: Workspace[] = [createWorkspace(1, 'Global')];
        await sm.updateTabWorkspaces(globalItems);

        // Switch to branch context
        sm.setBranchContext(ctx('repo1', 'feat/a'));

        assert.strictEqual(
            sm.getTabWorkspaceItems(),
            undefined,
            'Branch namespace should start empty'
        );

        const branchItems: Workspace[] = [createWorkspace(2, 'Branch')];
        await sm.updateTabWorkspaces(branchItems);

        assert.strictEqual(sm.getTabWorkspaceItems()?.length, 1);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'Branch');

        // Switch back to global
        sm.setBranchContext(undefined);
        assert.strictEqual(sm.getTabWorkspaceItems()?.length, 1);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'Global');
    });

    test('branch index tracking', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);

        assert.deepStrictEqual(sm.getBranchIndex(), []);

        const mainKey = buildCompositeKey([
            { repoKey: 'repo1', branch: 'main' },
        ]);
        await sm.addToBranchIndex(mainKey);
        assert.strictEqual(sm.hasBranchState(mainKey), true);

        const devKey = buildCompositeKey([
            { repoKey: 'repo1', branch: 'develop' },
        ]);
        assert.strictEqual(sm.hasBranchState(devKey), false);

        // Adding the same entry is idempotent
        await sm.addToBranchIndex(mainKey);
        assert.strictEqual(sm.getBranchIndex().length, 1);

        await sm.addToBranchIndex(devKey);
        assert.strictEqual(sm.getBranchIndex().length, 2);
    });

    test('migrateGlobalToBranch copies data', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);

        // Populate global state
        const items: Workspace[] = [createWorkspace(1, 'Main')];
        await sm.updateTabWorkspaces(items);
        await sm.updateActiveTabWorkspaceName('Main');

        // Migrate
        const target = ctx('repo1', 'main');
        await sm.migrateGlobalToBranch(target);

        // Branch namespace should have the data
        sm.setBranchContext(target);
        assert.strictEqual(sm.getTabWorkspaceItems()?.length, 1);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'Main');
        assert.strictEqual(sm.getActiveTabWorkspaceName(), 'Main');

        // Global namespace should still have the data (not removed)
        sm.setBranchContext(undefined);
        assert.strictEqual(sm.getTabWorkspaceItems()?.length, 1);
    });

    test('migrateGlobalToBranch restores caller context', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);

        // Populate global state
        await sm.updateTabWorkspaces([createWorkspace(1, 'X')]);

        // Set a pre-existing branch context
        const featCtx = ctx('repo1', 'feat/a');
        sm.setBranchContext(featCtx);

        // Migrate global → main
        const mainCtx = ctx('repo1', 'main');
        await sm.migrateGlobalToBranch(mainCtx);

        // Caller's context should be restored, not left on 'main'
        const restored = sm.getBranchContext();
        assert.strictEqual(restored?.compositeKey, featCtx.compositeKey);
    });

    test('switching branch context preserves all three keys independently', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);

        const ctxA = ctx('r', 'a');
        const ctxB = ctx('r', 'b');

        // Set up branch A
        sm.setBranchContext(ctxA);
        await sm.updateTabWorkspaces([createWorkspace(1, 'WA')]);
        await sm.updateActiveTabWorkspaceName('WA');
        await sm.updateTabWorkspaceOriginal({
            groups: [{ isActive: true, viewColumn: 1, files: [] }],
        });
        await sm.addToBranchIndex(ctxA.compositeKey);

        // Set up branch B
        sm.setBranchContext(ctxB);
        await sm.updateTabWorkspaces([createWorkspace(2, 'WB')]);
        await sm.updateActiveTabWorkspaceName('WB');
        await sm.addToBranchIndex(ctxB.compositeKey);

        // Verify A is intact
        sm.setBranchContext(ctxA);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'WA');
        assert.strictEqual(sm.getActiveTabWorkspaceName(), 'WA');
        assert.ok(sm.getTabWorkspaceOriginalItems());

        // Verify B is intact
        sm.setBranchContext(ctxB);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'WB');
        assert.strictEqual(sm.getActiveTabWorkspaceName(), 'WB');
        // B never had original items
        assert.strictEqual(sm.getTabWorkspaceOriginalItems(), undefined);
    });

    test('active workspace name is branch-scoped', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);

        await sm.updateActiveTabWorkspaceName('GlobalActive');

        sm.setBranchContext(ctx('repo1', 'main'));
        assert.strictEqual(
            sm.getActiveTabWorkspaceName(),
            undefined,
            'Branch should have no active name initially'
        );

        await sm.updateActiveTabWorkspaceName('BranchActive');
        assert.strictEqual(sm.getActiveTabWorkspaceName(), 'BranchActive');

        sm.setBranchContext(undefined);
        assert.strictEqual(sm.getActiveTabWorkspaceName(), 'GlobalActive');
    });

    test('multi-repo composite keys are independent in storage', async () => {
        const memento = new MockMemento();
        const sm = new VsCodeStateManager(memento);

        // Composite 1: A=main, B=develop
        const c1 = ctx2('repoA', 'main', 'repoB', 'develop');
        sm.setBranchContext(c1);
        await sm.updateTabWorkspaces([createWorkspace(1, 'WS1')]);
        await sm.addToBranchIndex(c1.compositeKey);

        // Composite 2: A=main, B=feature (same repoA branch)
        const c2 = ctx2('repoA', 'main', 'repoB', 'feature');
        sm.setBranchContext(c2);
        await sm.updateTabWorkspaces([createWorkspace(2, 'WS2')]);
        await sm.addToBranchIndex(c2.compositeKey);

        // Verify they're independent
        sm.setBranchContext(c1);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'WS1');

        sm.setBranchContext(c2);
        assert.strictEqual(sm.getTabWorkspaceItems()?.[0].name, 'WS2');

        // Branch index has both
        assert.strictEqual(sm.getBranchIndex().length, 2);
    });
});
