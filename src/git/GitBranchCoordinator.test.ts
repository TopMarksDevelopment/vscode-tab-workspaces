import * as assert from 'assert';
import * as vscode from 'vscode';
import {
    GitBranchCoordinator,
    getBranchSwitchPolicy,
    getGitBranchMode,
    getNewBranchBootstrap,
    getShowBranchInTreeTitle,
} from './GitBranchCoordinator';

suite('GitBranchCoordinator', () => {
    test('dispose is safe even without activation', () => {
        const coordinator = new GitBranchCoordinator();
        // Should not throw
        coordinator.dispose();
    });

    test('getTrackedRepos returns empty when not activated', () => {
        const coordinator = new GitBranchCoordinator();
        assert.deepStrictEqual(coordinator.getTrackedRepos(), []);
        coordinator.dispose();
    });

    test('getCurrentBranch returns undefined for unknown repo', () => {
        const coordinator = new GitBranchCoordinator();
        const uri = vscode.Uri.parse('file:///unknown/repo');
        assert.strictEqual(coordinator.getCurrentBranch(uri), undefined);
        coordinator.dispose();
    });

    test('getCompositeContext returns undefined when not activated', () => {
        const coordinator = new GitBranchCoordinator();
        assert.strictEqual(coordinator.getCompositeContext(), undefined);
        coordinator.dispose();
    });

    test('getCompositeLabel returns undefined when not activated', () => {
        const coordinator = new GitBranchCoordinator();
        assert.strictEqual(coordinator.getCompositeLabel(), undefined);
        coordinator.dispose();
    });

    test('onDidChangeBranch event is available', () => {
        const coordinator = new GitBranchCoordinator();
        assert.ok(typeof coordinator.onDidChangeBranch === 'function');
        coordinator.dispose();
    });

    test('dispose is idempotent', () => {
        const coordinator = new GitBranchCoordinator();
        coordinator.dispose();
        // Second dispose should not throw
        coordinator.dispose();
    });
});

suite('Branch settings', () => {
    const config = () => vscode.workspace.getConfiguration('tabWorkspaces');
    const keys = [
        'gitBranchMode',
        'branchSwitchPolicy',
        'newBranchBootstrap',
        'showBranchInTreeTitle',
    ];

    teardown(async () => {
        for (const key of keys) {
            await config().update(
                key,
                undefined,
                vscode.ConfigurationTarget.Global
            );
        }
    });

    async function set(key: string, value: unknown) {
        await config().update(key, value, vscode.ConfigurationTarget.Global);
    }

    test('A documented value is used', async () => {
        await set('gitBranchMode', 'branchSpecific');
        await set('branchSwitchPolicy', 'ask');
        await set('newBranchBootstrap', 'cloneCurrent');
        await set('showBranchInTreeTitle', true);

        assert.strictEqual(getGitBranchMode(), 'branchSpecific');
        assert.strictEqual(getBranchSwitchPolicy(), 'ask');
        assert.strictEqual(getNewBranchBootstrap(), 'cloneCurrent');
        assert.strictEqual(getShowBranchInTreeTitle(), true);
    });

    test('A value that is not documented counts as the default', async () => {
        await set('gitBranchMode', 'everything');
        await set('branchSwitchPolicy', 42);
        await set('newBranchBootstrap', ['fresh']);
        await set('showBranchInTreeTitle', 'yes');

        assert.strictEqual(getGitBranchMode(), 'prompt');
        assert.strictEqual(getBranchSwitchPolicy(), 'always');
        assert.strictEqual(getNewBranchBootstrap(), 'ask');
        assert.strictEqual(getShowBranchInTreeTitle(), false);
    });
});
