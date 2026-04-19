# Change Log

All notable changes to the Git Resolve extension will be documented here.
This project follows [Keep a Changelog](http://keepachangelog.com/) conventions.

## [0.0.1] — Initial release

### Added

- Three-pane Monaco merge editor (Left · Result · Right) with synchronized scroll
- Gutter actions per conflict block: accept, combine, dismiss, undo
- LCS-based fuzzy "smart combine" that preserves lines shared between both sides
- Word-level diff highlighting inside conflicting lines
- Minimap with resolution state per block
- Whole-file actions: accept-all-left / -right / -both, reject-all, reset
- Keyboard navigation: `F7` / `Shift+F7`, `Alt+←` / `Alt+→`
- Auto-detection of conflict markers in the active editor, with:
  - CodeLens above each `<<<<<<<` marker
  - Status bar counter
  - Editor title button
  - Optional notification with one-click open
  - `scm/resourceState/context` entry for Git's _Merge Changes_ group
- Settings: `gitResolve.autoOpen`, `gitResolve.showNotification`
- Parser extracted as a shared module consumed by both the extension host and the webview
- Unit tests for the conflict parser and `resolveBlock` helper

### Known limitations

- Multi-file navigation across a merge set not yet wired
- Diff3 base section is parsed but not displayed in the UI
