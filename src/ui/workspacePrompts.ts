import * as vscode from 'vscode';
import { TabWorkspace } from '../workspace/TabWorkspace';

export async function promptForWorkspaceName(
    tw: TabWorkspace
): Promise<string | undefined> {
    return vscode.window.showInputBox({
        prompt: 'Enter a name for your new workspace',
        validateInput: (input) => {
            if (!input) {
                return 'Workspace name cannot be empty';
            }
            if (!tw.nameIsValid(input)) {
                return 'Workspace name is already in use';
            }
            return null;
        },
    });
}

export async function promptForWorkspaceTarget(
    tw: TabWorkspace,
    matchesActiveStateOf: boolean | null
): Promise<{ name: string; isNew: boolean } | undefined> {
    const stats = tw.getTabWorkspaceStats();

    if (stats.count > (stats.hasActiveWorkspace ? 1 : 0)) {
        const choice = await tw.showQuickPick(matchesActiveStateOf, true);

        if (!choice) {
            return;
        }

        if (choice !== 'Create New Workspace') {
            return { name: choice, isNew: false };
        }
    }

    const name = await promptForWorkspaceName(tw);
    if (!name) {
        return;
    }

    return { name, isNew: true };
}

export async function promptOpenNow(): Promise<boolean> {
    const open = await vscode.window.showQuickPick(['Yes', 'No'], {
        placeHolder: 'Do you want to open the workspace now?',
    });

    return open === 'Yes';
}

export async function promptForWorkspaceGroup(
    workspaceName: string,
    groups: { viewColumn: vscode.ViewColumn; files: { name: string }[] }[]
): Promise<number | undefined> {
    const items = groups.map((group, index) => {
        const count = group.files.length;
        return {
            label: `Group ${index + 1}`,
            description: `Column ${group.viewColumn}`,
            detail: `${count} tab${count === 1 ? '' : 's'} in ${workspaceName}`,
        };
    });

    const picked = await vscode.window.showQuickPick(items, {
        placeHolder: 'Select the workspace group to add tabs to',
    });

    if (!picked) {
        return;
    }

    return items.findIndex((item) => item.label === picked.label);
}
