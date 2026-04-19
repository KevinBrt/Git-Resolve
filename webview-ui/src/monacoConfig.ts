// Vite + Monaco setup recommended by @monaco-editor/react docs.
// loader.config({ monaco }) tells the React wrapper to use the local bundle
// instead of loading from CDN (which is blocked by webview CSP).
import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

(self as Window & typeof globalThis).MonacoEnvironment = {
  getWorker(_: unknown, label: string) {
    if (label === "typescript" || label === "javascript") {
      return new tsWorker();
    }
    return new editorWorker();
  },
};

loader.config({ monaco });
