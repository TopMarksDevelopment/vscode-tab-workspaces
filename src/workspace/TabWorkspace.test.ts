/* eslint-disable @typescript-eslint/no-unsafe-function-type */
import * as assert from 'assert';
import { TabWorkspace } from './TabWorkspace';
import { Orientation } from '../types/Orientation';
import * as vscode from 'vscode';
import { Workspace } from '../types/Workspace';
import { WorkspaceFile } from '../types/WorkspaceFile';

class DummyMemento implements vscode.Memento {
    private store = new Map<string, unknown>();

    keys(): readonly string[] {
        return Array.from(this.store.keys());
    }

    get<T>(key: string, defaultValue?: T): T | undefined {
        if (this.store.has(key)) {
            return this.store.get(key) as T;
        }
        return defaultValue;
    }

    async update(key: string, value: unknown): Promise<void> {
        if (value === undefined) {
            this.store.delete(key);
        } else {
            this.store.set(key, value);
        }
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

suite('TabWorkspace', () => {
    let tw: TabWorkspace;

    setup(() => {
        tw = new TabWorkspace(new DummyMemento());
    });

    teardown(() => {
        tw.dispose();
    });

    test('can add a workspace and reject duplicate names', async () => {
        const result = await tw.tryAddItem(createWorkspace(1, 'A'), false);
        assert.strictEqual(result, true);

        const duplicate = await tw.tryAddItem(createWorkspace(2, 'A'), false);
        assert.strictEqual(duplicate, false);

        assert.strictEqual(tw.nameIsValid('A'), false);
        assert.strictEqual(tw.nameIsValid('B'), true);
    });

    test('can rename workspace and prevent duplicate rename', async () => {
        await tw.tryAddItem(createWorkspace(1, 'A'), false);
        await tw.tryAddItem(createWorkspace(2, 'B'), false);

        assert.strictEqual(tw.tryRename('A', 'C'), true);
        assert.strictEqual(tw.tryRename('B', 'C'), false);
    });

    test('can delete a workspace when confirmation is accepted', async () => {
        await tw.tryAddItem(createWorkspace(1, 'A'), false);

        const originalShowWarning = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () =>
            Promise.resolve('Delete');

        try {
            const removed = await tw.tryDeleteItem('A');
            assert.strictEqual(removed, true);
            assert.strictEqual(tw.getTabWorkspaceStats().count, 0);
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                originalShowWarning;
        }
    });

    test('does not delete workspace when confirmation is cancelled', async () => {
        await tw.tryAddItem(createWorkspace(1, 'A'), false);

        const originalShowWarning = vscode.window.showWarningMessage;
        (vscode.window.showWarningMessage as unknown as Function) = () =>
            Promise.resolve('Cancel');

        try {
            const removed = await tw.tryDeleteItem('A');
            assert.strictEqual(removed, false);
            assert.strictEqual(tw.getTabWorkspaceStats().count, 1);
        } finally {
            (vscode.window.showWarningMessage as unknown as Function) =
                originalShowWarning;
        }
    });

    test('tryDeleteItem returns false for unknown workspace', async () => {
        const removed = await tw.tryDeleteItem('Unknown');
        assert.strictEqual(removed, false);
    });

    test('tryRename returns false for unknown workspace', () => {
        const result = tw.tryRename('Unknown', 'New');
        assert.strictEqual(result, false);
    });

    test('getNextId increments with item count', async () => {
        assert.strictEqual(tw.getNextId(), 1);
        await tw.tryAddItem(createWorkspace(1, 'A'), false);
        assert.strictEqual(tw.getNextId(), 2);
        await tw.tryAddItem(createWorkspace(2, 'B'), false);
        assert.strictEqual(tw.getNextId(), 3);
    });

    test('getTabWorkspaceStats reflects item count and active state', async () => {
        assert.deepStrictEqual(tw.getTabWorkspaceStats(), {
            count: 0,
            hasActiveWorkspace: false,
        });
        await tw.tryAddItem(createWorkspace(1, 'A'), false);
        assert.strictEqual(tw.getTabWorkspaceStats().count, 1);
        assert.strictEqual(tw.getTabWorkspaceStats().hasActiveWorkspace, false);
    });

    test('hasActiveItem returns false with no active workspace', async () => {
        await tw.tryAddItem(createWorkspace(1, 'A'), false);
        assert.strictEqual(tw.hasActiveItem(), false);
    });

    test('reorders workspaces: drag first to end (2 items)', () => {
        tw['_items'] = [createWorkspace(1, 'A'), createWorkspace(2, 'B')];

        tw.moveItemToTarget('A');

        assert.deepStrictEqual(
            tw['_items'].map((w) => w.name),
            ['B', 'A']
        );
    });

    test('moveItemToTarget handles edge cases', () => {
        tw['_items'] = [
            createWorkspace(1, 'A'),
            createWorkspace(2, 'B'),
            createWorkspace(3, 'C'),
        ];

        assert.strictEqual(tw.moveItemToTarget('A', 'A'), false);
        assert.strictEqual(tw.moveItemToTarget('missing', 'A'), false);
        assert.strictEqual(tw.moveItemToTarget('A', 'missing'), false);

        const moved = tw.moveItemToTarget('C', 'A');
        assert.strictEqual(moved, true);
        assert.deepStrictEqual(
            tw['_items'].map((w) => w.name),
            ['C', 'A', 'B']
        );
    });

    test('moveItemToTarget returns false when last item has no target', () => {
        tw['_items'] = [createWorkspace(1, 'A'), createWorkspace(2, 'B')];
        // B is already last — dragging without target should be a no-op
        assert.strictEqual(tw.moveItemToTarget('B'), false);
    });

    test('moveItem up/down respects boundaries', () => {
        tw['_items'] = [
            createWorkspace(1, 'A'),
            createWorkspace(2, 'B'),
            createWorkspace(3, 'C'),
        ];

        assert.strictEqual(tw.moveItem('A', 'up'), false);
        assert.strictEqual(tw.moveItem('C', 'down'), false);

        assert.strictEqual(tw.moveItem('B', 'up'), true);
        assert.deepStrictEqual(
            tw['_items'].map((w) => w.name),
            ['B', 'A', 'C']
        );
    });

    test('moveItem returns false for unknown workspace', () => {
        assert.strictEqual(tw.moveItem('Unknown', 'up'), false);
    });

    test('addFilesToWorkspaceGroup deduplicates files', async () => {
        const workspace = createWorkspace(1, 'A');
        workspace.groups = [
            {
                isActive: true,
                viewColumn: vscode.ViewColumn.One,
                files: [
                    {
                        name: 'file.ts',
                        isActive: true,
                        isPreview: false,
                        tab: { uri: 'file:///file.ts' },
                    },
                ],
            },
        ];

        await tw.tryAddItem(workspace, false);

        const duplicateFile: WorkspaceFile = {
            name: 'file.ts',
            isActive: false,
            isPreview: false,
            tab: { uri: 'file:///file.ts' },
        };

        const added = tw.addFilesToWorkspaceGroup(
            'A',
            0,
            [duplicateFile],
            false
        );
        assert.strictEqual(added, true);

        const groups = tw.getWorkspaceGroups('A')!;
        assert.strictEqual(groups[0].files.length, 1);
    });

    test('addFilesToWorkspaceGroup returns false for invalid group', async () => {
        await tw.tryAddItem(createWorkspace(1, 'A'), false);

        const added = tw.addFilesToWorkspaceGroup(
            'A',
            99,
            [
                {
                    name: 'file.ts',
                    isActive: true,
                    isPreview: false,
                    tab: { uri: 'file:///file.ts' },
                },
            ],
            false
        );

        assert.strictEqual(added, false);
    });

    test('addFilesToWorkspaceGroup returns false for unknown workspace', () => {
        const added = tw.addFilesToWorkspaceGroup(
            'Unknown',
            0,
            [
                {
                    name: 'f.ts',
                    isActive: true,
                    isPreview: false,
                    tab: { uri: 'file:///f.ts' },
                },
            ],
            false
        );
        assert.strictEqual(added, false);
    });

    test('addToWorkspace merges groups and deduplicates by file identity', async () => {
        const workspace = createWorkspace(1, 'A');
        workspace.groups = [
            {
                isActive: false,
                viewColumn: vscode.ViewColumn.One,
                files: [
                    {
                        name: 'a.ts',
                        isActive: false,
                        isPreview: false,
                        tab: { uri: 'file:///a.ts' },
                    },
                ],
            },
        ];

        await tw.tryAddItem(workspace, false);

        const merged = tw.addToWorkspace('A', {
            groups: [
                {
                    isActive: true,
                    viewColumn: vscode.ViewColumn.One,
                    files: [
                        {
                            name: 'a.ts',
                            isActive: true,
                            isPreview: false,
                            tab: { uri: 'file:///a.ts' },
                        },
                        {
                            name: 'b.ts',
                            isActive: true,
                            isPreview: false,
                            tab: { uri: 'file:///b.ts' },
                        },
                    ],
                },
            ],
            layout: { groups: [], orientation: Orientation.VERTICAL },
        });

        assert.strictEqual(merged, true);
        const groups = tw.getWorkspaceGroups('A')!;
        assert.strictEqual(groups.length, 1);
        assert.strictEqual(groups[0].files.length, 2);
        assert.strictEqual(groups[0].isActive, true);
    });

    test('addToWorkspace returns false for unknown workspace', () => {
        const result = tw.addToWorkspace('Unknown', {
            groups: [],
            layout: undefined,
        });
        assert.strictEqual(result, false);
    });

    test('addToWorkspace adds a new group when viewColumn differs', async () => {
        const workspace = createWorkspace(1, 'A');
        workspace.groups = [
            {
                isActive: false,
                viewColumn: vscode.ViewColumn.One,
                files: [
                    {
                        name: 'a.ts',
                        isActive: false,
                        isPreview: false,
                        tab: { uri: 'file:///a.ts' },
                    },
                ],
            },
        ];
        await tw.tryAddItem(workspace, false);

        tw.addToWorkspace('A', {
            groups: [
                {
                    isActive: true,
                    viewColumn: vscode.ViewColumn.Two,
                    files: [
                        {
                            name: 'b.ts',
                            isActive: true,
                            isPreview: false,
                            tab: { uri: 'file:///b.ts' },
                        },
                    ],
                },
            ],
            layout: { groups: [], orientation: Orientation.HORIZONTAL },
        });

        assert.strictEqual(tw.getWorkspaceGroups('A')!.length, 2);
    });

    test('getWorkspaceGroups returns undefined for unknown workspace', () => {
        assert.strictEqual(tw.getWorkspaceGroups('Unknown'), undefined);
    });

    test('fileRenameHandler updates matching URIs', async () => {
        const workspace = createWorkspace(1, 'A');
        workspace.groups = [
            {
                isActive: true,
                viewColumn: vscode.ViewColumn.One,
                files: [
                    {
                        name: 'old.ts',
                        isActive: true,
                        isPreview: false,
                        tab: { uri: 'file:///old.ts' },
                    },
                ],
            },
        ];

        await tw.tryAddItem(workspace, false);

        await tw.fileRenameHandler({
            files: [
                {
                    oldUri: vscode.Uri.parse('file:///old.ts'),
                    newUri: vscode.Uri.parse('file:///new.ts'),
                },
            ],
        });

        const groups = tw.getWorkspaceGroups('A')!;
        const updated = groups[0].files[0].tab as { uri: string };
        assert.strictEqual(updated.uri, 'file:///new.ts');
    });

    test('fileRenameHandler does not modify non-matching URIs', async () => {
        const workspace = createWorkspace(1, 'A');
        workspace.groups = [
            {
                isActive: true,
                viewColumn: vscode.ViewColumn.One,
                files: [
                    {
                        name: 'other.ts',
                        isActive: true,
                        isPreview: false,
                        tab: { uri: 'file:///other.ts' },
                    },
                ],
            },
        ];

        await tw.tryAddItem(workspace, false);

        await tw.fileRenameHandler({
            files: [
                {
                    oldUri: vscode.Uri.parse('file:///old.ts'),
                    newUri: vscode.Uri.parse('file:///new.ts'),
                },
            ],
        });

        const groups = tw.getWorkspaceGroups('A')!;
        const tab = groups[0].files[0].tab as { uri: string };
        assert.strictEqual(tab.uri, 'file:///other.ts');
    });

    test('fileDeleteHandler marks deleted files once', async () => {
        const workspace = createWorkspace(1, 'A');
        workspace.groups = [
            {
                isActive: true,
                viewColumn: vscode.ViewColumn.One,
                files: [
                    {
                        name: 'file.ts',
                        isActive: true,
                        isPreview: false,
                        tab: { uri: 'file:///file.ts' },
                    },
                ],
            },
        ];

        await tw.tryAddItem(workspace, false);

        await tw.fileDeleteHandler({
            files: [vscode.Uri.parse('file:///file.ts')],
        });
        await tw.fileDeleteHandler({
            files: [vscode.Uri.parse('file:///file.ts')],
        });

        const groups = tw.getWorkspaceGroups('A')!;
        const file = groups[0].files[0];
        assert.strictEqual(file.name, 'file.ts (deleted)');
        assert.deepStrictEqual(file.tab, {
            viewType: 'tw_deleted-file',
            uri: 'file:///file.ts',
        });
    });

    test('fileDeleteHandler does not mark non-matching files', async () => {
        const workspace = createWorkspace(1, 'A');
        workspace.groups = [
            {
                isActive: true,
                viewColumn: vscode.ViewColumn.One,
                files: [
                    {
                        name: 'keep.ts',
                        isActive: true,
                        isPreview: false,
                        tab: { uri: 'file:///keep.ts' },
                    },
                ],
            },
        ];

        await tw.tryAddItem(workspace, false);
        await tw.fileDeleteHandler({
            files: [vscode.Uri.parse('file:///other.ts')],
        });

        const groups = tw.getWorkspaceGroups('A')!;
        assert.strictEqual(groups[0].files[0].name, 'keep.ts');
    });
});
