// Sidebar tree: one row per saved tab workspace.

import * as vscode from 'vscode';
import { countRestorableTabs, type TabWorkspace } from './model';
import { WorkspaceStore } from './workspaceStore';

export class WorkspaceTreeItem extends vscode.TreeItem {
  constructor(public readonly workspace: TabWorkspace) {
    super(workspace.name, vscode.TreeItemCollapsibleState.None);

    const tabCount = countRestorableTabs(workspace.groups);
    const groupCount = workspace.groups.length;
    const tabLabel = tabCount === 1 ? '1 tab' : `${tabCount} tabs`;
    const groupLabel = groupCount === 1 ? '1 group' : `${groupCount} groups`;

    this.description = `${tabLabel} · ${groupLabel}`;
    this.tooltip = new vscode.MarkdownString(
      [
        `**${workspace.name}**`,
        '',
        `- ${tabLabel} across ${groupLabel}`,
        `- Updated ${new Date(workspace.updatedAt).toLocaleString()}`,
      ].join('\n'),
    );
    this.iconPath = new vscode.ThemeIcon('window');
    this.contextValue = 'tabWorkspace';
    this.id = workspace.id;

    // Single click restores the workspace.
    this.command = {
      command: 'task-tab-workspaces.restoreWorkspace',
      title: 'Restore Workspace',
      arguments: [this],
    };
  }
}

export class TabWorkspaceProvider implements vscode.TreeDataProvider<WorkspaceTreeItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    WorkspaceTreeItem | undefined
  >();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly store: WorkspaceStore) {}

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(element: WorkspaceTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: WorkspaceTreeItem): WorkspaceTreeItem[] {
    if (element) {
      return [];
    }
    return this.store.getAll().map((workspace) => new WorkspaceTreeItem(workspace));
  }
}
