import * as assert from 'assert';
import * as vscode from 'vscode';
import { TabWorkspace } from './TabWorkspace';

/** Workspace state holding whatever a test puts in it, as a damaged or older store might. */
class RawMemento implements vscode.Memento {
    constructor(private readonly store: Record<string, unknown>) {}

    keys(): readonly string[] {
        return Object.keys(this.store);
    }

    get<T>(key: string): T | undefined {
        return this.store[key] as T | undefined;
    }

    async update(key: string, value: unknown): Promise<void> {
        this.store[key] = value;
    }
}

/** Workspace state that fails on every read. */
class BrokenMemento implements vscode.Memento {
    keys(): readonly string[] {
        return [];
    }

    get<T>(): T | undefined {
        throw new Error('The state store cannot be read');
    }

    async update(): Promise<void> {}
}

suite('Starting with saved state', () => {
    const damaged: [string, Record<string, unknown>][] = [
        ['an object for the list', { tabWorkspaceItems: {} }],
        ['a string for the list', { tabWorkspaceItems: 'x' }],
        ['a number for the list', { tabWorkspaceItems: 7 }],
        [
            'entries with no groups, files or tab',
            {
                tabWorkspaceItems: [
                    { id: 1, name: 'A' },
                    { id: 2, name: 'B', groups: [{ viewColumn: 1 }] },
                    {
                        id: 3,
                        name: 'C',
                        groups: [{ viewColumn: 1, files: [{ name: 'x' }] }],
                    },
                ],
            },
        ],
        [
            'an open tab workspace that is not a name',
            { tabWorkspaceOpenItem: { name: 'A' } },
        ],
        [
            'original tabs that are not a layout',
            { tabWorkspaceOriginalItems: 3 },
        ],
        ['a branch index that is not a list', { tabWorkspaceBranchIndex: 'x' }],
    ];

    for (const [what, store] of damaged) {
        test(`Starts with ${what}`, () => {
            const tw = new TabWorkspace(new RawMemento(store));

            try {
                assert.ok(tw.getTabWorkspaceStats().count >= 0);
                assert.strictEqual(tw.hasActiveItem(), false);
            } finally {
                tw.dispose();
            }
        });
    }

    test('Starts with no tab workspaces when state cannot be read at all', () => {
        const tw = new TabWorkspace(new BrokenMemento());

        try {
            assert.strictEqual(tw.getTabWorkspaceStats().count, 0);
        } finally {
            tw.dispose();
        }
    });

    test('Keeps the usable tab workspaces from damaged state', async () => {
        const tw = new TabWorkspace(
            new RawMemento({
                tabWorkspaceItems: [
                    'x',
                    { id: 4, name: 'Docs', groups: 'x' },
                    { id: 4, name: 'Tests', groups: [] },
                ],
                tabWorkspaceOpenItem: 'Docs',
            })
        );

        try {
            assert.strictEqual(tw.getTabWorkspaceStats().count, 2);
            assert.deepStrictEqual(tw.getWorkspaceGroups('Docs'), []);
            assert.strictEqual(tw.hasActiveItem(), true);
            assert.strictEqual(tw.getNextId(), 6);
        } finally {
            tw.dispose();
        }
    });

    test('Rejects a blank name for a tab workspace', async () => {
        const tw = new TabWorkspace(new RawMemento({}));

        try {
            assert.strictEqual(tw.nameIsValid(''), false);
            assert.strictEqual(tw.nameIsValid('   '), false);
            assert.strictEqual(
                await tw.tryAddItem({ id: 1, name: ' ', groups: [] }, false),
                false
            );
            await tw.tryAddItem({ id: 1, name: 'A', groups: [] }, false);
            assert.strictEqual(tw.tryRename('A', ''), false);
        } finally {
            tw.dispose();
        }
    });
});
