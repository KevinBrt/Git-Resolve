// Single source of truth — re-exports the parser used by the extension side.
// The webview imports directly from ../../../src/parser; Vite is configured
// with server.fs.allow so the dev server can read it.
export * from "../../../src/parser";
