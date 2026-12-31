// Bridges saved workspaces to the live editor via the `vscode.window.tabGroups`
// API plus the `vscode.get/setEditorLayout` commands: capturing the current
// layout, and closing/reopening tabs (in the correct 2D grid) on restore.

import * as vscode from 'vscode';
import {
  classifyWebview,
  collectUris,
  countLayoutLeaves,
  markdownSourceBasenameFromLabel,
  normalizeLayout,
  resolveMarkdownSource,
  serializeGroups,
  type EditorLayout,
  type SerializedGroup,
  type SerializedInput,
  type SerializedTab,
} from './model';

export interface RestoreResult {
  opened: number;
  skippedMissing: string[];
  skippedUnsupported: number;
  failed: number;
}

/** Capture the current editor layout (tabs) as JSON-safe groups. */
export function captureCurrentGroups(): SerializedGroup[] {
  return serializeGroups(vscode.window.tabGroups.all);
}

/**
 * Capture the current 2D editor grid (columns and the rows nested inside them)
 * as a window-size-independent tree. Returns undefined if the command is
 * unavailable so callers can fall back to the flat, column-only restore.
 */
export async function captureLayout(): Promise<EditorLayout | undefined> {
  try {
    const layout = await vscode.commands.executeCommand<EditorLayout>('vscode.getEditorLayout');
    if (!layout || !Array.isArray(layout.groups)) {
      return undefined;
    }
    return normalizeLayout(layout);
  } catch {
    return undefined;
  }
}

/** Close every open editor tab across all groups. */
export async function closeAllTabs(): Promise<void> {
  const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
  if (tabs.length === 0) {
    return;
  }
  await vscode.window.tabGroups.close(tabs, false);
}

async function uriExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

function viewColumnFor(column: number): vscode.ViewColumn {
  // Serialized columns are 1-based and map directly onto ViewColumn.One, Two, …
  return column as vscode.ViewColumn;
}

let commandCache: Set<string> | undefined;
async function hasCommand(id: string): Promise<boolean> {
  if (!commandCache) {
    commandCache = new Set(await vscode.commands.getCommands(true));
  }
  return commandCache.has(id);
}

/** Close a text tab for `uriString` in a specific view column, if present. */
async function closeTextTabInColumn(
  viewColumn: vscode.ViewColumn,
  uriString: string,
): Promise<void> {
  const group = vscode.window.tabGroups.all.find((g) => g.viewColumn === viewColumn);
  const dup = group?.tabs.find(
    (t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === uriString,
  );
  if (dup) {
    try {
      await vscode.window.tabGroups.close(dup, false);
    } catch {
      /* best effort */
    }
  }
}

/** True if the given view column currently holds a webview (preview) tab. */
function columnHasWebview(viewColumn: vscode.ViewColumn): boolean {
  const group = vscode.window.tabGroups.all.find((g) => g.viewColumn === viewColumn);
  return group ? group.tabs.some((t) => t.input instanceof vscode.TabInputWebview) : false;
}

/**
 * Wait for a webview (preview) tab to appear in the given column. The tab model
 * updates asynchronously after the show-preview command resolves, so we poll
 * briefly rather than checking once and racing it.
 */
async function waitForWebviewInColumn(
  viewColumn: vscode.ViewColumn,
  timeoutMs = 3000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (columnHasWebview(viewColumn)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return columnHasWebview(viewColumn);
}

/** Run the best available "show preview" command for a preview's viewType. */
async function runShowPreviewCommand(viewType: string): Promise<void> {
  if (classifyWebview(viewType) === 'markdown-enhanced') {
    if (await hasCommand('markdown-preview-enhanced.openPreview')) {
      await vscode.commands.executeCommand('markdown-preview-enhanced.openPreview');
      return;
    }
    if (await hasCommand('markdown-preview-enhanced.openPreviewToTheSide')) {
      await vscode.commands.executeCommand('markdown-preview-enhanced.openPreviewToTheSide');
      return;
    }
    // Enhanced not installed here — fall back to the built-in preview.
  }
  // No-arg form acts on the active editor, so it lands in the target column.
  await vscode.commands.executeCommand('markdown.showPreview');
}

/**
 * Reopen a markdown preview in a *specific* view column.
 *
 * The built-in (and enhanced) "show preview" commands ignore an empty focused
 * group and instead open the preview next to wherever the source editor already
 * is. To force placement, we open the source document *in the target column*
 * (making it the active editor there), run the preview command against that
 * active editor, and then close the temporary source copy unless the source is
 * itself meant to live in this group. Returns true if a preview was opened.
 */
async function openMarkdownPreview(
  viewType: string,
  label: string,
  viewColumn: vscode.ViewColumn,
  candidateUris: readonly string[],
  legitTextUris: ReadonlySet<string>,
  result: RestoreResult,
): Promise<boolean> {
  const basename = markdownSourceBasenameFromLabel(label);
  const sourceUri = basename ? resolveMarkdownSource(basename, candidateUris) : undefined;
  if (!sourceUri) {
    // Can't tell which document the preview belonged to.
    result.skippedUnsupported++;
    return false;
  }

  const uri = vscode.Uri.parse(sourceUri);
  if (!(await uriExists(uri))) {
    result.skippedMissing.push(sourceUri);
    return false;
  }

  // Anchor the preview: open the source active in the target column, so the
  // no-arg preview command opens the preview in this column.
  await vscode.window.showTextDocument(uri, { viewColumn, preview: false });
  await runShowPreviewCommand(viewType);

  // Drop the temporary source copy we opened to anchor the preview — but only
  // if the source doesn't belong in this group AND the preview actually landed
  // here (guards against enhanced-preview variants that open to the side, where
  // removing the anchor would leave the column empty).
  const landed = await waitForWebviewInColumn(viewColumn);
  if (!legitTextUris.has(sourceUri) && landed) {
    await closeTextTabInColumn(viewColumn, sourceUri);
  }
  return true;
}

/**
 * Open a single serialized input in the given view column.
 * Returns true if something was opened.
 */
async function openInput(
  input: SerializedInput,
  viewColumn: vscode.ViewColumn,
  preview: boolean,
  missing: string[],
): Promise<boolean> {
  switch (input.kind) {
    case 'text': {
      const uri = vscode.Uri.parse(input.uri);
      if (!(await uriExists(uri))) {
        missing.push(input.uri);
        return false;
      }
      await vscode.window.showTextDocument(uri, { viewColumn, preview });
      return true;
    }
    case 'diff': {
      const original = vscode.Uri.parse(input.original);
      const modified = vscode.Uri.parse(input.modified);
      if (!(await uriExists(original)) || !(await uriExists(modified))) {
        missing.push(input.modified);
        return false;
      }
      await vscode.commands.executeCommand(
        'vscode.diff',
        original,
        modified,
        undefined,
        { viewColumn, preview },
      );
      return true;
    }
    case 'custom': {
      const uri = vscode.Uri.parse(input.uri);
      if (!(await uriExists(uri))) {
        missing.push(input.uri);
        return false;
      }
      await vscode.commands.executeCommand('vscode.openWith', uri, input.viewType, {
        viewColumn,
        preview,
      });
      return true;
    }
    case 'notebook': {
      const uri = vscode.Uri.parse(input.uri);
      if (!(await uriExists(uri))) {
        missing.push(input.uri);
        return false;
      }
      const doc = await vscode.workspace.openNotebookDocument(uri);
      await vscode.window.showNotebookDocument(doc, { viewColumn, preview });
      return true;
    }
    case 'notebookDiff': {
      const modified = vscode.Uri.parse(input.modified);
      if (!(await uriExists(modified))) {
        missing.push(input.modified);
        return false;
      }
      // No stable public diff command for notebooks; open the modified side.
      const doc = await vscode.workspace.openNotebookDocument(modified);
      await vscode.window.showNotebookDocument(doc, { viewColumn, preview });
      return true;
    }
    case 'webview':
    case 'unsupported':
      // Handled by the caller (webviews) or genuinely unrestorable.
      return false;
  }
}

/** Open every tab of a single group in its column, deferring the active one. */
async function restoreGroup(
  group: SerializedGroup,
  candidateUris: readonly string[],
  result: RestoreResult,
): Promise<void> {
  const viewColumn = viewColumnFor(group.viewColumn);
  let activeTab: SerializedTab | undefined;

  // Text-like documents that genuinely belong in this group, so a markdown
  // preview restore knows whether its source is a real tab here or just a
  // temporary anchor to be closed afterwards.
  const legitTextUris = new Set<string>();
  for (const tab of group.tabs) {
    const input = tab.input;
    if (input.kind === 'text' || input.kind === 'custom' || input.kind === 'notebook') {
      legitTextUris.add(input.uri);
    }
  }

  const openTab = async (tab: SerializedTab): Promise<void> => {
    if (tab.input.kind === 'webview') {
      if (classifyWebview(tab.input.viewType) === 'other') {
        result.skippedUnsupported++;
        return;
      }
      try {
        const opened = await openMarkdownPreview(
          tab.input.viewType,
          tab.label,
          viewColumn,
          candidateUris,
          legitTextUris,
          result,
        );
        if (opened) {
          result.opened++;
        }
      } catch {
        result.failed++;
      }
      return;
    }

    if (tab.input.kind === 'unsupported') {
      result.skippedUnsupported++;
      return;
    }

    try {
      const opened = await openInput(tab.input, viewColumn, tab.isPreview, result.skippedMissing);
      if (opened) {
        result.opened++;
      }
    } catch {
      result.failed++;
    }
  };

  for (const tab of group.tabs) {
    // Defer the active tab so it ends up focused last within its group.
    if (tab.isActive) {
      activeTab = tab;
      continue;
    }
    await openTab(tab);
  }

  if (activeTab) {
    await openTab(activeTab);
  }
}

/**
 * Restore a saved layout: close current tabs, rebuild the 2D editor grid, then
 * reopen saved tabs in their original groups. Missing files and unsupported
 * tabs are skipped and reported rather than aborting the whole restore.
 */
export async function restoreGroups(
  groups: readonly SerializedGroup[],
  layout?: EditorLayout,
): Promise<RestoreResult> {
  const result: RestoreResult = {
    opened: 0,
    skippedMissing: [],
    skippedUnsupported: 0,
    failed: 0,
  };

  await closeAllTabs();

  // Rebuild the exact grid first (columns + nested rows), so that opening into
  // each view column lands in the right cell. Only meaningful for real splits.
  if (layout && countLayoutLeaves(layout) > 1) {
    try {
      await vscode.commands.executeCommand('vscode.setEditorLayout', layout);
    } catch {
      // Fall back to the implicit column layout created while opening tabs.
    }
  }

  // Source documents that a markdown preview might have belonged to.
  const candidateUris = collectUris(groups);

  // Open lower view columns first so splits fill left-to-right / top-to-bottom.
  const ordered = [...groups].sort((a, b) => a.viewColumn - b.viewColumn);
  for (const group of ordered) {
    await restoreGroup(group, candidateUris, result);
  }

  return result;
}

/** URIs referenced by a workspace that no longer exist on disk. */
export async function findMissingUris(groups: readonly SerializedGroup[]): Promise<string[]> {
  const missing: string[] = [];
  await Promise.all(
    collectUris(groups).map(async (raw) => {
      if (!(await uriExists(vscode.Uri.parse(raw)))) {
        missing.push(raw);
      }
    }),
  );
  return missing;
}
