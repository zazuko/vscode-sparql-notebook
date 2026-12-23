import { promises as fs } from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { TextEncoder } from "util";

import { SparqlNotebookSerializer } from "../../notebook/file-io";
import { wrapInFencedCodeBlock } from "../../notebook/markdown-fence";

async function loadNotebook(uri: vscode.Uri) {
    const data = await fs.readFile(uri.fsPath);
    const nbSerialiser = new SparqlNotebookSerializer();
    const source = new vscode.CancellationTokenSource();
    try {
        return await nbSerialiser.deserializeNotebook(data, source.token);
    } finally {
        source.dispose();
    }
}

export const exportToMarkdown = async (documentToExportUri: vscode.Uri) => {
    if (!documentToExportUri) {
        return;
    }
    if (!vscode.workspace.isTrusted) {
        vscode.window.showErrorMessage("Exporting notebooks to Markdown is disabled in untrusted workspaces.");
        return;
    }

    const newDocUri = vscode.Uri.file(`${documentToExportUri.fsPath}.md`);
    let targetExists = false;
    try {
        await vscode.workspace.fs.stat(newDocUri);
        targetExists = true;
    } catch {
        targetExists = false;
    }

    if (targetExists) {
        const choice = await vscode.window.showWarningMessage(
            `"${path.basename(newDocUri.fsPath)}" already exists. Overwrite it?`,
            { modal: true },
            "Overwrite"
        );
        if (choice !== "Overwrite") {
            return;
        }
    }

    const currentNotebook = await loadNotebook(documentToExportUri);

    if (currentNotebook) {
        let markdown = "";

        const cells = currentNotebook.cells;
        cells.forEach((cell) => {
            if (cell.kind === vscode.NotebookCellKind.Markup) {
                markdown += `${cell.value}\n`;
            } else if (cell.kind === vscode.NotebookCellKind.Code) {
                let codeContent = cell.value;
                if (cell.metadata?.['file']) {
                    codeContent = cell.value.replace(/^# from file.*\r?\n/, '');
                }
                const language = cell.languageId || "sparql";
                markdown += `\n${wrapInFencedCodeBlock(codeContent, language)}\n`;
            }
        });
        await vscode.workspace.fs.writeFile(
            newDocUri,
            new TextEncoder().encode(markdown)
        );
    }
};
