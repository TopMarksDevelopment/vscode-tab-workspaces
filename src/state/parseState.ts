import { GroupLayout } from '../types/GroupLayout';
import { Layout } from '../types/Layout';
import { Orientation } from '../types/Orientation';
import { Workspace } from '../types/Workspace';
import { WorkspaceCore } from '../types/WorkspaceCore';
import { WorkspaceFile } from '../types/WorkspaceFile';
import { WorkspaceGroup } from '../types/WorkspaceGroup';
import { ResourceTab, WorkspaceTab } from '../types/WorkspaceTab';

// Saved state is read back on every start, and may have been written by an older version or be
// damaged. Nothing read from it is trusted: each reader below returns a fresh, well-formed value
// and drops what it cannot use, so a bad entry costs that entry and never the extension's start.

/** The deepest editor layout kept; VS Code's own grid is far shallower. */
const MAX_LAYOUT_DEPTH = 16;

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}

function parseLayoutNode(value: unknown, depth: number): Layout | undefined {
    if (!isObject(value) || depth > MAX_LAYOUT_DEPTH) {
        return undefined;
    }

    const node: Layout = {};

    if (typeof value.size === 'number' && Number.isFinite(value.size)) {
        node.size = value.size;
    }
    if (value.groups !== undefined && !Array.isArray(value.groups)) {
        return undefined;
    }
    if (Array.isArray(value.groups)) {
        const groups = value.groups
            .map((child) => parseLayoutNode(child, depth + 1))
            .filter((child): child is Layout => child !== undefined);

        if (groups.length !== value.groups.length) {
            return undefined;
        }
        node.groups = groups;
    }

    return node;
}

export function parseLayout(value: unknown): GroupLayout | undefined {
    if (
        !isObject(value) ||
        (value.orientation !== Orientation.HORIZONTAL &&
            value.orientation !== Orientation.VERTICAL) ||
        !Array.isArray(value.groups)
    ) {
        return undefined;
    }

    const root = parseLayoutNode({ groups: value.groups }, 0);

    return root?.groups
        ? { orientation: value.orientation, groups: root.groups }
        : undefined;
}

function parseTab(value: unknown): WorkspaceTab | undefined {
    if (value === 'TERMINAL') {
        return value;
    }
    if (!isObject(value)) {
        return undefined;
    }

    // A terminal, including one saved by a version that kept its whole launch configuration: only
    // its name and a folder on disk are kept
    if (typeof value.name === 'string' || 'shellPath' in value) {
        const name = optionalString(value.name);

        if (!name) {
            return 'TERMINAL';
        }

        const cwd = optionalString(value.cwd);

        return cwd ? { name, cwd } : { name };
    }

    const tab: ResourceTab = {};

    for (const key of [
        'uri',
        'viewType',
        'notebookType',
        'original',
        'modified',
    ] as const) {
        const field = optionalString(value[key]);

        if (field) {
            tab[key] = field;
        }
    }

    return tab.uri || (tab.original && tab.modified) ? tab : undefined;
}

function parseFile(value: unknown): WorkspaceFile | undefined {
    if (!isObject(value) || typeof value.name !== 'string') {
        return undefined;
    }

    const tab = parseTab(value.tab);

    return tab
        ? {
              name: value.name,
              isActive: value.isActive === true,
              isPreview: value.isPreview === true,
              tab,
          }
        : undefined;
}

function parseGroup(value: unknown): WorkspaceGroup | undefined {
    if (
        !isObject(value) ||
        !Number.isSafeInteger(value.viewColumn) ||
        (value.viewColumn as number) < 1
    ) {
        return undefined;
    }

    return {
        isActive: value.isActive === true,
        viewColumn: value.viewColumn as number,
        files: Array.isArray(value.files)
            ? value.files
                  .map(parseFile)
                  .filter((file): file is WorkspaceFile => file !== undefined)
            : [],
    };
}

function parseGroups(value: unknown): WorkspaceGroup[] {
    return Array.isArray(value)
        ? value
              .map(parseGroup)
              .filter((group): group is WorkspaceGroup => group !== undefined)
        : [];
}

/** A saved tab layout with no name: the tabs that were open before a tab workspace was opened. */
export function parseWorkspaceCore(value: unknown): WorkspaceCore | undefined {
    if (!isObject(value)) {
        return undefined;
    }

    const groups = parseGroups(value.groups);

    return groups.length > 0
        ? { groups, layout: parseLayout(value.layout) }
        : undefined;
}

/**
 * The saved tab workspaces. An entry with no usable name, or a name an earlier entry already has,
 * is dropped; an entry whose id is missing or repeated is given a new one.
 */
export function parseWorkspaces(value: unknown): Workspace[] {
    if (!Array.isArray(value)) {
        return [];
    }

    const names = new Set<string>();
    const ids = new Set<number>();
    const kept: { entry: Record<string, unknown>; id?: number }[] = [];

    for (const entry of value) {
        if (
            !isObject(entry) ||
            typeof entry.name !== 'string' ||
            entry.name.trim() === '' ||
            names.has(entry.name)
        ) {
            continue;
        }

        names.add(entry.name);

        const id =
            Number.isSafeInteger(entry.id) &&
            (entry.id as number) > 0 &&
            !ids.has(entry.id as number)
                ? (entry.id as number)
                : undefined;

        if (id !== undefined) {
            ids.add(id);
        }
        kept.push({ entry, id });
    }

    let nextId = [...ids].reduce((max, id) => Math.max(max, id), 0) + 1;

    return kept.map(({ entry, id }) => ({
        id: id ?? nextId++,
        name: entry.name as string,
        groups: parseGroups(entry.groups),
        layout: parseLayout(entry.layout),
    }));
}

export function parseName(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The composite keys of the branch combinations that have saved state. */
export function parseBranchIndex(value: unknown): string[] {
    return Array.isArray(value)
        ? [
              ...new Set(
                  value.filter(
                      (key): key is string =>
                          typeof key === 'string' && key !== ''
                  )
              ),
          ]
        : [];
}
