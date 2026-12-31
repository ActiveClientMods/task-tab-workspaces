// Persistence for saved tab workspaces.
//
// Storage lives in a `vscode.Memento` (workspaceState) so each project keeps its
// own set of workspaces and nothing leaks into source control. The store only
// depends on the small `Memento`-shaped interface below, which keeps it fully
// unit-testable with an in-memory fake.

import { randomUUID } from 'node:crypto';
import {
  SCHEMA_VERSION,
  type EditorLayout,
  type SerializedGroup,
  type TabWorkspace,
} from './model';

export const STORAGE_KEY = 'taskTabWorkspaces.savedWorkspaces';

/** The subset of `vscode.Memento` we rely on. */
export interface MementoLike {
  get<T>(key: string): T | undefined;
  get<T>(key: string, defaultValue: T): T;
  update(key: string, value: unknown): Thenable<void>;
}

export class WorkspaceStore {
  constructor(private readonly memento: MementoLike) {}

  /** All saved workspaces, most-recently-updated first. */
  getAll(): TabWorkspace[] {
    const raw = this.memento.get<TabWorkspace[]>(STORAGE_KEY, []);
    // Defensive copy + stable sort so callers never mutate stored state.
    return [...raw].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): TabWorkspace | undefined {
    return this.getAll().find((w) => w.id === id);
  }

  /** True when a workspace with the given (case-insensitive) name exists. */
  hasName(name: string, exceptId?: string): boolean {
    const target = name.trim().toLowerCase();
    return this.getAll().some(
      (w) => w.id !== exceptId && w.name.trim().toLowerCase() === target,
    );
  }

  async create(
    name: string,
    groups: SerializedGroup[],
    layout?: EditorLayout,
  ): Promise<TabWorkspace> {
    const now = Date.now();
    const workspace: TabWorkspace = {
      id: randomUUID(),
      name: name.trim(),
      createdAt: now,
      updatedAt: now,
      version: SCHEMA_VERSION,
      groups,
      layout,
    };
    const all = this.getAll();
    all.push(workspace);
    await this.persist(all);
    return workspace;
  }

  /** Replace a workspace's captured tabs and grid layout with fresh ones. */
  async updateGroups(
    id: string,
    groups: SerializedGroup[],
    layout?: EditorLayout,
  ): Promise<TabWorkspace | undefined> {
    const all = this.getAll();
    const target = all.find((w) => w.id === id);
    if (!target) {
      return undefined;
    }
    target.groups = groups;
    target.layout = layout;
    target.version = SCHEMA_VERSION;
    target.updatedAt = Date.now();
    await this.persist(all);
    return target;
  }

  async rename(id: string, name: string): Promise<TabWorkspace | undefined> {
    const all = this.getAll();
    const target = all.find((w) => w.id === id);
    if (!target) {
      return undefined;
    }
    target.name = name.trim();
    target.updatedAt = Date.now();
    await this.persist(all);
    return target;
  }

  async delete(id: string): Promise<boolean> {
    const all = this.getAll();
    const next = all.filter((w) => w.id !== id);
    if (next.length === all.length) {
      return false;
    }
    await this.persist(next);
    return true;
  }

  private persist(workspaces: TabWorkspace[]): Thenable<void> {
    return this.memento.update(STORAGE_KEY, workspaces);
  }
}
