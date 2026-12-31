# Change Log

All notable changes to the **Task-Based Tab Workspaces** extension are documented
in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-07-19

### Added

- Save the current set of editor tabs and split layout as a named workspace.
- **Full 2D editor grid capture and restore**: the complete layout tree
  (columns and the rows nested inside them) is preserved via
  `vscode.get/setEditorLayout`, so arbitrarily nested splits — e.g. one file on
  the left with two stacked rows on the right, or a 2×2 grid — are rebuilt to the
  same shape and proportions instead of being flattened into a row of columns.
- **Markdown preview restore**: the built-in Markdown preview is captured as a
  webview tab and reopened (with best-effort support for Markdown Preview
  Enhanced), resolving the preview's source document from its tab label.
- Dedicated **Tab Workspaces** sidebar (Activity Bar) listing all saved
  workspaces, with a tab/group count summary on each item.
- Restore a workspace: close open tabs, rebuild the grid, and reopen the saved
  layout in the correct groups.
- Inline and context-menu actions to **restore**, **update**, **rename** and
  **delete** workspaces.
- Support for text editors, diff editors, custom editors and notebooks.
- Graceful handling of missing files: they are detected before restore,
  reported to the user and skipped.
- Per-project persistence via `workspaceState`.

[1.0.0]: https://github.com/ActiveClientMods/task-tab-workspaces/releases/tag/v1.0.0
