import * as vscode from 'vscode';
import { Workspace } from '../types/Workspace';

export class TwDragAndDropController implements vscode.TreeDragAndDropController<Workspace> {
    dropMimeTypes: readonly string[] = [
        'application/vnd.code.tree.tabWorkspaces',
    ];
    dragMimeTypes: readonly string[] = [
        'application/vnd.code.tree.tabWorkspaces',
    ];

    constructor(
        private readonly onReorder?: (
            draggedName: string,
            targetName?: string
        ) => void
    ) {}

    handleDrag?(
        source: readonly Workspace[],
        dataTransfer: vscode.DataTransfer,
        _token: vscode.CancellationToken
    ): Thenable<void> | void {
        // Only the current branch's tab workspaces can be reordered: not the placeholder, the
        // "Other Branches" header or a tab workspace from another branch, which have no id >= 0
        const names = source.filter((w) => w.id >= 0).map((w) => w.name);

        if (names.length > 0) {
            dataTransfer.set(
                'application/vnd.code.tree.tabWorkspaces',
                new vscode.DataTransferItem(JSON.stringify(names))
            );
        }
    }

    async handleDrop?(
        target: Workspace | undefined,
        dataTransfer: vscode.DataTransfer,
        _token: vscode.CancellationToken
    ): Promise<void> {
        const transferItem = dataTransfer.get(
            'application/vnd.code.tree.tabWorkspaces'
        );
        if (!transferItem) {
            return;
        }

        // Another extension's tree can offer this type too, so what it carries is checked
        let dragged: unknown;
        try {
            dragged = JSON.parse(await transferItem.asString());
        } catch {
            return;
        }
        if (
            !Array.isArray(dragged) ||
            typeof dragged[0] !== 'string' ||
            (target !== undefined && target.id < 0)
        ) {
            return;
        }

        this.onReorder?.(dragged[0], target?.name);
    }
}
