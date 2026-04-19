import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { parseConflictFile } from "./parser";

export function activate(context: vscode.ExtensionContext) {
  const testParser = vscode.commands.registerCommand(
    "merge-project.testParser",
    () => {
      const fixturePath = path.join(
        context.extensionPath,
        "src/test/fixtures/sample-conflict.ts",
      );
      const content = fs.readFileSync(fixturePath, "utf8");
      const result = parseConflictFile(content);

      const channel = vscode.window.createOutputChannel("Git Resolve — Parser");
      channel.clear();
      channel.appendLine(`Found ${result.blocks.length} conflict(s)\n`);

      for (const block of result.blocks) {
        channel.appendLine(`— Block #${block.index}`);
        channel.appendLine(
          `  ours   (line ${block.markerOursLine}): ${block.oursLabel}`,
        );
        if (block.baseLabel) {
          channel.appendLine(
            `  base   (line ${block.markerBaseLine}): ${block.baseLabel}`,
          );
        }
        channel.appendLine(
          `  theirs (line ${block.markerTheirsLine}): ${block.theirsLabel}`,
        );
        channel.appendLine(`  ours content   : ${JSON.stringify(block.ours)}`);
        if (block.base) {
          channel.appendLine(
            `  base content   : ${JSON.stringify(block.base)}`,
          );
        }
        channel.appendLine(
          `  theirs content : ${JSON.stringify(block.theirs)}`,
        );
        channel.appendLine("");
      }

      channel.show();
    },
  );

  const openPanels = new Map<string, vscode.WebviewPanel>();

  const openMerge = vscode.commands.registerCommand(
    "merge-project.start",
    async (arg?: vscode.Uri | { resourceUri?: vscode.Uri }) => {
      const uri = resolveUri(arg);
      if (!uri) {
        vscode.window.showWarningMessage(
          "Git Resolve: open a file with Git conflicts first.",
        );
        return;
      }

      const uriKey = uri.toString();
      const existing = openPanels.get(uriKey);
      if (existing) {
        existing.reveal(vscode.ViewColumn.Active);
        return;
      }

      let document: vscode.TextDocument;
      try {
        document = await vscode.workspace.openTextDocument(uri);
      } catch (err) {
        vscode.window.showErrorMessage(
          `Git Resolve: cannot read ${uri.fsPath} — ${String(err)}`,
        );
        return;
      }

      const initialContent = document.getText();
      const parseResult = parseConflictFile(initialContent);
      if (!parseResult.hasConflicts) {
        vscode.window.showInformationMessage(
          `Git Resolve: no conflict markers found in ${path.basename(uri.fsPath)}.`,
        );
        return;
      }

      const fileName = path.basename(uri.fsPath);
      const panel = vscode.window.createWebviewPanel(
        "mergeEditor",
        `Git Resolve · ${fileName}`,
        vscode.ViewColumn.Active,
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [
            vscode.Uri.file(
              path.join(context.extensionPath, "webview-ui/dist"),
            ),
          ],
        },
      );
      openPanels.set(uriKey, panel);
      panel.onDidDispose(() => openPanels.delete(uriKey));

      const scriptUri = panel.webview.asWebviewUri(
        vscode.Uri.file(
          path.join(
            context.extensionPath,
            "webview-ui/dist/assets",
            "index.js",
          ),
        ),
      );
      const styleUri = panel.webview.asWebviewUri(
        vscode.Uri.file(
          path.join(
            context.extensionPath,
            "webview-ui/dist/assets",
            "index.css",
          ),
        ),
      );

      const csp = panel.webview.cspSource;
      panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${csp}; style-src ${csp} 'unsafe-inline'; worker-src ${csp} blob:; font-src ${csp}; img-src ${csp} data:;">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" type="text/css" href="${styleUri}">
  <title>Merge Editor</title>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="${scriptUri}"></script>
</body>
</html>`;

      panel.webview.onDidReceiveMessage(
        async (msg) => {
          if (msg?.type === "ready") {
            panel.webview.postMessage({
              type: "init",
              payload: parseResult,
              fileName,
              filePath: uri.fsPath,
              languageId: document.languageId,
            });
            return;
          }

          if (msg?.type === "apply" && typeof msg.content === "string") {
            try {
              await writeFileContent(uri, msg.content);
              vscode.window.showInformationMessage(
                `Git Resolve: resolved ${fileName}.`,
              );
              panel.dispose();
            } catch (err) {
              vscode.window.showErrorMessage(
                `Git Resolve: write failed — ${String(err)}`,
              );
            }
            return;
          }

          if (msg?.type === "cancel") {
            panel.dispose();
            return;
          }
        },
        undefined,
        context.subscriptions,
      );
    },
  );

  const codeLensProvider = new MergeConflictCodeLensProvider();
  const codeLensRegistration = vscode.languages.registerCodeLensProvider(
    { scheme: "file" },
    codeLensProvider,
  );

  const statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100,
  );
  statusBarItem.command = "merge-project.start";
  statusBarItem.tooltip = "Resolve conflicts with Git Resolve";

  context.subscriptions.push(
    testParser,
    openMerge,
    codeLensRegistration,
    codeLensProvider,
    statusBarItem,
  );

  registerConflictDetection(
    context,
    codeLensProvider,
    statusBarItem,
    openPanels,
  );
}

export function deactivate() {}

const CONFLICT_MARKER_RE_G = /^<{7} /gm;

function countConflicts(text: string): number {
  return text.match(CONFLICT_MARKER_RE_G)?.length ?? 0;
}

function registerConflictDetection(
  context: vscode.ExtensionContext,
  provider: MergeConflictCodeLensProvider,
  statusBarItem: vscode.StatusBarItem,
  openPanels: Map<string, vscode.WebviewPanel>,
) {
  let debounce: NodeJS.Timeout | undefined;
  const handled = new Set<string>();

  const handleFirstSeen = (editor: vscode.TextEditor, count: number) => {
    const key = editor.document.uri.toString();
    if (handled.has(key) || openPanels.has(key)) {
      return;
    }
    handled.add(key);

    const config = vscode.workspace.getConfiguration("gitResolve");
    if (config.get<boolean>("autoOpen", false)) {
      vscode.commands.executeCommand(
        "merge-project.start",
        editor.document.uri,
      );
      return;
    }

    if (!config.get<boolean>("showNotification", true)) {
      return;
    }

    const name = path.basename(editor.document.fileName);
    vscode.window
      .showInformationMessage(
        `${count} merge conflict${count === 1 ? "" : "s"} detected in ${name}`,
        "Open in Merge Editor",
      )
      .then((choice) => {
        if (choice === "Open in Merge Editor") {
          vscode.commands.executeCommand(
            "merge-project.start",
            editor.document.uri,
          );
        }
      });
  };

  const applyContext = (editor: vscode.TextEditor | undefined) => {
    const count = editor ? countConflicts(editor.document.getText()) : 0;
    const has = count > 0;
    vscode.commands.executeCommand(
      "setContext",
      "gitResolve.hasConflicts",
      has,
    );
    if (has && editor) {
      statusBarItem.text = `$(git-merge) ${count} conflict${count === 1 ? "" : "s"} · Git Resolve`;
      statusBarItem.backgroundColor = new vscode.ThemeColor(
        "statusBarItem.warningBackground",
      );
      statusBarItem.show();
      handleFirstSeen(editor, count);
    } else {
      statusBarItem.hide();
      if (editor) {
        handled.delete(editor.document.uri.toString());
      }
    }
  };

  const schedule = () => {
    if (debounce) {
      clearTimeout(debounce);
    }
    debounce = setTimeout(() => {
      applyContext(vscode.window.activeTextEditor);
      provider.refresh();
    }, 150);
  };

  applyContext(vscode.window.activeTextEditor);

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      applyContext(editor);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document === vscode.window.activeTextEditor?.document) {
        schedule();
      }
    }),
    vscode.workspace.onDidOpenTextDocument(() => provider.refresh()),
    vscode.workspace.onDidCloseTextDocument(() => {
      applyContext(vscode.window.activeTextEditor);
    }),
    { dispose: () => debounce && clearTimeout(debounce) },
  );
}

class MergeConflictCodeLensProvider
  implements vscode.CodeLensProvider, vscode.Disposable
{
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.emitter.event;

  refresh(): void {
    this.emitter.fire();
  }

  dispose(): void {
    this.emitter.dispose();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const lenses: vscode.CodeLens[] = [];
    const totalLines = document.lineCount;
    for (let i = 0; i < totalLines; i++) {
      const line = document.lineAt(i).text;
      if (!line.startsWith("<<<<<<<")) {
        continue;
      }
      const range = new vscode.Range(i, 0, i, 7);
      lenses.push(
        new vscode.CodeLens(range, {
          title: "$(git-merge) Open in Git Resolve",
          tooltip: "Resolve this conflict with Git Resolve",
          command: "merge-project.start",
          arguments: [document.uri],
        }),
      );
    }
    return lenses;
  }
}

function resolveUri(
  arg: vscode.Uri | { resourceUri?: vscode.Uri } | undefined,
): vscode.Uri | undefined {
  if (arg instanceof vscode.Uri) {
    return arg;
  }
  if (arg && "resourceUri" in arg && arg.resourceUri instanceof vscode.Uri) {
    return arg.resourceUri;
  }
  return vscode.window.activeTextEditor?.document.uri;
}

async function writeFileContent(uri: vscode.Uri, content: string) {
  const openDoc = vscode.workspace.textDocuments.find(
    (d) => d.uri.toString() === uri.toString(),
  );
  if (openDoc) {
    const edit = new vscode.WorkspaceEdit();
    const fullRange = new vscode.Range(
      openDoc.positionAt(0),
      openDoc.positionAt(openDoc.getText().length),
    );
    edit.replace(uri, fullRange, content);
    const ok = await vscode.workspace.applyEdit(edit);
    if (!ok) {
      throw new Error("WorkspaceEdit rejected");
    }
    await openDoc.save();
    return;
  }
  await vscode.workspace.fs.writeFile(uri, Buffer.from(content, "utf8"));
}
