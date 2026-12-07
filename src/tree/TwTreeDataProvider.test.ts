import { createBranchContext } from '../types/BranchContext';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { TwTreeDataProvider } from './TwTreeDataProvider';
import { Workspace } from '../types/Workspace';
import { Orientation } from '../types/Orientation';

function makeWorkspace(id: number, name: string, isActive = false): Workspace {
    return {
        id,
        name,
        isActive,
        groups: [],
        layout: { groups: [], orientation: Orientation.HORIZONTAL },
    };
}

suite('TwTreeDataProvider', () => {
    test('returns insertion order without sorting', () => {
        const items: Workspace[] = [
            makeWorkspace(1, 'Bravo'),
            makeWorkspace(2, 'Alpha'),
        ];

        const provider = new TwTreeDataProvider(
            () => items,
            new vscode.EventEmitter<undefined>().event
        );

        const children = provider.getChildren() as Workspace[];

        assert.deepStrictEqual(
            children.map((child) => child.name),
            ['Bravo', 'Alpha']
        );
    });

    test('returns create-placeholder item when empty', () => {
        const provider = new TwTreeDataProvider(
            () => [],
            new vscode.EventEmitter<undefined>().event
        );

        const children = provider.getChildren() as Workspace[];

        assert.strictEqual(children.length, 1);
        assert.strictEqual(children[0].id, -1);
    });

    test('getTreeItem returns create item for placeholder (id === -1)', async () => {
        const provider = new TwTreeDataProvider(
            () => [],
            new vscode.EventEmitter<undefined>().event
        );

        const placeholder = { id: -1, name: '', groups: [] } as Workspace;
        const item = provider.getTreeItem(placeholder);

        // The static create item is returned directly
        assert.ok(item);
        const treeItem = item instanceof vscode.TreeItem ? item : await item;
        assert.ok(treeItem);
    });

    test('getChildren returns empty array for non-header element', () => {
        const provider = new TwTreeDataProvider(
            () => [makeWorkspace(1, 'A')],
            new vscode.EventEmitter<undefined>().event
        );

        const children = provider.getChildren(makeWorkspace(1, 'A'));
        assert.deepStrictEqual(children, []);
    });

    test('cross-branch header appended when supplier returns items', () => {
        const items: Workspace[] = [makeWorkspace(1, 'A')];
        const provider = new TwTreeDataProvider(
            () => items,
            new vscode.EventEmitter<undefined>().event
        );

        provider.setCrossBranchSupplier(() => [
            {
                workspace: makeWorkspace(2, 'B'),
                branchContext: { compositeKey: 'key', label: 'feat' },
                isOrphaned: false,
            },
        ]);

        const children = provider.getChildren() as any[];
        // Last item should be the cross-branch section header
        const last = children[children.length - 1];
        assert.strictEqual(last.isSectionHeader, true);
    });

    test('no cross-branch header when supplier returns empty', () => {
        const items: Workspace[] = [makeWorkspace(1, 'A')];
        const provider = new TwTreeDataProvider(
            () => items,
            new vscode.EventEmitter<undefined>().event
        );

        provider.setCrossBranchSupplier(() => []);

        const children = provider.getChildren() as any[];
        assert.ok(children.every((c) => !c.isSectionHeader));
    });

    test('getChildren for section header returns cross-branch items', () => {
        const provider = new TwTreeDataProvider(
            () => [],
            new vscode.EventEmitter<undefined>().event
        );

        provider.setCrossBranchSupplier(() => [
            {
                workspace: makeWorkspace(10, 'Remote WS'),
                branchContext: { compositeKey: 'k', label: 'other' },
                isOrphaned: false,
            },
        ]);

        const header = {
            id: -2,
            name: 'Other Branches',
            groups: [],
            isSectionHeader: true,
        } as any;
        const children = provider.getChildren(header) as any[];

        assert.strictEqual(children.length, 1);
        assert.strictEqual(children[0].id, -3);
        assert.strictEqual(children[0].name, 'Remote WS');
        assert.strictEqual(children[0].branchContext.label, 'other');
    });

    test('onDidChangeTreeData is the event passed to constructor', () => {
        const emitter = new vscode.EventEmitter<undefined>();
        const provider = new TwTreeDataProvider(() => [], emitter.event);
        assert.strictEqual(provider.onDidChangeTreeData, emitter.event);
    });
    test('Gives tab workspaces of branch combinations that share a label different ids', async () => {
        const provider = new TwTreeDataProvider(
            () => [],
            new vscode.EventEmitter<undefined>().event
        );
        // Branch `a/b` of one repository, and branches `a` and `b` of two: both read "a/b"
        const one = createBranchContext([
            { repoKey: 'file:///r', branch: 'a/b' },
        ])!;
        const two = createBranchContext([
            { repoKey: 'file:///r1', branch: 'a' },
            { repoKey: 'file:///r2', branch: 'b' },
        ])!;
        assert.strictEqual(one.label, two.label);

        const ids = await Promise.all(
            [one, two].map(async (branchContext) => {
                const item = await provider.getTreeItem({
                    id: -3,
                    name: 'Docs',
                    groups: [],
                    branchContext,
                });
                return item.id;
            })
        );

        assert.notStrictEqual(ids[0], ids[1]);
    });
});
