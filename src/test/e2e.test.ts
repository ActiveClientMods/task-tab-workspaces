import * as assert from 'assert';
import * as vscode from 'vscode';
import { countRestorableTabs } from '../model';
import { captureCurrentGroups, closeAllTabs, restoreGroups } from '../tabManager';
import { MementoLike, WorkspaceStore } from '../workspaceStore';

/** In-memory Memento fake, standing in for context.workspaceState. */
class FakeMemento implements MementoLike {
  private data = new Map<string, unknown>();
  get<T>(key: string, defaultValue?: T): T | undefined {
    return this.data.has(key) ? (this.data.get(key) as T) : defaultValue;
  }
  update(key: string, value: unknown): Thenable<void> {
    this.data.set(key, value);
    return Promise.resolve();
  }
}

/**
 * Full end-to-end flow against the on-disk `samples/` project that the test
 * runner opens as the workspace (see .vscode-test.mjs). This mirrors exactly
 * what a developer does by hand: open real files across splits, save them as a
 * workspace, close everything, then restore.
 */
suite('E2E: save & restore the sample workspace', function () {
  this.timeout(20000);

  let folder: vscode.Uri;
  let todoTs: vscode.Uri;
  let todoTestTs: vscode.Uri;

  suiteSetup(() => {
    const folders = vscode.workspace.workspaceFolders;
    assert.ok(folders && folders.length > 0, 'the samples folder should be the open workspace');
    folder = folders[0].uri;
    todoTs = vscode.Uri.joinPath(folder, 'src', 'todo.ts');
    todoTestTs = vscode.Uri.joinPath(folder, 'src', 'todo.test.ts');
  });

  setup(async () => {
    await closeAllTabs();
  });

  suiteTeardown(async () => {
    await closeAllTabs();
  });

  test('the sample files are present in the workspace', async () => {
    await assert.doesNotReject(Promise.resolve(vscode.workspace.fs.stat(todoTs)));
    await assert.doesNotReject(Promise.resolve(vscode.workspace.fs.stat(todoTestTs)));
  });

  test('save a layout, close everything, then restore it', async () => {
    // Arrange: a realistic two-column layout using real sample files.
    await vscode.window.showTextDocument(todoTs, { viewColumn: vscode.ViewColumn.One });
    await vscode.window.showTextDocument(todoTestTs, { viewColumn: vscode.ViewColumn.Two });

    // Act 1 — save: capture the live layout and persist it via the store.
    const store = new WorkspaceStore(new FakeMemento());
    const captured = captureCurrentGroups();
    assert.strictEqual(countRestorableTabs(captured), 2);
    const saved = await store.create('Todo feature', captured);

    // The workspace round-trips through storage unchanged.
    const reloaded = store.get(saved.id);
    assert.ok(reloaded);
    assert.strictEqual(reloaded.name, 'Todo feature');
    assert.strictEqual(countRestorableTabs(reloaded.groups), 2);

    // Act 2 — close everything, as a user switching tasks would.
    await closeAllTabs();
    assert.strictEqual(vscode.window.tabGroups.all.flatMap((g) => g.tabs).length, 0);

    // Act 3 — restore from the stored workspace.
    const result = await restoreGroups(reloaded.groups);

    // Assert: both files reopened, in their original columns, nothing skipped.
    assert.strictEqual(result.opened, 2);
    assert.strictEqual(result.skippedMissing.length, 0);
    assert.strictEqual(result.failed, 0);

    const byColumn = new Map<number, string>();
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        if (tab.input instanceof vscode.TabInputText) {
          byColumn.set(group.viewColumn, tab.input.uri.toString());
        }
      }
    }
    assert.strictEqual(byColumn.get(vscode.ViewColumn.One), todoTs.toString());
    assert.strictEqual(byColumn.get(vscode.ViewColumn.Two), todoTestTs.toString());
  });
});
