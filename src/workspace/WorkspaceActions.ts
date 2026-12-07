import * as vscode from 'vscode';
import { GroupLayout } from '../types/GroupLayout';
import { Orientation } from '../types/Orientation';
import { WorkspaceCore } from '../types/WorkspaceCore';
import { WorkspaceFile } from '../types/WorkspaceFile';
import { WorkspaceGroup } from '../types/WorkspaceGroup';
import { WorkspaceTab, isTerminalTab } from '../types/WorkspaceTab';

// VS Code: Workspace actions

/** The view type a tab of a file deleted from disk is saved with. */
export const DELETED_FILE_VIEW_TYPE = 'tw_deleted-file';

/** The scheme of the read-only page shown in place of a file deleted from disk. */
export const DELETED_FILE_SCHEME = 'tab-workspaces-deleted';

export function buildSimpleLayout(groupCount: number): GroupLayout {
    if (groupCount <= 1) {
        return { groups: [], orientation: Orientation.HORIZONTAL };
    }
    return {
        orientation: Orientation.HORIZONTAL,
        groups: Array.from({ length: groupCount }, () => ({})),
    };
}

/** The page shown for a deleted file: `uri` is the file that was deleted. */
export function deletedFileUri(uri: string): vscode.Uri {
    const original = vscode.Uri.parse(uri);

    return vscode.Uri.from({
        scheme: DELETED_FILE_SCHEME,
        path: original.path,
        query: encodeURIComponent(uri),
    });
}

/** The text of the page shown for a deleted file. */
export function deletedFileText(uri: vscode.Uri): string {
    let original = uri.path;

    try {
        const parsed = vscode.Uri.parse(decodeURIComponent(uri.query));
        original = parsed.scheme === 'file' ? parsed.fsPath : parsed.toString();
    } catch {
        // Show the path the page was opened with
    }

    return [
        'This file was deleted after it was saved in a tab workspace:',
        '',
        `    ${original}`,
        '',
        'Close this tab to remove it from the tab workspace.',
        '',
    ].join('\n');
}

/**
 * How to open a saved tab again: a terminal to create, or a VS Code command to run. `undefined`
 * when the tab cannot be opened again (a kind of tab this version does not save).
 */
export type RestoreAction =
    | { kind: 'terminal'; options: vscode.TerminalOptions }
    | { kind: 'command'; command: string; args: unknown[] };

export function restoreAction(
    file: WorkspaceFile,
    viewColumn: vscode.ViewColumn
): RestoreAction | undefined {
    const tab: WorkspaceTab = file.tab;
    const options: vscode.TextDocumentShowOptions = {
        preview: file.isPreview,
        preserveFocus: !file.isActive,
        viewColumn,
    };

    if (tab === 'TERMINAL' || isTerminalTab(tab)) {
        // The user's default shell, in the folder the terminal had: never a saved command line
        const cwd = tab === 'TERMINAL' ? undefined : tab.cwd;

        return {
            kind: 'terminal',
            options: {
                name: file.name,
                location: { viewColumn },
                ...(cwd ? { cwd } : {}),
            },
        };
    }

    if (tab.original && tab.modified) {
        // A text or notebook diff: VS Code picks the diff editor for the files
        return {
            kind: 'command',
            command: 'vscode.diff',
            args: [
                vscode.Uri.parse(tab.original),
                vscode.Uri.parse(tab.modified),
                file.name,
                options,
            ],
        };
    }

    if (!tab.uri) {
        return undefined;
    }

    if (tab.viewType === DELETED_FILE_VIEW_TYPE) {
        return {
            kind: 'command',
            command: 'vscode.open',
            args: [deletedFileUri(tab.uri), options, file.name],
        };
    }

    const editor = tab.viewType ?? tab.notebookType;

    if (editor) {
        // A custom editor or a notebook, opened with the editor it was open in
        return {
            kind: 'command',
            command: 'vscode.openWith',
            args: [vscode.Uri.parse(tab.uri), editor, options],
        };
    }

    return {
        kind: 'command',
        command: 'vscode.open',
        args: [vscode.Uri.parse(tab.uri), options, file.name],
    };
}

export async function openWorkspaceGroups(
    openingGroups: WorkspaceGroup[],
    layout?: GroupLayout
) {
    try {
        await vscode.commands.executeCommand(
            'vscode.setEditorLayout',
            layout ?? { groups: [], orientation: Orientation.HORIZONTAL }
        );
    } catch (error) {
        console.error('Error setting editor layout:', error);
    }

    // The active group opens last, so it keeps the focus
    const ordered = [...openingGroups].sort((a, b) =>
        a.isActive === b.isActive ? 0 : a.isActive ? 1 : -1
    );

    for (const group of ordered) {
        await Promise.all(
            group.files.map((file) =>
                openTab(file, group).then(undefined, (error) => {
                    console.error(`Error opening "${file.name}":`, error);
                })
            )
        );
    }
}

export async function convertCurrentTabs(): Promise<WorkspaceCore> {
    const twGroups: WorkspaceGroup[] = [];
    const terminals = [...vscode.window.terminals];

    vscode.window.tabGroups.all.forEach((group) => {
        const files: WorkspaceFile[] = [];
        group.tabs.forEach((tab) => {
            const input = convertEditorToItem(tab, terminals);

            if (input) {
                files.push(input);
            }
        });

        twGroups.push({
            isActive: group.isActive,
            viewColumn: group.viewColumn,
            files,
        });
    });

    let layout: GroupLayout | undefined;

    try {
        layout = await vscode.commands.executeCommand<GroupLayout>(
            'vscode.getEditorLayout'
        );
    } catch (error) {
        console.error('Error reading editor layout:', error);
    }

    return { groups: twGroups, layout };
}

async function openTab(file: WorkspaceFile, group: WorkspaceGroup) {
    const action = restoreAction(file, group.viewColumn);

    if (!action) {
        throw new Error('This kind of tab cannot be opened again');
    }

    if (action.kind === 'terminal') {
        vscode.window.createTerminal(action.options).show(!file.isActive);
        return;
    }

    await vscode.commands.executeCommand(action.command, ...action.args);
}

/** The folder a terminal started in, when it is one on disk. */
function terminalFolder(terminal: vscode.Terminal): string | undefined {
    const options = terminal.creationOptions as vscode.TerminalOptions;
    const cwd = 'cwd' in options ? options.cwd : undefined;

    if (typeof cwd === 'string') {
        return cwd;
    }

    return cwd instanceof vscode.Uri && cwd.scheme === 'file'
        ? cwd.fsPath
        : undefined;
}

/**
 * What is saved of a tab, or `undefined` for a kind of tab that cannot be opened again (a webview,
 * an interactive window, a chat). `terminals` is the open terminals not yet matched to a tab; the
 * one matched to a terminal tab is taken out of it.
 */
export function convertEditorToItem(
    tab: vscode.Tab,
    terminals: vscode.Terminal[]
): WorkspaceFile | undefined {
    const input = tab.input;
    let tabData: WorkspaceTab;

    if (input instanceof vscode.TabInputTerminal) {
        const index = terminals.findIndex((t) => t.name === tab.label);

        if (index === -1) {
            tabData = 'TERMINAL';
        } else {
            const [terminal] = terminals.splice(index, 1);
            const cwd = terminalFolder(terminal);

            tabData = cwd ? { name: tab.label, cwd } : { name: tab.label };
        }
    } else if (
        input instanceof vscode.TabInputTextDiff ||
        input instanceof vscode.TabInputNotebookDiff
    ) {
        // A diff whose original uses a transient scheme (`showModifications`, `showOriginal`) is
        // only registered by the Git extension while the diff is open, so it cannot be reopened
        const restorableSchemes = ['file', 'git'];
        if (!restorableSchemes.includes(input.original.scheme)) {
            return;
        }

        tabData = {
            original: input.original.toString(),
            modified: input.modified.toString(),
            ...(input instanceof vscode.TabInputNotebookDiff
                ? { notebookType: input.notebookType }
                : {}),
        };
    } else if (input instanceof vscode.TabInputText) {
        tabData = { uri: input.uri.toString() };
    } else if (input instanceof vscode.TabInputCustom) {
        tabData = { uri: input.uri.toString(), viewType: input.viewType };
    } else if (input instanceof vscode.TabInputNotebook) {
        tabData = {
            uri: input.uri.toString(),
            notebookType: input.notebookType,
        };
    } else {
        return;
    }

    return {
        name: tab.label,
        isActive: tab.isActive,
        isPreview: tab.isPreview,
        tab: tabData,
    };
}
