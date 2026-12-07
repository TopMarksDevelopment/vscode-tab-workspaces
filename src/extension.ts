import * as vscode from 'vscode';
import { TabWorkspace } from './workspace/TabWorkspace';
import { registerSubscriptions } from './commands/registerSubscriptions';
import {
    GitBranchCoordinator,
    getShowBranchInTreeTitle,
} from './git/GitBranchCoordinator';

let tabWorkspaces: TabWorkspace | undefined;
let gitCoordinator: GitBranchCoordinator | undefined;

/**
 * Activation does only what needs no waiting: it loads the saved tab workspaces (checked as they
 * are read, so bad state cannot stop it) and registers the commands and view. The Git integration
 * starts afterwards and is not waited for, so a slow or disabled Git extension never holds up the
 * view; until it is ready, tab workspaces behave as with `gitBranchMode` `ignore`.
 */
export function activate(context: vscode.ExtensionContext) {
    tabWorkspaces = new TabWorkspace(context.workspaceState);
    context.subscriptions.push(tabWorkspaces);

    registerSubscriptions(context.subscriptions, tabWorkspaces);

    gitCoordinator = new GitBranchCoordinator();
    context.subscriptions.push(gitCoordinator);

    startGitIntegration(context, tabWorkspaces, gitCoordinator).catch(
        (error) => {
            console.error('Error activating Git branch integration:', error);
        }
    );
}

async function startGitIntegration(
    context: vscode.ExtensionContext,
    tw: TabWorkspace,
    gc: GitBranchCoordinator
): Promise<void> {
    await gc.activate();

    // If the user already has branchSpecific mode configured (e.g. VS Code restart), restore the
    // correct composite branch context before any events fire, so the tree shows the right data.
    await tw.initializeBranchContext(
        gc.getCompositeContext(),
        gc.getTrackedRepos()[0]
    );

    // Initialize cross-branch manager for browsing/recovery
    tw.initializeCrossBranchManager(gc);

    context.subscriptions.push(
        gc.onDidChangeBranch(async (event) => {
            try {
                await tw.handleBranchChange(event);
                updateTreeTitle(tw, gc);
                await tw.checkForOrphanedBranches();
            } catch (error) {
                console.error('Error handling a branch change:', error);
            }
        }),
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration('tabWorkspaces.showBranchInTreeTitle')) {
                updateTreeTitle(tw, gc);
            }
        })
    );

    updateTreeTitle(tw, gc);
}

function updateTreeTitle(
    tw: TabWorkspace,
    coordinator: GitBranchCoordinator
): void {
    const showBranch = getShowBranchInTreeTitle();
    const label = showBranch ? coordinator.getCompositeLabel() : undefined;

    tw.setTreeViewTitle(label ? `Tab Workspaces [${label}]` : 'Tab Workspaces');
}

export function deactivate() {
    tabWorkspaces = undefined;
    gitCoordinator = undefined;
}
