import * as assert from 'assert';
import type { SerializedGroup } from '../model';
import { MementoLike, STORAGE_KEY, WorkspaceStore } from '../workspaceStore';

/** In-memory `vscode.Memento` fake for unit-testing the store. */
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

function groups(uri: string): SerializedGroup[] {
  return [
    {
      viewColumn: 1,
      isActive: true,
      tabs: [
        { label: 'file', isActive: true, isPinned: false, isPreview: false, input: { kind: 'text', uri } },
      ],
    },
  ];
}

suite('WorkspaceStore', () => {
  let store: WorkspaceStore;
  let memento: FakeMemento;

  setup(() => {
    memento = new FakeMemento();
    store = new WorkspaceStore(memento);
  });

  test('starts empty', () => {
    assert.deepStrictEqual(store.getAll(), []);
  });

  test('create persists a workspace with a unique id', async () => {
    const a = await store.create('Task A', groups('file:///a.ts'));
    const b = await store.create('Task B', groups('file:///b.ts'));

    assert.notStrictEqual(a.id, b.id);
    assert.strictEqual(store.getAll().length, 2);
    assert.strictEqual(store.get(a.id)?.name, 'Task A');
    assert.strictEqual(memento.get<unknown[]>(STORAGE_KEY)?.length, 2);
  });

  test('create trims the name', async () => {
    const ws = await store.create('  Padded  ', groups('file:///a.ts'));
    assert.strictEqual(ws.name, 'Padded');
  });

  test('getAll sorts by updatedAt descending', async () => {
    const a = await store.create('First', groups('file:///a.ts'));
    await new Promise((r) => setTimeout(r, 5));
    const b = await store.create('Second', groups('file:///b.ts'));
    await new Promise((r) => setTimeout(r, 5));
    await store.rename(a.id, 'First (touched)');

    const names = store.getAll().map((w) => w.name);
    assert.deepStrictEqual(names, ['First (touched)', 'Second']);
    assert.ok(b.id);
  });

  test('hasName is case-insensitive and can exclude an id', async () => {
    const a = await store.create('Docs', groups('file:///a.ts'));
    assert.strictEqual(store.hasName('docs'), true);
    assert.strictEqual(store.hasName('DOCS', a.id), false);
    assert.strictEqual(store.hasName('other'), false);
  });

  test('updateGroups replaces layout and bumps updatedAt', async () => {
    const ws = await store.create('Task', groups('file:///a.ts'));
    const originalUpdatedAt = ws.updatedAt;
    await new Promise((r) => setTimeout(r, 5));

    const updated = await store.updateGroups(ws.id, groups('file:///b.ts'));
    assert.ok(updated);
    assert.strictEqual((updated.groups[0].tabs[0].input as { uri: string }).uri, 'file:///b.ts');
    assert.ok(updated.updatedAt > originalUpdatedAt);
  });

  test('updateGroups on missing id returns undefined', async () => {
    assert.strictEqual(await store.updateGroups('nope', groups('file:///a.ts')), undefined);
  });

  test('rename updates the name', async () => {
    const ws = await store.create('Old', groups('file:///a.ts'));
    await store.rename(ws.id, 'New');
    assert.strictEqual(store.get(ws.id)?.name, 'New');
  });

  test('delete removes only the target', async () => {
    const a = await store.create('A', groups('file:///a.ts'));
    const b = await store.create('B', groups('file:///b.ts'));

    assert.strictEqual(await store.delete(a.id), true);
    assert.strictEqual(store.get(a.id), undefined);
    assert.strictEqual(store.get(b.id)?.name, 'B');
    assert.strictEqual(await store.delete(a.id), false);
  });
});
