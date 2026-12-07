/**
 * Identifies a composite branch state — the combination of all
 * tracked repositories' current branches — for scoped workspace
 * storage.
 *
 * In a single-repo workspace the label is just the branch name
 * (e.g. `main`).  In a multi-repo workspace it is a `/`-separated
 * list of branch names sorted by repository URI
 * (e.g. `feature-a/release-2`).
 */
export interface BranchContext {
    /** Deterministic storage key encoding all repo+branch pairs. */
    readonly compositeKey: string;
    /** Human-readable label (branch names joined by `/`). */
    readonly label: string;
}

// ── Composite key helpers ──────────────────────────────────────────

/** A single repo + branch pair used to build composite keys. */
export interface RepoBranch {
    readonly repoKey: string;
    readonly branch: string;
}

/**
 * Build a deterministic composite key from repo+branch pairs.
 * Entries are sorted by `repoKey` so the key is stable regardless
 * of the order repos were opened.
 *
 * The key is a JSON array of `[repoKey, branch]` tuples — fully
 * unambiguous and safe for use as a Memento key.
 */
export function buildCompositeKey(entries: readonly RepoBranch[]): string {
    const sorted = entries
        .slice()
        .sort((a, b) => a.repoKey.localeCompare(b.repoKey));
    return JSON.stringify(sorted.map((e) => [e.repoKey, e.branch]));
}

/**
 * Build a human-readable label from repo+branch pairs.
 * Single repo → `main`.  Multi-repo → `feature-a/release-2`.
 */
export function buildCompositeLabel(entries: readonly RepoBranch[]): string {
    return entries
        .slice()
        .sort((a, b) => a.repoKey.localeCompare(b.repoKey))
        .map((e) => e.branch)
        .join('/');
}

/**
 * Parse a composite key back into repo+branch pairs.
 */
export function parseCompositeKey(key: string): RepoBranch[] {
    const pairs: [string, string][] = JSON.parse(key);
    return pairs.map(([repoKey, branch]) => ({ repoKey, branch }));
}

/**
 * Create a `BranchContext` from repo+branch pairs.
 * Returns `undefined` if `entries` is empty.
 */
export function createBranchContext(
    entries: readonly RepoBranch[]
): BranchContext | undefined {
    if (entries.length === 0) {
        return undefined;
    }
    return {
        compositeKey: buildCompositeKey(entries),
        label: buildCompositeLabel(entries),
    };
}
