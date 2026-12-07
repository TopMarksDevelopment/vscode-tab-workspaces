import { WorkspaceCore } from './WorkspaceCore';

export interface Workspace extends WorkspaceCore {
    readonly id: number;
    name: string;
    isActive?: boolean;
}
