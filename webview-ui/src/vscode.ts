// acquireVsCodeApi() must be called exactly once and is only available inside the webview
declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };

const api = (() => {
  try {
    return acquireVsCodeApi();
  } catch {
    // Vite dev mode — no VS Code context
    return { postMessage: (msg: unknown) => console.log("[dev] vscode.postMessage:", msg) };
  }
})();

export const vscode = api;
