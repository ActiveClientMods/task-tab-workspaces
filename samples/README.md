# Sample workspace — try Task-Based Tab Workspaces

This folder is a small, self-contained sample project you can use to try the
extension end-to-end without touching your own code.

## Try it in the Extension Development Host

1. Press <kbd>F5</kbd> (the **Run Extension** launch config). VS Code opens a new
   **Extension Development Host** window with **this `samples/` folder already
   open** as the workspace.
2. Open a few files across splits to build a layout, for example:
   - [src/todo.ts](src/todo.ts) in the first editor group
   - [src/todo.test.ts](src/todo.test.ts) in a split to the right
   - [src/format.ts](src/format.ts) and [NOTES.md](NOTES.md) as extra tabs
3. Open the **Tab Workspaces** view from the Activity Bar and click
   **Save Current Tabs as New Workspace**. Name it e.g. `Todo feature`.
4. Close every editor, or open a completely different file.
5. Click your saved workspace (or its **Restore** action). Your exact tabs and
   split layout reopen.

Then experiment with **Update**, **Rename** and **Delete** from the inline
actions on the saved item, and try deleting one of the sample files before
restoring to see the graceful "missing file" handling.

## Files

| File | Purpose |
| --- | --- |
| [src/todo.ts](src/todo.ts) | A tiny in-memory todo list module. |
| [src/todo.test.ts](src/todo.test.ts) | Plain-assert tests for the module. |
| [src/format.ts](src/format.ts) | A helper used by the module. |
| [NOTES.md](NOTES.md) | Freeform task notes — a good "second column" tab. |
