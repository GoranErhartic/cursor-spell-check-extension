import * as vscode from "vscode";
import { withLock } from "./fileOps";
import { applyAll, getStatus, hasBackup, readInstall, restoreAll } from "./patcher";

const OUTPUT_NAME = "LazyDevSpellCheck";
const DRIFT_WARNED_KEY = "lazydev.spellcheck.driftWarnedCommit";

let output: vscode.OutputChannel;

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function offerRestart(): Promise<void> {
  const pick = await vscode.window.showInformationMessage(
    "Restart Cursor to enable spell check. Reload Window is not enough.",
    "Quit"
  );
  if (pick === "Quit") {
    await vscode.commands.executeCommand("workbench.action.quit");
  }
}

async function apply(context: vscode.ExtensionContext): Promise<void> {
  const appRoot = vscode.env.appRoot;
  const storage = context.globalStorageUri.fsPath;
  try {
    const result = await withLock(storage, async () => {
      const status = await getStatus(appRoot);
      if (status.overall === "drifted") {
        throw new Error("Cursor's code no longer matches the patch patterns. Nothing was changed.");
      }
      return applyAll(appRoot, storage);
    });
    output.appendLine(`apply: ${result.changed ? `wrote ${result.written.join(", ")}` : "already patched"}`);
    if (result.changed) {
      await offerRestart();
    } else {
      void vscode.window.showInformationMessage("Chat spell check patch is already applied.");
    }
  } catch (err) {
    output.appendLine(`apply failed: ${errMessage(err)}`);
    void vscode.window.showErrorMessage(`LazyDevSpellCheck: ${errMessage(err)}`);
  }
}

async function restore(context: vscode.ExtensionContext): Promise<void> {
  const appRoot = vscode.env.appRoot;
  const storage = context.globalStorageUri.fsPath;
  try {
    const { restored } = await withLock(storage, () => restoreAll(appRoot, storage));
    output.appendLine(`restore: ${restored.join(", ")}`);
    const pick = await vscode.window.showInformationMessage(
      "Original Cursor files restored. Restart Cursor to finish.",
      "Quit"
    );
    if (pick === "Quit") {
      await vscode.commands.executeCommand("workbench.action.quit");
    }
  } catch (err) {
    output.appendLine(`restore failed: ${errMessage(err)}`);
    void vscode.window.showErrorMessage(`LazyDevSpellCheck: ${errMessage(err)}`);
  }
}

async function showStatus(context: vscode.ExtensionContext): Promise<void> {
  try {
    const [status, install] = await Promise.all([getStatus(vscode.env.appRoot), readInstall(vscode.env.appRoot)]);
    const backup = await hasBackup(context.globalStorageUri.fsPath, install.commit);
    output.appendLine(`status ${status.overall} (Cursor ${install.version}, ${install.commit.slice(0, 7)})`);
    for (const f of status.files) {
      output.appendLine(`  ${f.file}: ${f.state}${f.detail ? ` - ${f.detail}` : ""}`);
    }
    void vscode.window.showInformationMessage(
      `Spell check patch: ${status.overall}. Cursor ${install.version} (${install.commit.slice(0, 7)}), backup ${backup ? "present" : "missing"}.`
    );
  } catch (err) {
    void vscode.window.showErrorMessage(`LazyDevSpellCheck: ${errMessage(err)}`);
  }
}

async function onStartup(context: vscode.ExtensionContext): Promise<void> {
  if (process.platform !== "darwin") {
    return;
  }
  const autoApply = vscode.workspace.getConfiguration("lazydev.spellcheck").get<boolean>("autoApply", true);
  if (!autoApply) {
    return;
  }
  try {
    const status = await getStatus(vscode.env.appRoot);
    if (status.overall === "patched") {
      return;
    }
    const install = await readInstall(vscode.env.appRoot);
    if (status.overall === "drifted") {
      if (context.globalState.get<string>(DRIFT_WARNED_KEY) !== install.commit) {
        await context.globalState.update(DRIFT_WARNED_KEY, install.commit);
        void vscode.window.showWarningMessage(
          `LazyDevSpellCheck: patch patterns no longer match Cursor ${install.version}. Nothing was changed.`
        );
      }
      return;
    }
    const pick = await vscode.window.showInformationMessage(
      `Chat spell check patch is not applied for Cursor ${install.version}. Apply it now?`,
      "Apply",
      "Skip"
    );
    if (pick === "Apply") {
      await apply(context);
    }
  } catch (err) {
    output.appendLine(`startup check failed: ${errMessage(err)}`);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel(OUTPUT_NAME);
  context.subscriptions.push(
    output,
    vscode.commands.registerCommand("lazydev.spellcheckApply", () => apply(context)),
    vscode.commands.registerCommand("lazydev.spellcheckRestore", () => restore(context)),
    vscode.commands.registerCommand("lazydev.spellcheckStatus", () => showStatus(context))
  );
  void onStartup(context);
}

export function deactivate(): void {
  // nothing to clean up; disposables are in context.subscriptions
}
