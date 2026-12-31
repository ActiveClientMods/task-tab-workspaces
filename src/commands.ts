// Command handlers wiring the UI to the store and the live Tab API.

import * as vscode from 'vscode';
import { countRestorableTabs, type TabWorkspace } from './model';
import {
  captureCurrentGroups,
  captureLayout,
  findMissingUris,
  restoreGroups,
  type RestoreResult,
} from './tabManager';
import { TabWorkspaceProvider, WorkspaceTreeItem } from './tabWorkspaceProvider';
import { WorkspaceStore } from './workspaceStore';

/** Resolve the workspace an inline/context command was invoked on. */
function resolveWorkspace(
  store: WorkspaceStore,
  arg: WorkspaceTreeItem | TabWorkspace | undefined,
): TabWorkspace | undefined {
  if (!arg) {
    return undefined;
  }
  if (arg instanceof WorkspaceTreeItem) {
    return store.get(arg.workspace.id);
  }
  if ('id' in arg) {
    return store.get(arg.id);
  }
  return undefined;
}

/** Prompt for a workspace name, validating uniqueness and non-emptiness. */
async function promptForName(
  store: WorkspaceStore,
  opts: { title: string; value?: string; exceptId?: string },
): Promise<string | undefined> {
  const name = await vscode.window.showInputBox({
    title: opts.title,
    prompt: 'Enter a name for this tab workspace',
    value: opts.value,
    placeHolder: 'e.g. Feature: Auth, Bug #1234, Docs review',
    validateInput: (raw) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        return 'Name cannot be empty.';
      }
      if (trimmed.length > 80) {
        return 'Name is too long (max 80 characters).';
      }
      if (store.hasName(trimmed, opts.exceptId)) {
        return `A workspace named "${trimmed}" already exists.`;
      }
      return undefined;
    },
  });
  return name?.trim();
}

function summarizeRestore(result: RestoreResult): string {
  const parts = [`Opened ${result.opened} tab${result.opened === 1 ? '' : 's'}`];
  if (result.skippedMissing.length > 0) {
    parts.push(`${result.skippedMissing.length} missing`);
  }
  if (result.skippedUnsupported > 0) {
    parts.push(`${result.skippedUnsupported} unsupported`);
  }
  if (result.failed > 0) {
    parts.push(`${result.failed} failed`);
  }
  return parts.join(' · ');
}

export function registerCommands(
  context: vscode.ExtensionContext,
  store: WorkspaceStore,
  provider: TabWorkspaceProvider,
): void {
  const saveWorkspace = async (): Promise<void> => {
    const groups = captureCurrentGroups();
    const restorable = countRestorableTabs(groups);
    if (restorable === 0) {
      vscode.window.showWarningMessage(
        'No restorable tabs are open. Open some files before saving a workspace.',
      );
      return;
    }

    const name = await promptForName(store, { title: 'Save Current Tabs as New Workspace' });
    if (!name) {
      return;
    }

    const layout = await captureLayout();
    const workspace = await store.create(name, groups, layout);
    provider.refresh();
    vscode.window.showInformationMessage(
      `Saved "${workspace.name}" (${restorable} tab${restorable === 1 ? '' : 's'}).`,
    );
  };

  const restoreWorkspace = async (
    arg?: WorkspaceTreeItem | TabWorkspace,
  ): Promise<void> => {
    const workspace = resolveWorkspace(store, arg);
    if (!workspace) {
      vscode.window.showErrorMessage('That tab workspace no longer exists.');
      provider.refresh();
      return;
    }

    const missing = await findMissingUris(workspace.groups);
    if (missing.length > 0) {
      const proceed = await vscode.window.showWarningMessage(
        `${missing.length} file${missing.length === 1 ? '' : 's'} in "${workspace.name}" no longer exist and will be skipped.`,
        { modal: true },
        'Restore Anyway',
      );
      if (proceed !== 'Restore Anyway') {
        return;
      }
    }

    const result = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `Restoring "${workspace.name}"…` },
      () => restoreGroups(workspace.groups, workspace.layout),
    );

    const summary = summarizeRestore(result);
    if (result.skippedMissing.length > 0 || result.failed > 0) {
      vscode.window.showWarningMessage(`Restored "${workspace.name}". ${summary}.`);
    } else {
      vscode.window.showInformationMessage(`Restored "${workspace.name}". ${summary}.`);
    }
  };

  const updateWorkspace = async (arg?: WorkspaceTreeItem | TabWorkspace): Promise<void> => {
    const workspace = resolveWorkspace(store, arg);
    if (!workspace) {
      vscode.window.showErrorMessage('That tab workspace no longer exists.');
      provider.refresh();
      return;
    }

    const groups = captureCurrentGroups();
    const restorable = countRestorableTabs(groups);
    if (restorable === 0) {
      vscode.window.showWarningMessage('No restorable tabs are open to update the workspace with.');
      return;
    }

    const confirm = await vscode.window.showWarningMessage(
      `Overwrite "${workspace.name}" with the ${restorable} currently open tab${restorable === 1 ? '' : 's'}?`,
      { modal: true },
      'Update',
    );
    if (confirm !== 'Update') {
      return;
    }

    const layout = await captureLayout();
    await store.updateGroups(workspace.id, groups, layout);
    provider.refresh();
    vscode.window.showInformationMessage(`Updated "${workspace.name}".`);
  };

  const renameWorkspace = async (arg?: WorkspaceTreeItem | TabWorkspace): Promise<void> => {
    const workspace = resolveWorkspace(store, arg);
    if (!workspace) {
      vscode.window.showErrorMessage('That tab workspace no longer exists.');
      provider.refresh();
      return;
    }

    const name = await promptForName(store, {
      title: 'Rename Workspace',
      value: workspace.name,
      exceptId: workspace.id,
    });
    if (!name || name === workspace.name) {
      return;
    }

    await store.rename(workspace.id, name);
    provider.refresh();
  };

  const deleteWorkspace = async (arg?: WorkspaceTreeItem | TabWorkspace): Promise<void> => {
    const workspace = resolveWorkspace(store, arg);
    if (!workspace) {
      provider.refresh();
      return;
    }

    const confirm = await vscode.window.showWarningMessage(
      `Delete tab workspace "${workspace.name}"? This cannot be undone.`,
      { modal: true },
      'Delete',
    );
    if (confirm !== 'Delete') {
      return;
    }

    await store.delete(workspace.id);
    provider.refresh();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('task-tab-workspaces.saveWorkspace', saveWorkspace),
    vscode.commands.registerCommand('task-tab-workspaces.restoreWorkspace', restoreWorkspace),
    vscode.commands.registerCommand('task-tab-workspaces.updateWorkspace', updateWorkspace),
    vscode.commands.registerCommand('task-tab-workspaces.renameWorkspace', renameWorkspace),
    vscode.commands.registerCommand('task-tab-workspaces.deleteWorkspace', deleteWorkspace),
    vscode.commands.registerCommand('task-tab-workspaces.refresh', () => provider.refresh()),
  );
}
