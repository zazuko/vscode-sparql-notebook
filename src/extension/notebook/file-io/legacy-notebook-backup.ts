import * as path from "path";
import * as vscode from "vscode";
import { TextDecoder } from "util";

/**
 * Returns true if the given notebook file content is in the legacy JSON array format
 * (starts with `[` and not a TOML `[[cells]]` table array).
 */
export function isLegacyJsonNotebookContent(content: string): boolean {
    const trimmed = content.trimStart();
    return trimmed.startsWith("[") && !trimmed.startsWith("[[");
}

/**
 * Returns the backup URI (`<filename>.bak`) for a notebook URI.
 */
export function getLegacyBackupUri(notebookUri: vscode.Uri): vscode.Uri {
    return notebookUri.with({ path: `${notebookUri.path}.bak` });
}

/**
 * Checks whether the notebook file currently on disk is in legacy JSON format.
 * If so and no `.bak` file exists yet, writes a one-time backup before VS Code
 * overwrites the file with the TOML v2 format.
 *
 * Returns the created backup URI, or `undefined` if no backup was needed.
 */
export async function backupLegacyNotebookIfNeeded(
    notebookDocument: vscode.NotebookDocument
): Promise<vscode.Uri | undefined> {
    if (notebookDocument.isUntitled) {
        return undefined;
    }

    let existingBytes: Uint8Array;
    try {
        existingBytes = await vscode.workspace.fs.readFile(notebookDocument.uri);
    } catch {
        return undefined;
    }

    const content = new TextDecoder().decode(existingBytes);
    if (!isLegacyJsonNotebookContent(content)) {
        return undefined;
    }

    const backupUri = getLegacyBackupUri(notebookDocument.uri);
    try {
        await vscode.workspace.fs.stat(backupUri);
        // Backup already exists; do not overwrite it
        return undefined;
    } catch {
        // Backup does not exist yet
    }

    await vscode.workspace.fs.writeFile(backupUri, existingBytes);
    return backupUri;
}

/**
 * Shows a non-blocking notification when a legacy notebook backup is created,
 * offering quick actions to open or delete the backup file.
 */
export function notifyLegacyBackupCreated(backupUri: vscode.Uri): void {
    const backupName = path.basename(backupUri.fsPath);
    void vscode.window
        .showInformationMessage(
            `Created backup "${backupName}" before upgrading notebook to v2 format.`,
            "Open Backup",
            "Delete Backup"
        )
        .then(async (action) => {
            if (action === "Open Backup") {
                const doc = await vscode.workspace.openTextDocument(backupUri);
                await vscode.window.showTextDocument(doc);
            } else if (action === "Delete Backup") {
                await vscode.workspace.fs.delete(backupUri);
            }
        });
}
