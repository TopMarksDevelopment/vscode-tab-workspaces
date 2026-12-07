import * as vscode from 'vscode';
import {
    BranchContext,
    buildCompositeLabel,
    parseCompositeKey,
} from '../types/BranchContext';
import { WorkspaceCore } from '../types/WorkspaceCore';
import { Workspace } from '../types/Workspace';
import {
    parseBranchIndex,
    parseName,
    parseWorkspaceCore,
    parseWorkspaces,
} from './parseState';

/**
 * Where saved state is read and written: the global (branch-agnostic) namespace when `undefined`,
 * otherwise the namespace of one branch combination.
 */
type Namespace = BranchContext | undefined;

/**
 * Reads and writes the extension's workspace state.
 *
 * Every value read is checked (`parseState.ts`), so damaged or old state never reaches the rest of
 * the extension. Methods that act on another branch combination take it as an argument rather than
 * switching the current one for a while: a write that interleaves with them (a tab change saved
 * while a prompt is open) still lands in the namespace it was meant for.
 */
export class VsCodeStateManager {
    private readonly WORKSPACE_ITEMS_KEY = 'tabWorkspaceItems';
    private readonly WORKSPACE_ORIGINAL_ITEMS_KEY = 'tabWorkspaceOriginalItems';
    private readonly WORKSPACE_OPEN_KEY = 'tabWorkspaceOpenItem';
    private readonly BRANCH_INDEX_KEY = 'tabWorkspaceBranchIndex';
    private _state: vscode.Memento;

    /** The namespace the plain getters and setters use. */
    private _branchContext: Namespace;

    constructor(state: vscode.Memento) {
        this._state = state;
    }

    // ── Branch context ─────────────────────────────────────────────

    /**
     * Enable branch-scoped storage. Pass `undefined` to revert to the global (branch-agnostic)
     * namespace.
     */
    setBranchContext(context: Namespace): void {
        this._branchContext = context;
    }

    getBranchContext(): Namespace {
        return this._branchContext;
    }

    // ── Key helpers ────────────────────────────────────────────────

    /**
     * Prefix `base` with the composite key of a branch namespace. The `branch::` prefix keeps
     * branch-scoped keys apart from the global ones.
     */
    private key(base: string, namespace: Namespace): string {
        return namespace ? `branch::${namespace.compositeKey}::${base}` : base;
    }

    /** A value from state, or `undefined` if it cannot be read. */
    private read(key: string): unknown {
        try {
            return this._state.get<unknown>(key);
        } catch (error) {
            console.error(`Tab Workspaces could not read ${key}:`, error);
            return undefined;
        }
    }

    // ── Reads and writes in a given namespace ──────────────────────

    getItemsIn(namespace: Namespace): Workspace[] {
        return parseWorkspaces(
            this.read(this.key(this.WORKSPACE_ITEMS_KEY, namespace))
        );
    }

    async updateItemsIn(namespace: Namespace, items: Workspace[]) {
        await this._state.update(
            this.key(this.WORKSPACE_ITEMS_KEY, namespace),
            items.length > 0 ? items : undefined
        );
    }

    getOriginalIn(namespace: Namespace): WorkspaceCore | undefined {
        return parseWorkspaceCore(
            this.read(this.key(this.WORKSPACE_ORIGINAL_ITEMS_KEY, namespace))
        );
    }

    async updateOriginalIn(namespace: Namespace, workspace?: WorkspaceCore) {
        await this._state.update(
            this.key(this.WORKSPACE_ORIGINAL_ITEMS_KEY, namespace),
            workspace && workspace.groups.length > 0 ? workspace : undefined
        );
    }

    getActiveNameIn(namespace: Namespace): string | undefined {
        return parseName(
            this.read(this.key(this.WORKSPACE_OPEN_KEY, namespace))
        );
    }

    async updateActiveNameIn(namespace: Namespace, name: string | undefined) {
        await this._state.update(
            this.key(this.WORKSPACE_OPEN_KEY, namespace),
            name
        );
    }

    // ── Reads and writes in the current namespace ──────────────────

    getTabWorkspaceItems(): Workspace[] | undefined {
        const items = this.getItemsIn(this._branchContext);

        return items.length > 0 ? items : undefined;
    }

    async updateTabWorkspaces(items: Workspace[]) {
        await this.updateItemsIn(this._branchContext, items);
    }

    getTabWorkspaceOriginalItems(): WorkspaceCore | undefined {
        return this.getOriginalIn(this._branchContext);
    }

    async updateTabWorkspaceOriginal(workspace?: WorkspaceCore) {
        await this.updateOriginalIn(this._branchContext, workspace);
    }

    getActiveTabWorkspaceName(): string | undefined {
        return this.getActiveNameIn(this._branchContext);
    }

    async updateActiveTabWorkspaceName(name: string | undefined) {
        await this.updateActiveNameIn(this._branchContext, name);
    }

    // ── Branch index ───────────────────────────────────────────────
    // The composite keys that have saved state, so we know which branch combinations already have
    // tab workspaces.

    getBranchIndex(): string[] {
        return parseBranchIndex(this.read(this.BRANCH_INDEX_KEY));
    }

    async addToBranchIndex(compositeKey: string): Promise<void> {
        const index = this.getBranchIndex();
        if (!index.includes(compositeKey)) {
            index.push(compositeKey);
            await this._state.update(this.BRANCH_INDEX_KEY, index);
        }
    }

    hasBranchState(compositeKey: string): boolean {
        return this.getBranchIndex().includes(compositeKey);
    }

    /**
     * Remove a composite key entry from the branch index.
     */
    async removeFromBranchIndex(compositeKey: string): Promise<void> {
        const index = this.getBranchIndex().filter((e) => e !== compositeKey);
        await this._state.update(
            this.BRANCH_INDEX_KEY,
            index.length > 0 ? index : undefined
        );
    }

    // ── Migration helper ───────────────────────────────────────────
    // When a user enables branch-specific mode for the first time, the global tab workspaces are
    // copied into the branch namespace so nothing is lost.

    async migrateGlobalToBranch(target: BranchContext): Promise<void> {
        const items = this.getItemsIn(undefined);
        const original = this.getOriginalIn(undefined);
        const active = this.getActiveNameIn(undefined);

        if (items.length > 0) {
            await this.updateItemsIn(target, items);
        }
        if (original) {
            await this.updateOriginalIn(target, original);
        }
        if (active) {
            await this.updateActiveNameIn(target, active);
        }
        await this.addToBranchIndex(target.compositeKey);
    }

    // ── Cross-branch utilities ─────────────────────────────────────

    /**
     * Parse the branch index into structured `BranchContext` objects. Each entry in the index is a
     * composite key (JSON array of `[repoKey, branch]` tuples); one that cannot be parsed is left
     * out.
     */
    getAllBranchContexts(): BranchContext[] {
        return this.getBranchIndex()
            .map((compositeKey) => {
                try {
                    const entries = parseCompositeKey(compositeKey);
                    return {
                        compositeKey,
                        label: buildCompositeLabel(entries),
                    } as BranchContext;
                } catch {
                    return undefined;
                }
            })
            .filter((ctx): ctx is BranchContext => ctx !== undefined);
    }

    /**
     * Return stored workspace items for an arbitrary branch context.
     */
    getWorkspacesForBranch(ctx: BranchContext): Workspace[] {
        return this.getItemsIn(ctx);
    }

    /**
     * Delete all workspace data for a specific branch context and remove it from the branch index.
     */
    async deleteBranchState(ctx: BranchContext): Promise<void> {
        await this.updateItemsIn(ctx, []);
        await this.updateOriginalIn(ctx, undefined);
        await this.updateActiveNameIn(ctx, undefined);
        await this.removeFromBranchIndex(ctx.compositeKey);
    }

    /**
     * Delete specific workspaces from a branch context. If the branch has no remaining workspaces
     * the entry is removed from the index.
     */
    async deleteWorkspacesFromBranch(
        ctx: BranchContext,
        names: string[]
    ): Promise<void> {
        const remaining = this.getItemsIn(ctx).filter(
            (ws) => !names.includes(ws.name)
        );
        await this.updateItemsIn(ctx, remaining);

        // Clean up active workspace name if it was deleted
        const activeName = this.getActiveNameIn(ctx);
        if (activeName && names.includes(activeName)) {
            await this.updateActiveNameIn(ctx, undefined);
        }

        if (remaining.length === 0) {
            await this.removeFromBranchIndex(ctx.compositeKey);
        }
    }

    /**
     * Copy workspaces from one branch context into another, appending to any existing workspaces
     * on the target.
     */
    async copyWorkspacesToBranch(
        from: BranchContext,
        to: BranchContext,
        names?: string[]
    ): Promise<void> {
        const source = this.getItemsIn(from);
        const toCopy = names
            ? source.filter((ws) => names.includes(ws.name))
            : source;

        if (toCopy.length === 0) {
            return;
        }

        const existing = this.getItemsIn(to);
        const existingNames = new Set(existing.map((ws) => ws.name));
        let nextId = existing.reduce((max, ws) => Math.max(max, ws.id), 0) + 1;

        // Avoid name collisions
        const merged = [...existing];
        for (const ws of toCopy) {
            let finalName = ws.name;
            if (existingNames.has(finalName)) {
                let suffix = 2;
                while (existingNames.has(`${ws.name} (${suffix})`)) {
                    suffix++;
                }
                finalName = `${ws.name} (${suffix})`;
            }
            merged.push({ ...ws, id: nextId++, name: finalName });
            existingNames.add(finalName);
        }

        await this.updateItemsIn(to, merged);
        await this.addToBranchIndex(to.compositeKey);
    }

    /**
     * Move workspaces from one branch context to another (copy + delete).
     */
    async moveWorkspacesToBranch(
        from: BranchContext,
        to: BranchContext,
        names?: string[]
    ): Promise<void> {
        const toDelete = names ?? this.getItemsIn(from).map((ws) => ws.name);

        await this.copyWorkspacesToBranch(from, to, names);
        await this.deleteWorkspacesFromBranch(from, toDelete);
    }
}
