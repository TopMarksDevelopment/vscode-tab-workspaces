/* eslint-disable @typescript-eslint/no-unsafe-function-type */

import * as assert from 'assert';
import * as vscode from 'vscode';
import { registerSubscriptions } from './registerSubscriptions';
import { Orientation } from '../types/Orientation';
import { Workspace } from '../types/Workspace';
import { WorkspaceCore } from '../types/WorkspaceCore';
import { WorkspaceGroup } from '../types/WorkspaceGroup';
import { WorkspaceStats } from '../types/WorkspaceStats';

class MockTabWorkspace {
    public showQuickPickResult: string | undefined;
    public nextId = 1;
    public stats: WorkspaceStats = { count: 0, hasActiveWorkspace: false };
    public groupsByName = new Map<string, WorkspaceGroup[]>();
    public renameResult = true;
    public deleteResult = true;
    public addItemResult = true;
    public addFilesResult = true;

    public addedItem?: Workspace;
    public addedItemOpen?: boolean;
    public opened?: { name: string; closeCurrent: boolean };
    public closed = false;
    public openedOriginal = false;
    public renamed?: { oldName: string; newName: string };
    public deleted?: string;
    public moved?: { name: string; direction: 'up' | 'down' };
    public addFilesArgs?: {
        name: string;
        groupIndex: number;
        files: { name: string }[];
        markActive: boolean;
    };

    public readonly fileRenameHandler = async () => {};
    public readonly fileDeleteHandler = async () => {};

    nameIsValid(name: string): boolean {
        return name !== 'Duplicate';
    }

    getNextId(): number {
        return this.nextId++;
    }

    async tryAddItem(item: Workspace, open: boolean): Promise<boolean> {
        this.addedItem = item;
        this.addedItemOpen = open;
        return this.addItemResult;
    }

    async tryOpen(name: string, closeCurrent: boolean): Promise<boolean> {
        this.opened = { name, closeCurrent };
        return true;
    }

    hasActiveItem(): boolean {
        return this.stats.hasActiveWorkspace;
    }

    async close(_closeGroups: boolean): Promise<void> {
        this.closed = true;
    }

    async openOriginalGroups(): Promise<void> {
        this.openedOriginal = true;
    }

    tryRename(oldName: string, newName: string): boolean {
        this.renamed = { oldName, newName };
        return this.renameResult;
    }

    async tryDeleteItem(name: string): Promise<boolean> {
        this.deleted = name;
        return this.deleteResult;
    }

    moveItem(name: string, direction: 'up' | 'down'): boolean {
        this.moved = { name, direction };
        return true;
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

    getWorkspaceGroups(name: string): WorkspaceGroup[] | undefined {
        return this.groupsByName.get(name);
    }

    addFilesToWorkspaceGroup(
        name: string,
        groupIndex: number,
        files: { name: string }[],
        markActive: boolean
    ): boolean {
        this.addFilesArgs = { name, groupIndex, files, markActive };
        return this.addFilesResult;
    }

    addToWorkspace(_name: string, _core: WorkspaceCore): boolean {
        return true;
    }
}

suite('registerSubscriptions integration', () => {
    let subscriptions: vscode.Disposable[];
    let mock: MockTabWorkspace;
    let handlers: Map<string, (...args: unknown[]) => unknown>;

    let originalShowInputBox: typeof vscode.window.showInputBox;
    let originalShowQuickPick: typeof vscode.window.showQuickPick;
    let originalShowInformationMessage: typeof vscode.window.showInformationMessage;
    let originalShowErrorMessage: typeof vscode.window.showErrorMessage;
    let originalRegisterCommand: typeof vscode.commands.registerCommand;
    let originalOnDidRenameFiles: typeof vscode.workspace.onDidRenameFiles;
    let originalOnDidDeleteFiles: typeof vscode.workspace.onDidDeleteFiles;
    let originalRegisterTextDocumentContentProvider: typeof vscode.workspace.registerTextDocumentContentProvider;

    setup(() => {
        subscriptions = [];
        mock = new MockTabWorkspace();
        handlers = new Map<string, (...args: unknown[]) => unknown>();

        originalShowInputBox = vscode.window.showInputBox;
        originalShowQuickPick = vscode.window.showQuickPick;
        originalShowInformationMessage = vscode.window.showInformationMessage;
        originalShowErrorMessage = vscode.window.showErrorMessage;
        originalRegisterCommand = vscode.commands.registerCommand;
        originalOnDidRenameFiles = vscode.workspace.onDidRenameFiles;
        originalOnDidDeleteFiles = vscode.workspace.onDidDeleteFiles;
        originalRegisterTextDocumentContentProvider =
            vscode.workspace.registerTextDocumentContentProvider;

        (vscode.commands.registerCommand as unknown as Function) = (
            command: string,
            callback: (...args: unknown[]) => unknown
        ) => {
            handlers.set(command, callback);
            return {
                dispose: () => {
                    handlers.delete(command);
                },
            } as vscode.Disposable;
        };

        (vscode.workspace.onDidRenameFiles as unknown as Function) = () => ({
            dispose: () => {},
        });

        (vscode.workspace.onDidDeleteFiles as unknown as Function) = () => ({
            dispose: () => {},
        });

        (vscode.workspace
            .registerTextDocumentContentProvider as unknown as Function) =
            () => ({
                dispose: () => {},
            });

        registerSubscriptions(
            subscriptions,
            mock as unknown as Parameters<typeof registerSubscriptions>[1]
        );
    });

    teardown(() => {
        for (const disposable of subscriptions) {
            disposable.dispose();
        }

        (vscode.window.showInputBox as unknown as Function) =
            originalShowInputBox;
        (vscode.window.showQuickPick as unknown as Function) =
            originalShowQuickPick;
        (vscode.window.showInformationMessage as unknown as Function) =
            originalShowInformationMessage;
        (vscode.window.showErrorMessage as unknown as Function) =
            originalShowErrorMessage;
        (vscode.commands.registerCommand as unknown as Function) =
            originalRegisterCommand;
        (vscode.workspace.onDidRenameFiles as unknown as Function) =
            originalOnDidRenameFiles;
        (vscode.workspace.onDidDeleteFiles as unknown as Function) =
            originalOnDidDeleteFiles;
        (vscode.workspace
            .registerTextDocumentContentProvider as unknown as Function) =
            originalRegisterTextDocumentContentProvider;
    });

    async function runCommand(
        command: string,
        ...args: unknown[]
    ): Promise<unknown> {
        const callback = handlers.get(command);
        assert.ok(callback, `Expected command callback for ${command}`);

        return await callback?.(...args);
    }

    test('create command supports None option with mocked prompts', async () => {
        (vscode.window.showInputBox as unknown as Function) = () =>
            Promise.resolve('Workspace From Command');

        (vscode.window.showQuickPick as unknown as Function) = (
            items: vscode.QuickPickItem[] | string[],
            options?: vscode.QuickPickOptions
        ) => {
            if (options?.placeHolder === 'What tabs do you want to include?') {
                const choice = (items as vscode.QuickPickItem[]).find(
                    (item) => typeof item !== 'string' && item.label === 'None'
                );
                return Promise.resolve(choice);
            }

            if (
                options?.placeHolder ===
                'Do you want to open the workspace now?'
            ) {
                return Promise.resolve('No');
            }

            return Promise.resolve(undefined);
        };

        await runCommand('vscode-tab-workspaces.create');

        assert.ok(mock.addedItem);
        assert.strictEqual(mock.addedItem?.name, 'Workspace From Command');
        assert.strictEqual(mock.addedItem?.groups.length, 0);
        assert.strictEqual(
            mock.addedItem?.layout?.orientation,
            Orientation.HORIZONTAL
        );
        assert.strictEqual(mock.addedItemOpen, false);
    });

    test('create command exits when name input is cancelled', async () => {
        (vscode.window.showInputBox as unknown as Function) = () =>
            Promise.resolve(undefined);

        await runCommand('vscode-tab-workspaces.create');

        assert.strictEqual(mock.addedItem, undefined);
    });

    test('rename command uses quick-pick then input value', async () => {
        mock.showQuickPickResult = 'Old Name';

        (vscode.window.showInputBox as unknown as Function) = () =>
            Promise.resolve('New Name');

        await runCommand('vscode-tab-workspaces.rename');

        assert.deepStrictEqual(mock.renamed, {
            oldName: 'Old Name',
            newName: 'New Name',
        });
    });

    test('open command uses selected workspace from quick-pick', async () => {
        mock.showQuickPickResult = 'Selected Workspace';

        await runCommand('vscode-tab-workspaces.open');

        assert.deepStrictEqual(mock.opened, {
            name: 'Selected Workspace',
            closeCurrent: true,
        });
    });

    test('close command shows error when there is no active workspace', async () => {
        mock.stats.hasActiveWorkspace = false;
        let errorShown = false;

        (vscode.window.showErrorMessage as unknown as Function) = () => {
            errorShown = true;
            return Promise.resolve(undefined);
        };

        await runCommand('vscode-tab-workspaces.close');

        assert.strictEqual(errorShown, true);
        assert.strictEqual(mock.closed, false);
        assert.strictEqual(mock.openedOriginal, false);
    });

    test('close command closes and restores original groups when active', async () => {
        mock.stats.hasActiveWorkspace = true;

        await runCommand('vscode-tab-workspaces.close');

        assert.strictEqual(mock.closed, true);
        assert.strictEqual(mock.openedOriginal, true);
    });

    test('addFileToWorkspace adds selected resource to existing group', async () => {
        mock.stats = { count: 2, hasActiveWorkspace: false };
        mock.showQuickPickResult = 'Existing Workspace';
        mock.groupsByName.set('Existing Workspace', [
            {
                isActive: true,
                viewColumn: vscode.ViewColumn.One,
                files: [],
            },
        ]);

        (vscode.window.showQuickPick as unknown as Function) = (
            _items: vscode.QuickPickItem[] | string[],
            options?: vscode.QuickPickOptions
        ) => {
            if (
                options?.placeHolder ===
                'Do you want to open the workspace now?'
            ) {
                return Promise.resolve('No');
            }

            return Promise.resolve(undefined);
        };

        await runCommand(
            'vscode-tab-workspaces.addFileToWorkspace',
            vscode.Uri.parse('file:///tmp/demo.ts')
        );

        assert.ok(mock.addFilesArgs);
        assert.strictEqual(mock.addFilesArgs?.name, 'Existing Workspace');
        assert.strictEqual(mock.addFilesArgs?.groupIndex, 0);
        assert.strictEqual(mock.addFilesArgs?.files.length, 1);
        assert.strictEqual(mock.addFilesArgs?.files[0].name, 'demo.ts');
    });

    test('delete command calls tryDeleteItem with workspace name', async () => {
        mock.showQuickPickResult = 'My Workspace';

        await runCommand('vscode-tab-workspaces.delete');

        assert.strictEqual(mock.deleted, 'My Workspace');
    });

    test('delete command exits when user cancels quick-pick', async () => {
        mock.showQuickPickResult = undefined;

        await runCommand('vscode-tab-workspaces.delete');

        assert.strictEqual(mock.deleted, undefined);
    });

    test('rename command exits when user cancels name input', async () => {
        mock.showQuickPickResult = 'Existing WS';

        (vscode.window.showInputBox as unknown as Function) = () =>
            Promise.resolve(undefined);

        await runCommand('vscode-tab-workspaces.rename');

        assert.strictEqual(mock.renamed, undefined);
    });

    test('rename command with both args skips prompts', async () => {
        await runCommand('vscode-tab-workspaces.rename', 'OldWS', 'NewWS');

        assert.deepStrictEqual(mock.renamed, {
            oldName: 'OldWS',
            newName: 'NewWS',
        });
    });

    test('open command with workspace object uses workspace name', async () => {
        const ws: Workspace = {
            id: 1,
            name: 'DirectWS',
            groups: [],
            layout: { groups: [], orientation: Orientation.HORIZONTAL },
        };

        await runCommand('vscode-tab-workspaces.open', ws);

        assert.deepStrictEqual(mock.opened, {
            name: 'DirectWS',
            closeCurrent: true,
        });
    });
});
