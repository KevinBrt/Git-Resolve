import { useState, useEffect } from "react";
import { parseConflictFile } from "../shared/parser";
import type { ConflictSession, ExtensionMessage } from "../types";
import { vscode } from "../vscode";

// ─── Dev fixture — only used when running `vite` outside the webview host ────

const DEV_FIXTURE = `import { createServer, IncomingMessage, ServerResponse } from "http";
import { promises as fs } from "fs";
import { URL } from "url";

const PORT = 3000;
const VERSION = "1.0.0";

interface AppConfig {
  host: string;
  port: number;
  debug: boolean;
}

<<<<<<< HEAD (feature/greeting)
function getGreeting(name: string): string {
  return \`Hello, \${name}! Welcome to the app.\`;
}
=======
function getGreeting(name: string, lang: "en" | "fr" | "es" = "en"): string {
  if (lang === "fr") return \`Bonjour, \${name} ! Bienvenue dans l'app.\`;
  if (lang === "es") return \`¡Hola, \${name}! Bienvenido a la app.\`;
  return \`Hello, \${name}! Welcome to the app.\`;
}
>>>>>>> main

<<<<<<< HEAD (feature/greeting)
const config: AppConfig = {
  host: "localhost",
  port: PORT,
  debug: false,
};
||||||| base
const config: AppConfig = {
  host: "localhost",
  port: PORT,
};
=======
const config = {
  host: "0.0.0.0",
  port: PORT,
  debug: true,
  timeout: 5000,
  retries: 3,
};
>>>>>>> main

function loadConfig(path: string): Promise<AppConfig> {
  return fs.readFile(path, "utf8").then(JSON.parse);
}

<<<<<<< HEAD (feature/greeting)
async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", \`http://\${req.headers.host}\`);
  const name = url.searchParams.get("name") ?? "World";
  const greeting = getGreeting(name);
  res.setHeader("Content-Type", "text/plain");
  res.end(greeting);
}
=======
async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", \`http://\${req.headers.host}\`);
  const name = url.searchParams.get("name") ?? "World";
  const lang = (url.searchParams.get("lang") as "en" | "fr" | "es") ?? "en";
  const greeting = getGreeting(name, lang);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("X-App-Version", VERSION);
  res.end(JSON.stringify({ message: greeting, lang }));
}
>>>>>>> main

function log(level: "info" | "warn" | "error", msg: string) {
  const ts = new Date().toISOString();
  console.log(\`[\${ts}] [\${level.toUpperCase()}] \${msg}\`);
}

<<<<<<< HEAD (feature/greeting)
const MAX_RETRIES = 3;
const RETRY_DELAY = 1000;
=======
const MAX_RETRIES = 5;
const RETRY_DELAY = 500;
const BACKOFF_FACTOR = 2;
>>>>>>> main

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, RETRY_DELAY));
    }
  }
  throw lastError;
}

<<<<<<< HEAD (feature/greeting)
createServer(handleRequest).listen(config.port, () => {
  log("info", \`Server running on port \${config.port}\`);
});
=======
const server = createServer(handleRequest);
server.listen(config.port, config.host, () => {
  log("info", \`Server running on \${config.host}:\${config.port}\`);
  log("info", \`Version \${VERSION} · debug=\${config.debug}\`);
});

process.on("SIGTERM", () => {
  log("info", "SIGTERM received, shutting down");
  server.close(() => process.exit(0));
});
>>>>>>> main

export { getGreeting, loadConfig, withRetry };
`;

const DEV_MOCK: ConflictSession = {
  data: parseConflictFile(DEV_FIXTURE),
  fileName: "sample-conflict.ts",
  filePath: "sample-conflict.ts",
  languageId: "typescript",
};

export function useConflictData(): ConflictSession | null {
  const [session, setSession] = useState<ConflictSession | null>(
    import.meta.env.DEV ? DEV_MOCK : null,
  );

  useEffect(() => {
    if (import.meta.env.DEV) {
      return;
    }

    function handleMessage(event: MessageEvent) {
      const msg = event.data as ExtensionMessage;
      if (msg.type === "init") {
        setSession({
          data: msg.payload,
          fileName: msg.fileName,
          filePath: msg.filePath,
          languageId: msg.languageId,
        });
      }
    }

    window.addEventListener("message", handleMessage);
    vscode.postMessage({ type: "ready" });

    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return session;
}
