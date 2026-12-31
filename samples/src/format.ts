// A tiny helper used by the sample todo module.

/** Render a todo as a single line, e.g. "[x] Buy milk". */
export function formatTodo(title: string, done: boolean): string {
  return `[${done ? 'x' : ' '}] ${title}`;
}
