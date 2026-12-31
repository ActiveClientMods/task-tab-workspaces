import * as assert from 'assert';
import {
  classifyWebview,
  collectUris,
  countLayoutLeaves,
  countRestorableTabs,
  isRestorable,
  markdownSourceBasenameFromLabel,
  normalizeLayout,
  resolveMarkdownSource,
  serializeGroups,
  serializeInput,
  uriBasename,
  type EditorLayout,
  type TabGroupLike,
  type TabLike,
} from '../model';

// A stand-in for vscode.Uri: only `toString()` is used by serialization.
function uri(value: string): { toString(): string } {
  return { toString: () => value };
}

function tab(input: unknown, overrides: Partial<TabLike> = {}): TabLike {
  return {
    label: 'tab',
    isActive: false,
    isPinned: false,
    isPreview: false,
    input,
    ...overrides,
  };
}

suite('model.serializeInput (Tab API mocking)', () => {
  test('text input', () => {
    assert.deepStrictEqual(serializeInput({ uri: uri('file:///a.ts') }), {
      kind: 'text',
      uri: 'file:///a.ts',
    });
  });

  test('diff input', () => {
    assert.deepStrictEqual(
      serializeInput({ original: uri('file:///a.ts'), modified: uri('file:///b.ts') }),
      { kind: 'diff', original: 'file:///a.ts', modified: 'file:///b.ts' },
    );
  });

  test('custom editor input', () => {
    assert.deepStrictEqual(
      serializeInput({ uri: uri('file:///img.png'), viewType: 'imagePreview.previewEditor' }),
      { kind: 'custom', uri: 'file:///img.png', viewType: 'imagePreview.previewEditor' },
    );
  });

  test('notebook input', () => {
    assert.deepStrictEqual(
      serializeInput({ uri: uri('file:///nb.ipynb'), notebookType: 'jupyter-notebook' }),
      { kind: 'notebook', uri: 'file:///nb.ipynb', notebookType: 'jupyter-notebook' },
    );
  });

  test('notebook diff input', () => {
    assert.deepStrictEqual(
      serializeInput({
        original: uri('file:///a.ipynb'),
        modified: uri('file:///b.ipynb'),
        notebookType: 'jupyter-notebook',
      }),
      {
        kind: 'notebookDiff',
        original: 'file:///a.ipynb',
        modified: 'file:///b.ipynb',
        notebookType: 'jupyter-notebook',
      },
    );
  });

  test('webview input captures its viewType', () => {
    assert.deepStrictEqual(serializeInput({ viewType: 'mainThreadWebview-markdown.preview' }), {
      kind: 'webview',
      viewType: 'mainThreadWebview-markdown.preview',
    });
  });

  test('terminal / empty input is unsupported', () => {
    assert.deepStrictEqual(serializeInput({}), {
      kind: 'unsupported',
      reason: 'terminal-or-unknown',
    });
  });

  test('null input is unsupported', () => {
    assert.strictEqual(serializeInput(null).kind, 'unsupported');
    assert.strictEqual(serializeInput(undefined).kind, 'unsupported');
  });
});

suite('model.serializeGroups', () => {
  const groups: TabGroupLike[] = [
    {
      viewColumn: 1,
      isActive: true,
      tabs: [
        tab({ uri: uri('file:///a.ts') }, { label: 'a.ts', isActive: true, isPinned: true }),
        tab({}, { label: 'Terminal' }), // unsupported (terminal)
      ],
    },
    {
      viewColumn: 2,
      isActive: false,
      tabs: [tab({ uri: uri('file:///b.ts') }, { label: 'b.ts', isPreview: true })],
    },
  ];

  test('preserves layout, columns and flags', () => {
    const result = serializeGroups(groups);
    assert.strictEqual(result.length, 2);
    assert.strictEqual(result[0].viewColumn, 1);
    assert.strictEqual(result[0].isActive, true);
    assert.strictEqual(result[0].tabs[0].isPinned, true);
    assert.strictEqual(result[0].tabs[0].input.kind, 'text');
    assert.strictEqual(result[1].tabs[0].isPreview, true);
  });

  test('countRestorableTabs ignores unsupported tabs', () => {
    // 2 text tabs are restorable; the terminal is not.
    assert.strictEqual(countRestorableTabs(serializeGroups(groups)), 2);
  });

  test('collectUris de-duplicates and covers diffs', () => {
    const serialized = serializeGroups([
      {
        viewColumn: 1,
        isActive: true,
        tabs: [
          tab({ uri: uri('file:///a.ts') }),
          tab({ uri: uri('file:///a.ts') }),
          tab({ original: uri('file:///a.ts'), modified: uri('file:///c.ts') }),
        ],
      },
    ]);
    assert.deepStrictEqual(collectUris(serialized).sort(), ['file:///a.ts', 'file:///c.ts']);
  });

  test('isRestorable', () => {
    assert.strictEqual(isRestorable({ kind: 'text', uri: 'x' }), true);
    assert.strictEqual(isRestorable({ kind: 'unsupported', reason: 'terminal' }), false);
    // markdown webviews are restorable; other webviews are not.
    assert.strictEqual(isRestorable({ kind: 'webview', viewType: 'markdown.preview' }), true);
    assert.strictEqual(isRestorable({ kind: 'webview', viewType: 'some.other.view' }), false);
  });
});

suite('model webview (markdown preview) support', () => {
  test('classifyWebview recognizes built-in and enhanced previews', () => {
    assert.strictEqual(
      classifyWebview('mainThreadWebview-markdown.preview'),
      'markdown-builtin',
    );
    assert.strictEqual(
      classifyWebview('mainThreadWebview-markdown-preview-enhanced'),
      'markdown-enhanced',
    );
    assert.strictEqual(classifyWebview('mainThreadWebview-imagePreview'), 'other');
  });

  test('markdownSourceBasenameFromLabel extracts the file name', () => {
    assert.strictEqual(markdownSourceBasenameFromLabel('Preview README.md'), 'README.md');
    assert.strictEqual(markdownSourceBasenameFromLabel('Preview docs/guide.md'), 'docs/guide.md');
    assert.strictEqual(markdownSourceBasenameFromLabel('notes.md [Preview]'), 'notes.md');
    assert.strictEqual(markdownSourceBasenameFromLabel('Preview'), undefined);
  });

  test('uriBasename decodes the final path segment', () => {
    assert.strictEqual(uriBasename('file:///c%3A/proj/My%20File.md'), 'My File.md');
    assert.strictEqual(uriBasename('file:///a/b/c.ts?x=1'), 'c.ts');
  });

  test('resolveMarkdownSource matches by base name, case-insensitively', () => {
    const candidates = ['file:///proj/src/a.ts', 'file:///proj/README.md', 'file:///proj/b.md'];
    assert.strictEqual(
      resolveMarkdownSource('readme.md', candidates),
      'file:///proj/README.md',
    );
    assert.strictEqual(resolveMarkdownSource('missing.md', candidates), undefined);
  });
});

suite('model editor grid layout', () => {
  test('countLayoutLeaves counts nested groups', () => {
    const layout: EditorLayout = {
      orientation: 0,
      groups: [{ size: 1 }, { size: 1, groups: [{ size: 1 }, { size: 1 }] }],
    };
    assert.strictEqual(countLayoutLeaves(layout), 3);
    assert.strictEqual(countLayoutLeaves(undefined), 0);
    assert.strictEqual(countLayoutLeaves({ orientation: 0, groups: [{}] }), 1);
  });

  test('normalizeLayout converts pixel sizes to fractions per level', () => {
    const layout: EditorLayout = {
      orientation: 0,
      groups: [
        { size: 300 },
        { size: 100, groups: [{ size: 400 }, { size: 400 }] },
      ],
    };
    const norm = normalizeLayout(layout);
    assert.strictEqual(norm.orientation, 0);
    // top level: 300/400 and 100/400
    assert.strictEqual(norm.groups[0].size, 0.75);
    assert.strictEqual(norm.groups[1].size, 0.25);
    // nested level: 400/800 each
    assert.ok(norm.groups[1].groups);
    assert.strictEqual(norm.groups[1].groups[0].size, 0.5);
    assert.strictEqual(norm.groups[1].groups[1].size, 0.5);
  });

  test('normalizeLayout preserves the nesting shape', () => {
    const layout: EditorLayout = {
      orientation: 1,
      groups: [{ size: 1 }, { size: 1, groups: [{ size: 1 }, { size: 1, groups: [{ size: 1 }] }] }],
    };
    const norm = normalizeLayout(layout);
    assert.strictEqual(countLayoutLeaves(norm), countLayoutLeaves(layout));
  });
});
