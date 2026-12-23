import * as vscode from "vscode";

export type SupportedCellLanguage = "sparql" | "shacl";

/**
 * Returns a command handler that inserts a new code cell with the specified
 * language (`sparql` or `shacl`) after the target/selected cell, or at the end
 * of the active notebook.
 */
export function insertCell(languageId: SupportedCellLanguage) {
    return async (cell?: vscode.NotebookCell): Promise<void> => {
        const editor = vscode.window.activeNotebookEditor;
        const notebook = cell?.notebook ?? editor?.notebook;
        if (!notebook) {
            return;
        }

        let insertIndex: number;
        if (cell) {
            insertIndex = cell.index + 1;
        } else if (editor && !editor.selection.isEmpty) {
            insertIndex = editor.selection.end;
        } else {
            insertIndex = notebook.cellCount;
        }

        const cellData = new vscode.NotebookCellData(
            vscode.NotebookCellKind.Code,
            "",
            languageId
        );

        const edit = new vscode.WorkspaceEdit();
        edit.set(notebook.uri, [vscode.NotebookEdit.insertCells(insertIndex, [cellData])]);
        const applied = await vscode.workspace.applyEdit(edit);

        if (applied && editor && editor.notebook === notebook) {
            const newRange = new vscode.NotebookRange(insertIndex, insertIndex + 1);
            editor.selection = newRange;
            editor.revealRange(newRange);
            await vscode.commands.executeCommand("notebook.cell.edit");
        }
    };
}
