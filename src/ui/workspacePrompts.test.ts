/* eslint-disable @typescript-eslint/no-unsafe-function-type */

import * as assert from 'assert';
import * as vscode from 'vscode';
import {
    promptForWorkspaceName,
    promptForWorkspaceTarget,
    promptOpenNow,
    promptForWorkspaceGroup,
} from './workspacePrompts';
import { WorkspaceStats } from '../types/WorkspaceStats';

// Minimal mock for the TabWorkspace methods used by workspacePrompts
class MockTabWorkspace {
    public validNames: Set<string> = new Set(['Duplicate']);
    public stats: WorkspaceStats = { count: 0, hasActiveWorkspace: false };
    public showQuickPickResult: string | undefined;

    nameIsValid(name: string): boolean {
        return !this.validNames.has(name);
    }

    getTabWorkspaceStats(): WorkspaceStats {
        return this.stats;
    }

    async showQuickPick(
        _matchesActiveStateOf: boolean | null,
        _showCreateNew?: boolean
    ): Promise<string | undefined> {
        return this.showQuickPickResult;
    }
}

suite('workspacePrompts', () => {
    let mock: MockTabWorkspace;
    let originalShowInputBox: typeof vscode.window.showInputBox;
    let originalShowQuickPick: typeof vscode.window.showQuickPick;

    setup(() => {
        mock = new MockTabWorkspace();
        originalShowInputBox = vscode.window.showInputBox;
        originalShowQuickPick = vscode.window.showQuickPick;
    });

    teardown(() => {
        (vscode.window.showInputBox as unknown as Function) =
            originalShowInputBox;
        (vscode.window.showQuickPick as unknown as Function) =
            originalShowQuickPick;
    });

    // ── promptForWorkspaceName ────────────────────────────────────

    suite('promptForWorkspaceName', () => {
        test('returns the name entered by the user', async () => {
            (vscode.window.showInputBox as unknown as Function) = () =>
                Promise.resolve('My Workspace');

            const result = await promptForWorkspaceName(
                mock as unknown as Parameters<typeof promptForWorkspaceName>[0]
            );

            assert.strictEqual(result, 'My Workspace');
        });

        test('returns undefined when user cancels input', async () => {
            (vscode.window.showInputBox as unknown as Function) = () =>
                Promise.resolve(undefined);

            const result = await promptForWorkspaceName(
                mock as unknown as Parameters<typeof promptForWorkspaceName>[0]
            );

            assert.strictEqual(result, undefined);
        });

        test('validateInput returns error for empty string', async () => {
            let capturedValidate:
                ((value: string) => string | null) | undefined;

            (vscode.window.showInputBox as unknown as Function) = (
                options: vscode.InputBoxOptions
            ) => {
                capturedValidate = options.validateInput as (
                    value: string
                ) => string | null;
                return Promise.resolve(undefined);
            };

            await promptForWorkspaceName(
                mock as unknown as Parameters<typeof promptForWorkspaceName>[0]
            );

            assert.ok(capturedValidate, 'validateInput should be provided');
            assert.ok(
                capturedValidate(''),
                'empty string should return an error'
            );
        });

        test('validateInput returns error for duplicate name', async () => {
            let capturedValidate:
                ((value: string) => string | null) | undefined;

            (vscode.window.showInputBox as unknown as Function) = (
                options: vscode.InputBoxOptions
            ) => {
                capturedValidate = options.validateInput as (
                    value: string
                ) => string | null;
                return Promise.resolve(undefined);
            };

            await promptForWorkspaceName(
                mock as unknown as Parameters<typeof promptForWorkspaceName>[0]
            );

            assert.ok(capturedValidate);
            assert.ok(
                capturedValidate('Duplicate'),
                'duplicate name should return an error'
            );
        });

        test('validateInput returns null for a valid name', async () => {
            let capturedValidate:
                ((value: string) => string | null) | undefined;

            (vscode.window.showInputBox as unknown as Function) = (
                options: vscode.InputBoxOptions
            ) => {
                capturedValidate = options.validateInput as (
                    value: string
                ) => string | null;
                return Promise.resolve(undefined);
            };

            await promptForWorkspaceName(
                mock as unknown as Parameters<typeof promptForWorkspaceName>[0]
            );

            assert.ok(capturedValidate);
            assert.strictEqual(capturedValidate('Brand New'), null);
        });
    });

    // ── promptForWorkspaceTarget ──────────────────────────────────

    suite('promptForWorkspaceTarget', () => {
        test('skips workspace picker and goes straight to name input when no workspaces exist', async () => {
            mock.stats = { count: 0, hasActiveWorkspace: false };

            (vscode.window.showInputBox as unknown as Function) = () =>
                Promise.resolve('New Workspace');

            const result = await promptForWorkspaceTarget(
                mock as unknown as Parameters<
                    typeof promptForWorkspaceTarget
                >[0],
                false
            );

            assert.deepStrictEqual(result, {
                name: 'New Workspace',
                isNew: true,
            });
        });

        test('returns existing workspace when user picks one from the list', async () => {
            mock.stats = { count: 2, hasActiveWorkspace: false };
            mock.showQuickPickResult = 'Existing Workspace';

            const result = await promptForWorkspaceTarget(
                mock as unknown as Parameters<
                    typeof promptForWorkspaceTarget
                >[0],
                false
            );

            assert.deepStrictEqual(result, {
                name: 'Existing Workspace',
                isNew: false,
            });
        });

        test('prompts for name when user picks "Create New Workspace"', async () => {
            mock.stats = { count: 1, hasActiveWorkspace: false };
            mock.showQuickPickResult = 'Create New Workspace';

            (vscode.window.showInputBox as unknown as Function) = () =>
                Promise.resolve('Brand New');

            const result = await promptForWorkspaceTarget(
                mock as unknown as Parameters<
                    typeof promptForWorkspaceTarget
                >[0],
                false
            );

            assert.deepStrictEqual(result, { name: 'Brand New', isNew: true });
        });

        test('returns undefined when user cancels the workspace picker', async () => {
            mock.stats = { count: 2, hasActiveWorkspace: false };
            mock.showQuickPickResult = undefined;

            const result = await promptForWorkspaceTarget(
                mock as unknown as Parameters<
                    typeof promptForWorkspaceTarget
                >[0],
                false
            );

            assert.strictEqual(result, undefined);
        });

        test('returns undefined when user cancels name input after choosing "Create New"', async () => {
            mock.stats = { count: 1, hasActiveWorkspace: false };
            mock.showQuickPickResult = 'Create New Workspace';

            (vscode.window.showInputBox as unknown as Function) = () =>
                Promise.resolve(undefined);

            const result = await promptForWorkspaceTarget(
                mock as unknown as Parameters<
                    typeof promptForWorkspaceTarget
                >[0],
                false
            );

            assert.strictEqual(result, undefined);
        });
    });

    // ── promptOpenNow ─────────────────────────────────────────────

    suite('promptOpenNow', () => {
        test('returns true when user selects Yes', async () => {
            (vscode.window.showQuickPick as unknown as Function) = () =>
                Promise.resolve('Yes');

            assert.strictEqual(await promptOpenNow(), true);
        });

        test('returns false when user selects No', async () => {
            (vscode.window.showQuickPick as unknown as Function) = () =>
                Promise.resolve('No');

            assert.strictEqual(await promptOpenNow(), false);
        });

        test('returns false when user cancels', async () => {
            (vscode.window.showQuickPick as unknown as Function) = () =>
                Promise.resolve(undefined);

            assert.strictEqual(await promptOpenNow(), false);
        });
    });

    // ── promptForWorkspaceGroup ───────────────────────────────────

    suite('promptForWorkspaceGroup', () => {
        const groups = [
            {
                viewColumn: vscode.ViewColumn.One,
                files: [{ name: 'index.ts' }, { name: 'app.ts' }],
            },
            {
                viewColumn: vscode.ViewColumn.Two,
                files: [{ name: 'styles.css' }],
            },
        ];

        test('returns the index of the selected group', async () => {
            (vscode.window.showQuickPick as unknown as Function) = (
                items: { label: string }[]
            ) => Promise.resolve(items[1]);

            const result = await promptForWorkspaceGroup(
                'My Workspace',
                groups
            );

            assert.strictEqual(result, 1);
        });

        test('returns 0 for the first group', async () => {
            (vscode.window.showQuickPick as unknown as Function) = (
                items: { label: string }[]
            ) => Promise.resolve(items[0]);

            const result = await promptForWorkspaceGroup(
                'My Workspace',
                groups
            );

            assert.strictEqual(result, 0);
        });

        test('returns undefined when user cancels', async () => {
            (vscode.window.showQuickPick as unknown as Function) = () =>
                Promise.resolve(undefined);

            const result = await promptForWorkspaceGroup(
                'My Workspace',
                groups
            );

            assert.strictEqual(result, undefined);
        });

        test('builds item labels in Group N format', async () => {
            let capturedItems: {
                label: string;
                description: string;
                detail: string;
            }[] = [];

            (vscode.window.showQuickPick as unknown as Function) = (
                items: typeof capturedItems
            ) => {
                capturedItems = items;
                return Promise.resolve(undefined);
            };

            await promptForWorkspaceGroup('My Workspace', groups);

            assert.strictEqual(capturedItems[0].label, 'Group 1');
            assert.strictEqual(capturedItems[1].label, 'Group 2');
            assert.strictEqual(
                capturedItems[0].detail,
                '2 tabs in My Workspace'
            );
            assert.strictEqual(
                capturedItems[1].detail,
                '1 tab in My Workspace'
            );
        });
    });
});
