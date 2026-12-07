import * as vscode from 'vscode';
import {
    GitBranchMode,
    BranchSwitchPolicy,
    NewBranchBootstrap,
} from '../types/GitBranchMode';
import {
    BranchContext,
    RepoBranch,
    createBranchContext,
} from '../types/BranchContext';

// ── Minimal Git extension API surface ──────────────────────────────
// Mirrors the stable subset of vscode.git.d.ts we depend on so we
// don't need a build-time dependency on the Git extension typings.

interface GitExtension {
    getAPI(version: 1): GitAPI;
}

interface GitAPI {
    repositories: GitRepository[];
    onDidOpenRepository: vscode.Event<GitRepository>;
    onDidCloseRepository: vscode.Event<GitRepository>;
}

interface GitRepository {
    rootUri: vscode.Uri;
    state: GitRepositoryState;
}

interface GitRepositoryState {
    HEAD: GitBranchRef | undefined;
    onDidChange: vscode.Event<void>;
}

interface GitBranchRef {
    name?: string;
    commit?: string;
    type?: number; // 0 = Head, 1 = RemoteHead, 2 = Tag
}

// ── Events emitted by the coordinator ──────────────────────────────

export interface BranchChangeEvent {
    /** The repository whose branch actually changed (for settings scope). */
    repoUri: vscode.Uri;
    /** Composite key BEFORE the branch change. */
    previousCompositeKey: string | undefined;
    /** Composite key AFTER the branch change. */
    currentCompositeKey: string | undefined;
    /** Human-readable label for the previous composite. */
    previousLabel: string | undefined;
    /** Human-readable label for the current composite. */
    currentLabel: string | undefined;
}

// ── Settings helpers ───────────────────────────────────────────────
// A workspace's settings file can hold any value. One that is not among a setting's documented
// values is treated as the setting's default, never as some other mode.

function getChoice<T extends string>(
    key: string,
    allowed: readonly T[],
    fallback: T,
    scope?: vscode.Uri
): T {
    const value = vscode.workspace
        .getConfiguration('tabWorkspaces', scope)
        .get<unknown>(key);

    return allowed.includes(value as T) ? (value as T) : fallback;
}

export function getGitBranchMode(scope?: vscode.Uri): GitBranchMode {
    return getChoice<GitBranchMode>(
        'gitBranchMode',
        ['prompt', 'ignore', 'carry', 'branchSpecific'],
        'prompt',
        scope
    );
}

export function getBranchSwitchPolicy(scope?: vscode.Uri): BranchSwitchPolicy {
    return getChoice<BranchSwitchPolicy>(
        'branchSwitchPolicy',
        ['ask', 'always'],
        'always',
        scope
    );
}

export function getNewBranchBootstrap(scope?: vscode.Uri): NewBranchBootstrap {
    return getChoice<NewBranchBootstrap>(
        'newBranchBootstrap',
        ['ask', 'fresh', 'cloneCurrent'],
        'ask',
        scope
    );
}

export function getShowBranchInTreeTitle(scope?: vscode.Uri): boolean {
    return (
        vscode.workspace
            .getConfiguration('tabWorkspaces', scope)
            .get<unknown>('showBranchInTreeTitle') === true
    );
}

// ── Coordinator ────────────────────────────────────────────────────

/**
 * Watches all Git repositories in the workspace and emits normalised
 * composite branch-change events.  All repositories are tracked
 * together — the composite key represents the combined branch state
 * of every repo, so tab workspaces span all repos correctly.
 */
export class GitBranchCoordinator implements vscode.Disposable {
    private readonly _disposables: vscode.Disposable[] = [];
    /** rootUri.toString() → last known branch name */
    private readonly _previousBranches = new Map<string, string | undefined>();
    /** rootUri.toString() → per-repo onDidChange disposable */
    private readonly _repoDisposables = new Map<string, vscode.Disposable>();
    /**
     * Repos whose HEAD was `undefined` when we started watching.
     * The first time HEAD becomes defined we treat it as the initial
     * seed (not a real branch switch) so users aren't prompted on
     * workspace open.
     */
    private readonly _initializing = new Set<string>();

    private readonly _onDidChangeBranch =
        new vscode.EventEmitter<BranchChangeEvent>();
    readonly onDidChangeBranch: vscode.Event<BranchChangeEvent> =
        this._onDidChangeBranch.event;

    private _gitApi: GitAPI | undefined;

    /**
     * Try to acquire the Git extension and start watching repos.
     * Safe to call even when Git is not installed — it will no-op.
     */
    async activate(): Promise<void> {
        const gitExtension =
            vscode.extensions.getExtension<GitExtension>('vscode.git');

        if (!gitExtension) {
            return;
        }

        if (!gitExtension.isActive) {
            try {
                await gitExtension.activate();
            } catch {
                return;
            }
        }

        // `getAPI` throws when Git is turned off (`git.enabled`)
        try {
            this._gitApi = gitExtension.exports.getAPI(1);
        } catch {
            return;
        }

        // Watch existing repositories
        for (const repo of this._gitApi.repositories) {
            this.watchRepository(repo);
        }

        // Watch repos opened/closed later
        this._disposables.push(
            this._gitApi.onDidOpenRepository((repo) => {
                this.watchRepository(repo);
            })
        );
        this._disposables.push(
            this._gitApi.onDidCloseRepository((repo) => {
                this.unwatchRepository(repo);
            })
        );
    }

    /**
     * Returns the current branch name for a repository root URI,
     * or `undefined` if not tracked / detached HEAD.
     */
    getCurrentBranch(repoUri: vscode.Uri): string | undefined {
        return this._previousBranches.get(repoUri.toString());
    }

    /**
     * Returns all tracked repository root URIs.
     */
    getTrackedRepos(): vscode.Uri[] {
        if (!this._gitApi) {
            return [];
        }
        return this._gitApi.repositories.map((r) => r.rootUri);
    }

    /**
     * Returns the composite `BranchContext` representing the combined
     * branch state of all tracked repos.  Repos with unknown HEAD
     * are excluded.  Returns `undefined` if no repos have a known
     * branch.
     */
    getCompositeContext(): BranchContext | undefined {
        return this.computeCompositeContext();
    }

    /**
     * Returns the composite label (e.g. `main` or `feat-a/release-2`)
     * for the current combined branch state, suitable for tree-title
     * display.
     */
    getCompositeLabel(): string | undefined {
        return this.computeCompositeContext()?.label;
    }

    // ── private helpers ────────────────────────────────────────────

    private watchRepository(repo: GitRepository): void {
        const key = repo.rootUri.toString();

        // Seed the previous-branch cache with the current HEAD.
        // If HEAD is undefined (git extension still loading) mark
        // the repo as initializing so the first resolution is
        // treated as a seed, not a branch switch.
        const initialHead = repo.state.HEAD?.name;
        this._previousBranches.set(key, initialHead);

        if (initialHead === undefined) {
            this._initializing.add(key);
        }

        const disposable = repo.state.onDidChange(() => {
            const currentBranch = repo.state.HEAD?.name;
            const previousBranch = this._previousBranches.get(key);

            if (currentBranch !== previousBranch) {
                // Compute PREVIOUS composite before updating the map
                const prevContext = this.computeCompositeContext();

                this._previousBranches.set(key, currentBranch);

                // When a repo was initializing and HEAD is resolved
                // for the first time, treat it as the initial seed
                // rather than a user-initiated branch switch.
                if (this._initializing.has(key)) {
                    this._initializing.delete(key);
                    return;
                }

                // Compute CURRENT composite after updating the map
                const currContext = this.computeCompositeContext();

                this._onDidChangeBranch.fire({
                    repoUri: repo.rootUri,
                    previousCompositeKey: prevContext?.compositeKey,
                    currentCompositeKey: currContext?.compositeKey,
                    previousLabel: prevContext?.label,
                    currentLabel: currContext?.label,
                });
            }
        });

        this._repoDisposables.set(key, disposable);
    }

    /**
     * Compute the composite `BranchContext` from the current state
     * of all tracked repos.  Repos with `undefined` HEAD are skipped.
     */
    private computeCompositeContext(): BranchContext | undefined {
        const entries: RepoBranch[] = [];
        for (const [repoKey, branch] of this._previousBranches) {
            if (branch !== undefined) {
                entries.push({ repoKey, branch });
            }
        }
        return createBranchContext(entries);
    }

    private unwatchRepository(repo: GitRepository): void {
        const key = repo.rootUri.toString();
        this._repoDisposables.get(key)?.dispose();
        this._repoDisposables.delete(key);
        this._previousBranches.delete(key);
        this._initializing.delete(key);
    }

    dispose(): void {
        for (const d of this._repoDisposables.values()) {
            d.dispose();
        }
        this._repoDisposables.clear();

        for (const d of this._disposables) {
            d.dispose();
        }
        this._disposables.length = 0;

        this._onDidChangeBranch.dispose();
    }
}
