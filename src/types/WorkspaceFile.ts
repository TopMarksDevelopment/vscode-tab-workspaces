import { WorkspaceTab } from './WorkspaceTab';

export interface WorkspaceFile {
    name: string;
    isActive: boolean;
    isPreview: boolean;
    tab: WorkspaceTab;
}
