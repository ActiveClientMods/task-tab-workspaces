// A minimal in-memory todo list — sample content for trying the extension.

import { formatTodo } from './format';

export interface Todo {
  id: number;
  title: string;
  done: boolean;
}

export class TodoList {
  private items: Todo[] = [];
  private nextId = 1;

  add(title: string): Todo {
    const todo: Todo = { id: this.nextId++, title, done: false };
    this.items.push(todo);
    return todo;
  }

  complete(id: number): boolean {
    const todo = this.items.find((item) => item.id === id);
    if (!todo) {
      return false;
    }
    todo.done = true;
    return true;
  }

  remaining(): Todo[] {
    return this.items.filter((item) => !item.done);
  }

  render(): string {
    return this.items.map((item) => formatTodo(item.title, item.done)).join('\n');
  }
}
