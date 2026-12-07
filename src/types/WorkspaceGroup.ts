import * as vscode from 'vscode';
import { WorkspaceFile } from './WorkspaceFile';

export interface WorkspaceGroup {
    isActive: boolean;
    viewColumn: vscode.ViewColumn;
    files: WorkspaceFile[];
}
