// Data model + pure (vscode-free) serialization helpers.
//
// This module intentionally does NOT `import * as vscode`. It operates on the
// minimal structural shapes exposed by the Tab API, using duck-typing to detect
// the kind of each tab input. Keeping it vscode-free makes the save/serialize
// logic trivially unit-testable with plain mock objects.

/**
 * Current on-disk / on-state schema version. Bump on breaking changes.
 * v2 adds the editor grid `layout` tree and the `webview` input kind.
 */
export const SCHEMA_VERSION = 2;

/** A serialized editor tab input, discriminated by `kind`. */
export type SerializedInput =
  | { kind: 'text'; uri: string }
  | { kind: 'diff'; original: string; modified: string }
  | { kind: 'custom'; uri: string; viewType: string }
  | { kind: 'notebook'; uri: string; notebookType: string }
  | { kind: 'notebookDiff'; original: string; modified: string; notebookType: string }
  | { kind: 'webview'; viewType: string }
  | { kind: 'unsupported'; reason: string };

export interface SerializedTab {
  label: string;
  isActive: boolean;
  isPinned: boolean;
  isPreview: boolean;
  input: SerializedInput;
}

export interface SerializedGroup {
  /** 1-based view column (split). */
  viewColumn: number;
  isActive: boolean;
  tabs: SerializedTab[];
}

/**
 * The editor grid tree, mirroring the shape accepted/returned by the
 * `vscode.setEditorLayout` / `vscode.getEditorLayout` commands. A node is a leaf
 * (an editor group) unless it has nested `groups`, in which case it is a split
 * whose orientation is the flip of its parent's. `orientation`: 0 = horizontal
 * (children side-by-side / columns), 1 = vertical (children stacked / rows).
 */
export interface EditorLayoutNode {
  size?: number;
  groups?: EditorLayoutNode[];
}

export interface EditorLayout {
  orientation?: number;
  groups: EditorLayoutNode[];
}

export interface TabWorkspace {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  groups: SerializedGroup[];
  /** The 2D editor grid at save time. Absent for v1 workspaces. */
  layout?: EditorLayout;
}

/** Minimal structural view of `vscode.Uri` — only what we need to serialize. */
interface UriLike {
  toString(): string;
}

/** Minimal structural view of `vscode.Tab`. */
export interface TabLike {
  label: string;
  isActive: boolean;
  isPinned: boolean;
  isPreview: boolean;
  input: unknown;
}

/** Minimal structural view of `vscode.TabGroup`. */
export interface TabGroupLike {
  viewColumn: number;
  isActive: boolean;
  tabs: readonly TabLike[];
}

function uriString(value: unknown): string {
  return (value as UriLike).toString();
}

/**
 * Detect the kind of a tab input by structural inspection.
 *
 * The real vscode input classes carry distinctive properties:
 *   - TabInputText          -> { uri }
 *   - TabInputTextDiff      -> { original, modified }
 *   - TabInputCustom        -> { uri, viewType }
 *   - TabInputNotebook      -> { uri, notebookType }
 *   - TabInputNotebookDiff  -> { original, modified, notebookType }
 *   - TabInputWebview       -> { viewType }
 *   - TabInputTerminal      -> {}
 */
export function serializeInput(input: unknown): SerializedInput {
  if (input === null || input === undefined || typeof input !== 'object') {
    return { kind: 'unsupported', reason: 'terminal-or-unknown' };
  }

  const obj = input as Record<string, unknown>;
  const hasUri = 'uri' in obj && obj.uri != null;
  const hasOriginal = 'original' in obj && obj.original != null;
  const hasModified = 'modified' in obj && obj.modified != null;
  const notebookType = typeof obj.notebookType === 'string' ? obj.notebookType : undefined;
  const viewType = typeof obj.viewType === 'string' ? obj.viewType : undefined;

  if (hasOriginal && hasModified) {
    if (notebookType !== undefined) {
      return {
        kind: 'notebookDiff',
        original: uriString(obj.original),
        modified: uriString(obj.modified),
        notebookType,
      };
    }
    return { kind: 'diff', original: uriString(obj.original), modified: uriString(obj.modified) };
  }

  if (hasUri) {
    if (notebookType !== undefined) {
      return { kind: 'notebook', uri: uriString(obj.uri), notebookType };
    }
    if (viewType !== undefined) {
      return { kind: 'custom', uri: uriString(obj.uri), viewType };
    }
    return { kind: 'text', uri: uriString(obj.uri) };
  }

  if (viewType !== undefined) {
    return { kind: 'webview', viewType };
  }

  return { kind: 'unsupported', reason: 'terminal-or-unknown' };
}

export function serializeTab(tab: TabLike): SerializedTab {
  return {
    label: tab.label,
    isActive: tab.isActive,
    isPinned: tab.isPinned,
    isPreview: tab.isPreview,
    input: serializeInput(tab.input),
  };
}

export function serializeGroup(group: TabGroupLike): SerializedGroup {
  return {
    viewColumn: group.viewColumn,
    isActive: group.isActive,
    tabs: group.tabs.map(serializeTab),
  };
}

/** Serialize every tab group into a plain, JSON-safe layout description. */
export function serializeGroups(groups: readonly TabGroupLike[]): SerializedGroup[] {
  return groups.map(serializeGroup);
}

/** True when the tab can actually be reopened on restore. */
export function isRestorable(input: SerializedInput): boolean {
  if (input.kind === 'unsupported') {
    return false;
  }
  if (input.kind === 'webview') {
    // Only recognized previews (e.g. markdown) can be reconstructed.
    return classifyWebview(input.viewType) !== 'other';
  }
  return true;
}

/** Count the tabs across all groups that can be restored. */
export function countRestorableTabs(groups: readonly SerializedGroup[]): number {
  let total = 0;
  for (const group of groups) {
    for (const tab of group.tabs) {
      if (isRestorable(tab.input)) {
        total++;
      }
    }
  }
  return total;
}

/** All file-system URIs referenced by a workspace (for existence checks). */
export function collectUris(groups: readonly SerializedGroup[]): string[] {
  const uris = new Set<string>();
  for (const group of groups) {
    for (const tab of group.tabs) {
      const input = tab.input;
      switch (input.kind) {
        case 'text':
        case 'custom':
        case 'notebook':
          uris.add(input.uri);
          break;
        case 'diff':
        case 'notebookDiff':
          uris.add(input.original);
          uris.add(input.modified);
          break;
        case 'webview':
        case 'unsupported':
          break;
      }
    }
  }
  return [...uris];
}

// ---------------------------------------------------------------------------
// Webview (markdown preview) support
// ---------------------------------------------------------------------------

export type WebviewClass = 'markdown-builtin' | 'markdown-enhanced' | 'other';

/**
 * Classify a webview tab by its `viewType`. Markdown previews are the one class
 * we can reliably reconstruct, because we can re-run their "show preview"
 * command against the resolved source document.
 */
export function classifyWebview(viewType: string): WebviewClass {
  const v = viewType.toLowerCase();
  if (v.includes('markdown-preview-enhanced')) {
    return 'markdown-enhanced';
  }
  if (v.includes('markdown.preview') || v.includes('markdownpreview')) {
    return 'markdown-builtin';
  }
  return 'other';
}

/**
 * Webview tabs do not expose their source document, but a markdown preview's
 * tab label embeds the file name (e.g. "Preview README.md"). Extract that name
 * so it can be matched back to a real file. Returns undefined when nothing
 * file-like remains.
 */
export function markdownSourceBasenameFromLabel(label: string): string | undefined {
  let s = label.trim();
  s = s.replace(/\[[^\]]*preview[^\]]*\]/gi, ' '); // "[Preview]" style markers
  s = s.replace(/\bpreview\b/gi, ' '); // the word "Preview"
  s = s.replace(/[[\]()]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > 0 ? s : undefined;
}

/** The decoded final path segment of a URI string. */
export function uriBasename(uri: string): string {
  const withoutQuery = uri.split(/[?#]/)[0];
  const segment = withoutQuery.split('/').pop() ?? withoutQuery;
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Resolve a preview's source document by matching the file name extracted from
 * its label against a set of candidate URIs (the other tabs in the workspace).
 * Matching is case-insensitive; an exact base-name match wins, with a
 * prefix match as a fallback for truncated labels.
 */
export function resolveMarkdownSource(
  basename: string,
  candidateUris: readonly string[],
): string | undefined {
  const target = basename.toLowerCase();
  const exact = candidateUris.find((uri) => uriBasename(uri).toLowerCase() === target);
  if (exact) {
    return exact;
  }
  return candidateUris.find((uri) => {
    const base = uriBasename(uri).toLowerCase();
    return base.length > 0 && target.startsWith(base);
  });
}

// ---------------------------------------------------------------------------
// Editor grid layout
// ---------------------------------------------------------------------------

function countLeaves(nodes: readonly EditorLayoutNode[]): number {
  return nodes.reduce(
    (sum, node) => sum + (node.groups && node.groups.length > 0 ? countLeaves(node.groups) : 1),
    0,
  );
}

/** Number of leaf editor groups (splits) in a grid layout. */
export function countLayoutLeaves(layout: EditorLayout | undefined): number {
  return layout ? countLeaves(layout.groups) : 0;
}

/**
 * Normalize a grid layout so group `size`s are window-independent fractions
 * (each sibling list sums to 1). `getEditorLayout` reports pixel sizes; feeding
 * those to `setEditorLayout` on a differently sized window would skew the
 * proportions, so we convert to ratios up front.
 */
function nodeSize(node: EditorLayoutNode): number {
  return typeof node.size === 'number' && node.size > 0 ? node.size : 1;
}

function normalizeNodes(nodes: readonly EditorLayoutNode[]): EditorLayoutNode[] {
  const total = nodes.reduce((sum, node) => sum + nodeSize(node), 0);
  return nodes.map((node) => {
    const fraction = total > 0 ? nodeSize(node) / total : 1 / nodes.length;
    const out: EditorLayoutNode = { size: fraction };
    if (node.groups && node.groups.length > 0) {
      out.groups = normalizeNodes(node.groups);
    }
    return out;
  });
}

export function normalizeLayout(layout: EditorLayout): EditorLayout {
  return { orientation: layout.orientation ?? 0, groups: normalizeNodes(layout.groups) };
}
