// Entry point: wires the store, tree view and commands together.

import * as vscode from 'vscode';
import { registerCommands } from './commands';
import { TabWorkspaceProvider } from './tabWorkspaceProvider';
import { WorkspaceStore } from './workspaceStore';

export function activate(context: vscode.ExtensionContext): void {
  const store = new WorkspaceStore(context.workspaceState);
  const provider = new TabWorkspaceProvider(store);

  const treeView = vscode.window.createTreeView('taskTabWorkspaces.list', {
    treeDataProvider: provider,
    showCollapseAll: false,
  });

  registerCommands(context, store, provider);

  context.subscriptions.push(treeView);
}

export function deactivate(): void {
  // Nothing to clean up: all disposables are tracked in context.subscriptions.
}
