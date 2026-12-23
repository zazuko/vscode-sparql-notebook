import * as vscode from "vscode";
import * as path from 'path';
import { resolveSafeNotebookPath } from "../../notebook/path-security";
import { linkedFileRegistry } from "../../notebook/linked-file-registry";

export async function saveCellToFile(cell: vscode.NotebookCell) {
    if (!vscode.workspace.isTrusted) {
        vscode.window.showErrorMessage('Saving notebook cells to files is disabled in untrusted workspaces.');
        return;
    }

    const activeNotebook = cell.notebook;

    if (!activeNotebook) {
        console.warn('No active notebook');
        return;
    }

    const isSHACL = cell.document.languageId === 'shacl';
    const isSPARQL = cell.document.languageId === 'sparql';

    const notebookDir = vscode.Uri.file(path.dirname(activeNotebook.uri.fsPath));
    const defaultUri = vscode.Uri.joinPath(notebookDir, isSPARQL ? 'query.rq' : isSHACL ? 'shape.ttl' : '');

    const saveLabel = isSPARQL ? 'Save Query' : isSHACL ? 'Save SHACL Shape' : '';
    const filters: Record<string, string[]> = {};
    if (isSHACL) {
        filters['SHACL Shapes'] = ['ttl', 'shacl'];
    }
    if (isSPARQL) {
        filters['SPARQL Query'] = ['rq', 'sparql'];
    }

    const newFileUri = await vscode.window.showSaveDialog({
        defaultUri: defaultUri,
        filters,
        saveLabel,
        title: 'Save Cell to New File'
    });

    if (!newFileUri) {
        return; // User cancelled
    }

    try {
        // Validate destination against workspace/notebook root, hidden segments, and allowed extensions
        const notebookDirPath = path.dirname(activeNotebook.uri.fsPath);
        const relativeSparqlFilePath = path.relative(notebookDirPath, newFileUri.fsPath).replace(/\\/g, '/');
        const resolvedFilePath = resolveSafeNotebookPath(activeNotebook.uri, relativeSparqlFilePath);
        if (!resolvedFilePath) {
            vscode.window.showErrorMessage(
                `Blocked saving linked file (must be a non-hidden .rq/.sparql/.ttl/.shacl file within the workspace): ${newFileUri.fsPath}`
            );
            return;
        }
        const safeRelativePath = path.relative(notebookDirPath, resolvedFilePath).replace(/\\/g, '/');

        const cellContent = cell.document.getText();
        const contentBuffer = Buffer.from(cellContent, 'utf-8');
        await vscode.workspace.fs.writeFile(vscode.Uri.file(resolvedFilePath), contentBuffer);

        const newCell = new vscode.NotebookCellData(cell.kind, cellContent, cell.document.languageId);
        // preserve the old metadata but update the file property
        newCell.metadata = {
            ...cell.metadata,
            file: safeRelativePath
        };
        newCell.outputs = cell.outputs.map(out => new vscode.NotebookCellOutput(out.items.map(item => new vscode.NotebookCellOutputItem(item.data, item.mime)), out.metadata));

        const notebookEdit = vscode.NotebookEdit.replaceCells(new vscode.NotebookRange(cell.index, cell.index + 1), [newCell]);
        const edit = new vscode.WorkspaceEdit();
        edit.set(activeNotebook.uri, [notebookEdit]);
        const applied = await vscode.workspace.applyEdit(edit);
        if (applied) {
            linkedFileRegistry.authorize(activeNotebook.uri.toString(), resolvedFilePath);
        }
    } catch (error) {
        vscode.window.showErrorMessage(`Error saving to file ${newFileUri.fsPath}: ${error}`);
        console.error('Error saving file:', error);
    }
}
