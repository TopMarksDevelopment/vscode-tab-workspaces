/* eslint-disable @typescript-eslint/no-unsafe-function-type */
import * as assert from 'assert';
import * as vscode from 'vscode';
import { TabWorkspace } from './TabWorkspace';
import { BranchChangeEvent } from '../git/GitBranchCoordinator';
import { createBranchContext } from '../types/BranchContext';
import { Workspace } from '../types/Workspace';

class MemoryMemento implements vscode.Memento {
    private store = new Map<string, unknown>();

    keys(): readonly string[] {
        return [...this.store.keys()];
    }

    get<T>(key: string): T | undefined {
        return this.store.get(key) as T | undefined;
    }

    async update(key: string, value: unknown): Promise<void> {
        if (value === undefined) {
            this.store.delete(key);
        } else {
            this.store.set(key, value);
        }
    }
}

const REPO = vscode.Uri.parse('file:///repo');

function branch(name: string) {
    return createBranchContext([{ repoKey: REPO.toString(), branch: name }])!;
}

function change(from: string, to: string): BranchChangeEvent {
    const previous = branch(from);
    const current = branch(to);

    return {
        repoUri: REPO,
        previousCompositeKey: previous.compositeKey,
        previousLabel: previous.label,
        currentCompositeKey: current.compositeKey,
        currentLabel: current.label,
    };
}

function workspace(id: number, name: string): Workspace {
    return { id, name, groups: [] };
}

suite('Switching branches', () => {
    const config = () => vscode.workspace.getConfiguration('tabWorkspaces');
    const settings = [
        'gitBranchMode',
        'branchSwitchPolicy',
        'newBranchBootstrap',
    ];
    let tw: TabWorkspace;
    let originalQuickPick: typeof vscode.window.showQuickPick;
    let originalInformation: typeof vscode.window.showInformationMessage;

    async function set(key: string, value: unknown) {
        await config().update(key, value, vscode.ConfigurationTarget.Global);
    }

    setup(async () => {
        originalQuickPick = vscode.window.showQuickPick;
        originalInformation = vscode.window.showInformationMessage;
        await set('gitBranchMode', 'branchSpecific');
        await set('branchSwitchPolicy', 'always');

        tw = new TabWorkspace(new MemoryMemento());
        await tw.initializeBranchContext(branch('main'), REPO);
        await tw.tryAddItem(workspace(1, 'On main'), false);
    });

    teardown(async () => {
        tw.dispose();
        (vscode.window.showQuickPick as unknown as Function) =
            originalQuickPick;
        (vscode.window.showInformationMessage as unknown as Function) =
            originalInformation;

        for (const key of settings) {
            await config().update(
                key,
                undefined,
                vscode.ConfigurationTarget.Global
            );
        }
    });

    test('A new branch can start empty, and the old one keeps its tab workspaces', async () => {
        await set('newBranchBootstrap', 'fresh');

        await tw.handleBranchChange(change('main', 'feature'));
        assert.strictEqual(tw.getTabWorkspaceStats().count, 0);

        await tw.handleBranchChange(change('feature', 'main'));
        assert.ok(tw.getWorkspaceGroups('On main'));
        assert.strictEqual(tw.getTabWorkspaceStats().count, 1);
    });

    test('A new branch can start with a copy of the current tab workspaces', async () => {
        await set('newBranchBootstrap', 'cloneCurrent');

        await tw.handleBranchChange(change('main', 'feature'));
        assert.ok(tw.getWorkspaceGroups('On main'));
    });

    test('A change waits for the one before it, even while it asks a question', async () => {
        await set('newBranchBootstrap', 'ask');

        let answer: (value: unknown) => void = () => {};
        let asked = 0;
        (vscode.window.showQuickPick as unknown as Function) = (
            items: { value: string }[]
        ) => {
            asked++;
            return new Promise((resolve) => {
                answer = () =>
                    resolve(items.find((item) => item.value === 'fresh'));
            });
        };

        // main -> feature (new: asks), then straight back to main before it is answered
        const first = tw.handleBranchChange(change('main', 'feature'));
        const second = tw.handleBranchChange(change('feature', 'main'));

        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.strictEqual(asked, 1);

        answer(undefined);
        await Promise.all([first, second]);

        // The last change was to main, so main's tab workspaces are the ones shown
        assert.ok(tw.getWorkspaceGroups('On main'));
        assert.strictEqual(tw.getTabWorkspaceStats().count, 1);
    });

    test('Asks before switching with the branch name shown as plain text', async () => {
        await set('branchSwitchPolicy', 'ask');

        let shown = '';
        (vscode.window.showInformationMessage as unknown as Function) = (
            message: string
        ) => {
            shown = message;
            return Promise.resolve('No');
        };

        await tw.handleBranchChange(
            change('main', 'x[Run](command:workbench.action.terminal.new)')
        );

        assert.doesNotMatch(shown, /\]\(command:/);
        assert.ok(tw.getWorkspaceGroups('On main'));
    });
});
