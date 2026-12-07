/**
 * How Tab Workspaces respond to Git branch switches.
 */
export type GitBranchMode = 'prompt' | 'ignore' | 'carry' | 'branchSpecific';

/**
 * When `branchSpecific`, controls per-switch behavior.
 */
export type BranchSwitchPolicy = 'ask' | 'always';

/**
 * When switching to a branch with no saved workspaces, how to bootstrap.
 */
export type NewBranchBootstrap = 'ask' | 'fresh' | 'cloneCurrent';
