import * as assert from 'assert';
import { randomUUID } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { countRestorableTabs } from '../model';
import {
  captureCurrentGroups,
  closeAllTabs,
  findMissingUris,
  restoreGroups,
} from '../tabManager';

/** Write a throwaway file into the OS temp dir and return its Uri. */
async function createTempFile(contents: string): Promise<vscode.Uri> {
  const uri = vscode.Uri.file(path.join(os.tmpdir(), `ttw-${randomUUID()}.txt`));
  await vscode.workspace.fs.writeFile(uri, Buffer.from(contents, 'utf8'));
  return uri;
}

async function allOpenTabUris(): Promise<Set<string>> {
  const uris = new Set<string>();
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input = tab.input;
      if (input instanceof vscode.TabInputText) {
        uris.add(input.uri.toString());
      }
    }
  }
  return uris;
}

suite('Extension integration (live Tab API)', function () {
  this.timeout(20000);

  const created: vscode.Uri[] = [];

  suiteTeardown(async () => {
    await closeAllTabs();
    for (const uri of created) {
      try {
        await vscode.workspace.fs.delete(uri);
      } catch {
        /* best effort */
      }
    }
  });

  setup(async () => {
    await closeAllTabs();
  });

  test('extension is present and activates', async () => {
    const ext = vscode.extensions.getExtension('ActiveClientMods.task-tab-workspaces');
    assert.ok(ext, 'extension should be discoverable by id');
    await ext.activate();
    assert.strictEqual(ext.isActive, true);
  });

  test('registers its commands', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const id of [
      'task-tab-workspaces.saveWorkspace',
      'task-tab-workspaces.restoreWorkspace',
      'task-tab-workspaces.deleteWorkspace',
      'task-tab-workspaces.renameWorkspace',
      'task-tab-workspaces.updateWorkspace',
    ]) {
      assert.ok(commands.includes(id), `missing command: ${id}`);
    }
  });

  test('captureCurrentGroups reflects the open editor', async () => {
    const fileA = await createTempFile('alpha');
    const fileB = await createTempFile('beta');
    created.push(fileA, fileB);

    await vscode.window.showTextDocument(fileA, { viewColumn: vscode.ViewColumn.One });
    await vscode.window.showTextDocument(fileB, { viewColumn: vscode.ViewColumn.Two });

    const groups = captureCurrentGroups();
    assert.ok(groups.length >= 2, 'expected at least two view columns');
    assert.strictEqual(countRestorableTabs(groups), 2);

    const captured = new Set(
      groups.flatMap((g) => g.tabs).map((t) => (t.input.kind === 'text' ? t.input.uri : '')),
    );
    assert.ok(captured.has(fileA.toString()));
    assert.ok(captured.has(fileB.toString()));
  });

  test('close then restore reopens saved tabs in their columns', async () => {
    const fileA = await createTempFile('one');
    const fileB = await createTempFile('two');
    created.push(fileA, fileB);

    await vscode.window.showTextDocument(fileA, { viewColumn: vscode.ViewColumn.One });
    await vscode.window.showTextDocument(fileB, { viewColumn: vscode.ViewColumn.Two });
    const saved = captureCurrentGroups();

    await closeAllTabs();
    assert.strictEqual((await allOpenTabUris()).size, 0, 'all tabs should be closed');

    const result = await restoreGroups(saved);
    assert.strictEqual(result.opened, 2);
    assert.strictEqual(result.skippedMissing.length, 0);

    const reopened = await allOpenTabUris();
    assert.ok(reopened.has(fileA.toString()));
    assert.ok(reopened.has(fileB.toString()));
  });

  test('restore skips missing files gracefully', async () => {
    const missingUri = vscode.Uri.file(path.join(os.tmpdir(), `ttw-missing-${randomUUID()}.txt`));
    const saved = [
      {
        viewColumn: 1,
        isActive: true,
        tabs: [
          {
            label: 'missing.txt',
            isActive: true,
            isPinned: false,
            isPreview: false,
            input: { kind: 'text' as const, uri: missingUri.toString() },
          },
        ],
      },
    ];

    const missing = await findMissingUris(saved);
    assert.deepStrictEqual(missing, [missingUri.toString()]);

    const result = await restoreGroups(saved);
    assert.strictEqual(result.opened, 0);
    assert.strictEqual(result.skippedMissing.length, 1);
  });
});
