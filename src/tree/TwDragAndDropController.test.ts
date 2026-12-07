import * as assert from 'assert';
import * as vscode from 'vscode';
import { TwDragAndDropController } from './TwDragAndDropController';
import { Workspace } from '../types/Workspace';
import { Orientation } from '../types/Orientation';

function makeWorkspace(id: number, name: string): Workspace {
    return {
        id,
        name,
        isActive: false,
        groups: [],
        layout: { groups: [], orientation: Orientation.HORIZONTAL },
    };
}

suite('TwDragAndDropController', () => {
    test('invokes reorder callback with dragged and target names', async () => {
        let reordered: { dragged?: string; target?: string } = {};

        const controller = new TwDragAndDropController((dragged, target) => {
            reordered = { dragged, target };
        });

        const source = makeWorkspace(1, 'Workspace A');
        const target = makeWorkspace(2, 'Workspace B');
        const transfer = new vscode.DataTransfer();

        controller.handleDrag?.(
            [source],
            transfer,
            new vscode.CancellationTokenSource().token
        );

        await controller.handleDrop?.(
            target,
            transfer,
            new vscode.CancellationTokenSource().token
        );

        assert.deepStrictEqual(reordered, {
            dragged: 'Workspace A',
            target: 'Workspace B',
        });
    });

    test('invokes reorder callback with undefined target when dropped on empty space', async () => {
        let reordered: { dragged?: string; target?: string | undefined } = {};

        const controller = new TwDragAndDropController((dragged, target) => {
            reordered = { dragged, target };
        });

        const source = makeWorkspace(1, 'Workspace A');
        const transfer = new vscode.DataTransfer();

        controller.handleDrag?.(
            [source],
            transfer,
            new vscode.CancellationTokenSource().token
        );

        await controller.handleDrop?.(
            undefined,
            transfer,
            new vscode.CancellationTokenSource().token
        );

        assert.deepStrictEqual(reordered, {
            dragged: 'Workspace A',
            target: undefined,
        });
    });

    test('handleDrop does nothing when transfer item is missing', async () => {
        let called = false;
        const controller = new TwDragAndDropController(() => {
            called = true;
        });

        const emptyTransfer = new vscode.DataTransfer();
        await controller.handleDrop?.(
            undefined,
            emptyTransfer,
            new vscode.CancellationTokenSource().token
        );

        assert.strictEqual(called, false);
    });

    test('handleDrop does nothing when dragged names array is empty', async () => {
        let called = false;
        const controller = new TwDragAndDropController(() => {
            called = true;
        });

        const transfer = new vscode.DataTransfer();
        transfer.set(
            'application/vnd.code.tree.tabWorkspaces',
            new vscode.DataTransferItem(JSON.stringify([]))
        );

        await controller.handleDrop?.(
            undefined,
            transfer,
            new vscode.CancellationTokenSource().token
        );

        assert.strictEqual(called, false);
    });

    test('declares correct mime types', () => {
        const controller = new TwDragAndDropController();
        const mime = 'application/vnd.code.tree.tabWorkspaces';
        assert.ok(controller.dropMimeTypes.includes(mime));
        assert.ok(controller.dragMimeTypes.includes(mime));
    });
    test('Ignores a drop whose data is not a list of names', async () => {
        const reordered: string[] = [];
        const controller = new TwDragAndDropController((dragged) => {
            reordered.push(dragged);
        });
        const token = new vscode.CancellationTokenSource().token;

        for (const data of ['not json', 'null', '{"0":"A"}', '[1]', '"A"']) {
            const transfer = new vscode.DataTransfer();
            transfer.set(
                'application/vnd.code.tree.tabWorkspaces',
                new vscode.DataTransferItem(data)
            );

            await controller.handleDrop?.(
                makeWorkspace(2, 'B'),
                transfer,
                token
            );
        }

        assert.deepStrictEqual(reordered, []);
    });

    test('Drags only tab workspaces of the current branch, and drops only onto them', async () => {
        const reordered: string[] = [];
        const controller = new TwDragAndDropController((dragged) => {
            reordered.push(dragged);
        });
        const token = new vscode.CancellationTokenSource().token;

        // The placeholder (-1), the header (-2) and another branch's item (-3)
        const dragOf = (id: number) => {
            const transfer = new vscode.DataTransfer();
            controller.handleDrag?.([makeWorkspace(id, 'X')], transfer, token);
            return transfer;
        };

        for (const id of [-1, -2, -3]) {
            assert.strictEqual(
                dragOf(id).get('application/vnd.code.tree.tabWorkspaces'),
                undefined,
                String(id)
            );
        }

        await controller.handleDrop?.(
            makeWorkspace(-2, 'Other'),
            dragOf(1),
            token
        );
        assert.deepStrictEqual(reordered, []);
    });
});
