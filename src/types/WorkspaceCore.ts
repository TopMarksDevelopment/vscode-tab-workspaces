import { GroupLayout } from './GroupLayout';
import { WorkspaceGroup } from './WorkspaceGroup';

export interface WorkspaceCore {
    groups: WorkspaceGroup[];
    layout?: GroupLayout;
}
