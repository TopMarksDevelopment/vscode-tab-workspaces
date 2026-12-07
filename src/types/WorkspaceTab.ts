/**
 * What is saved of a tab, enough to open it again.
 *
 * - A resource: a text file (`uri`), a custom editor (`uri` and `viewType`), a notebook (`uri` and
 *   `notebookType`) or a diff (`original` and `modified`, with `notebookType` for a notebook diff).
 * - A terminal: its name and, when it had one on disk, the folder it started in. The command it
 *   was started with, its arguments and its environment are never saved, so reopening a tab
 *   workspace starts the user's default shell rather than running a command again.
 * - `'TERMINAL'`: a terminal saved by an earlier version with nothing but its name.
 */
export type WorkspaceTab = ResourceTab | TerminalTab | 'TERMINAL';

export interface ResourceTab {
    uri?: string;
    viewType?: string;
    notebookType?: string;
    original?: string;
    modified?: string;
}

export interface TerminalTab {
    name: string;
    cwd?: string;
}

export function isTerminalTab(tab: WorkspaceTab): tab is TerminalTab {
    return typeof tab === 'object' && 'name' in tab;
}
