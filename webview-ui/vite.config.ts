import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Allow the dev server to read ../src/parser.ts (shared with the extension)
  server: {
    fs: {
      allow: [".."],
    },
  },
  // Prevent Vite dev-server from pre-bundling Monaco (it's too large and times out)
  optimizeDeps: {
    exclude: ["monaco-editor"],
  },
  worker: {
    format: "es", // emit worker files as ES modules so Monaco can load them via import.meta.url
  },
  build: {
    // Disable code splitting — VS Code webview can't resolve dynamic import() chunks.
    // Monaco language tokenizers use lazy import() which fails in the webview URI scheme.
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        entryFileNames: `assets/[name].js`,
        assetFileNames: `assets/[name].[ext]`,
      },
    },
  },
});
