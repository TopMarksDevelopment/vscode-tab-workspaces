import * as vscode from 'vscode';
import { Workspace } from '../types/Workspace';
import { BranchContext } from '../types/BranchContext';

/**
 * Represents a tree node. Can be:
 * - A regular workspace (id >= 0)
 * - The "New workspace" placeholder (id === -1)
 * - A cross-branch section header (id === -2)
 * - A cross-branch workspace item (id === -3, with branchContext)
 */
export interface TreeNode extends Workspace {
    /** Branch context for cross-branch items. */
    branchContext?: BranchContext;
    /** True when the source branch no longer exists in git. */
    isOrphaned?: boolean;
    /** True when this node is a section header. */
    isSectionHeader?: boolean;
}

export interface CrossBranchItem {
    workspace: Workspace;
    branchContext: BranchContext;
    isOrphaned: boolean;
}

export class TwTreeDataProvider implements vscode.TreeDataProvider<TreeNode> {
    private _getCrossBranchItems: (() => CrossBranchItem[]) | undefined;

    constructor(
        private getItems: () => Workspace[],
        private didChangeTreeDataEvent: vscode.Event<undefined>
    ) {}

    /**
     * Wire up the cross-branch item supplier.
     */
    setCrossBranchSupplier(
        supplier: (() => CrossBranchItem[]) | undefined
    ): void {
        this._getCrossBranchItems = supplier;
    }

    getChildren(element?: TreeNode): vscode.ProviderResult<TreeNode[]> {
        // Children of the cross-branch section header
        if (element?.isSectionHeader) {
            const crossItems = this._getCrossBranchItems?.() ?? [];
            return crossItems.map((item) => ({
                ...item.workspace,
                id: -3,
                branchContext: item.branchContext,
                isOrphaned: item.isOrphaned,
            }));
        }

        if (element) {
            return [];
        }

        const items: TreeNode[] = this.getItems();

        if (items.length === 0) {
            const result: TreeNode[] = [
                {
                    id: -1,
                    name: '',
                    groups: [],
                },
            ];

            // Still show cross-branch section even when current branch
            // has no workspaces
            const crossHeader = this.getCrossBranchHeader();
            if (crossHeader) {
                result.push(crossHeader);
            }

            return result;
        }

        const result: TreeNode[] = [...items];

        const crossHeader = this.getCrossBranchHeader();
        if (crossHeader) {
            result.push(crossHeader);
        }

        return result;
    }

    getTreeItem(
        element: TreeNode
    ): vscode.TreeItem | Thenable<vscode.TreeItem> {
        if (element.id === -1) {
            return TwTreeDataProvider.create;
        }

        if (element.isSectionHeader) {
            return TwTreeDataProvider.mapSectionHeader(element);
        }

        if (element.id === -3 && element.branchContext) {
            return TwTreeDataProvider.mapCrossBranchItem(element);
        }

        return TwTreeDataProvider.mapItem(element);
    }

    get onDidChangeTreeData(): vscode.Event<undefined> {
        return this.didChangeTreeDataEvent;
    }

    private getCrossBranchHeader(): TreeNode | undefined {
        const crossItems = this._getCrossBranchItems?.() ?? [];
        if (crossItems.length === 0) {
            return undefined;
        }

        return {
            id: -2,
            name: 'Other Branches',
            groups: [],
            isSectionHeader: true,
        };
    }

    private static create: vscode.TreeItem = {
        label: 'New workspace',
        description: 'Click here to create a new tab workspace',
        iconPath: new vscode.ThemeIcon('add'),
        contextValue: 'tabWorkspacesCreate',
        command: {
            command: 'vscode-tab-workspaces.create',
            title: 'Create Workspace',
        },
    };

    private static mapSectionHeader(_node: TreeNode): vscode.TreeItem {
        const header = new vscode.TreeItem(
            'Workspaces on Other Branches',
            vscode.TreeItemCollapsibleState.Collapsed
        );

        header.iconPath = new vscode.ThemeIcon('git-branch');
        header.contextValue = 'tabWorkspacesCrossBranchHeader';
        header.tooltip = 'Workspaces saved on other Git branches';
        return header;
    }

    private static mapCrossBranchItem(node: TreeNode): vscode.TreeItem {
        const { branchContext } = node;
        if (!branchContext) {
            return new vscode.TreeItem(node.name);
        }
        const orphanSuffix = node.isOrphaned ? ' (deleted branch)' : '';
        const view = new vscode.TreeItem(node.name);

        // Unique among every branch combination: two can share a label (`a/b` is both branch
        // `a/b` of one repository and branches `a` and `b` of two)
        view.id = `crossBranch:${branchContext.compositeKey}:${node.name}`;
        view.description = `${branchContext.label}${orphanSuffix}`;
        view.contextValue = node.isOrphaned
            ? 'tabWorkspaceCrossBranchItem.orphaned'
            : 'tabWorkspaceCrossBranchItem';
        view.iconPath = new vscode.ThemeIcon(
            node.isOrphaned ? 'warning' : 'circle-large-outline'
        );
        view.tooltip = `"${node.name}" from "${branchContext.label}"${orphanSuffix}\n${node.groups.length} group${node.groups.length === 1 ? '' : 's'}`;

        view.resourceUri = vscode.Uri.parse(
            'tabWorkspace://' +
                encodeURIComponent(branchContext.label) +
                '/' +
                encodeURIComponent(node.name)
        );
        return view;
    }

    private static async mapItem(tw: Workspace): Promise<vscode.TreeItem> {
        const view = new vscode.TreeItem(tw.name);

        view.id = `ws:${tw.name}`;
        view.contextValue = 'tabWorkspaceItem' + (tw.isActive ? '.active' : '');
        view.iconPath = new vscode.ThemeIcon(
            tw.isActive ? 'pass-filled' : 'circle-large-outline'
        );
        view.tooltip =
            view.label +
            ' (' +
            (tw.isActive ? 'Active' : 'Inactive - Click to open') +
            ')';

        if (!tw.isActive) {
            view.command = {
                command: 'vscode-tab-workspaces.open',
                title: 'Open Workspace',
                arguments: [tw.name],
            };
        }

        view.resourceUri = vscode.Uri.parse(
            'tabWorkspace://' + encodeURIComponent(tw.name)
        );
        return view;
    }
}
