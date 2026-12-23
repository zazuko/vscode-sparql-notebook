import * as vscode from "vscode";
import * as path from 'path';
import { resolveSafeNotebookPath } from "../../notebook/path-security";
import { linkedFileRegistry } from "../../notebook/linked-file-registry";

export async function linkCellToFile(cell: vscode.NotebookCell) {
    if (!vscode.workspace.isTrusted) {
        vscode.window.showErrorMessage('Linking notebook cells to files is disabled in untrusted workspaces.');
        return;
    }

    const activeNotebook = cell.notebook;

    const isSHACL = cell.document.languageId === 'shacl';
    const isSPARQL = cell.document.languageId === 'sparql';

    if (!activeNotebook) {
        console.warn('No active notebook');
        return;
    }

    if (!isSHACL && !isSPARQL) {
        console.warn('Not a SHACL or SPARQL cell');
        return;
    }



    const CREATE_NEW = isSPARQL ? '$(add) Create new query file' : '$(add) Create new SHACL file';
    const SELECT_EXISTING = isSPARQL ? '$(file) Select existing query file' : '$(file) Select existing SHACL file';
    const placeHolder = isSPARQL ? 'Select an existing SPARQL query file or create a new one' : 'Select an existing SHACL file or create a new one'
    const choice = await vscode.window.showQuickPick([SELECT_EXISTING, CREATE_NEW], {
        placeHolder
    });

    if (!choice) {
        return;
    }

    if (choice === SELECT_EXISTING) {
        await selectExistingFile(cell, activeNotebook);
    } else if (choice === CREATE_NEW) {
        await createNewFile(cell, activeNotebook);
    }
}

async function selectExistingFile(cell: vscode.NotebookCell, _activeNotebook: vscode.NotebookDocument) {
    const isSHACL = cell.document.languageId === 'shacl';
    const isSPARQL = cell.document.languageId === 'sparql';

    const saveLabel = isSPARQL ? 'Save Query' : isSHACL ? 'Save SHACL Shape' : '';
    const filters: Record<string, string[]> = {};
    if (isSHACL) {
        filters['SHACL Shapes'] = ['ttl', 'shacl'];
    }
    if (isSPARQL) {
        filters['SPARQL Query'] = ['rq', 'sparql'];
    }
    const options = {
        canSelectFiles: true,
        canSelectMany: false,
        filters,
        saveLabel,
        title: 'Link Cell to New File'
    };

    const fileUri = await vscode.window.showOpenDialog(options);
    if (fileUri && fileUri.length > 0) {
        const filePath = fileUri[0].fsPath;
        const activeNotebook = vscode.window.activeNotebookEditor?.notebook;
        if (!activeNotebook) {
            console.warn('No active notebook');
            return;
        }
        try {
            const notebookDirPath = path.dirname(activeNotebook.uri.fsPath);
            const relativeFilePath = path.relative(notebookDirPath, filePath).replace(/\\/g, '/');
            const resolvedFilePath = resolveSafeNotebookPath(activeNotebook.uri, relativeFilePath);
            if (!resolvedFilePath) {
                vscode.window.showErrorMessage(
                    `Blocked linking file (must be a non-hidden .rq/.sparql/.ttl/.shacl file within the workspace): ${filePath}`
                );
                return;
            }
            const safeRelativePath = path.relative(notebookDirPath, resolvedFilePath).replace(/\\/g, '/');
            const fileContent = await vscode.workspace.fs.readFile(vscode.Uri.file(resolvedFilePath));

            // Determine language based on file extension
            const ext = path.extname(resolvedFilePath).toLowerCase();
            const languageId = (ext === '.shacl' || ext === '.ttl') ? 'shacl' : 'sparql';

            const newCell = new vscode.NotebookCellData(vscode.NotebookCellKind.Code, `# from file ${safeRelativePath}\n${fileContent.toString()}`, languageId);

            newCell.metadata = {
                file: safeRelativePath
            };
            // Logic to add the notebook cell using the fileContent
            const notebookEdit = vscode.NotebookEdit.replaceCells(new vscode.NotebookRange(cell.index, cell.index + 1), [newCell]);
            const edit = new vscode.WorkspaceEdit();
            edit.set(activeNotebook.uri, [notebookEdit]);
            const applied = await vscode.workspace.applyEdit(edit);
            if (applied) {
                linkedFileRegistry.authorize(activeNotebook.uri.toString(), resolvedFilePath);
            }
        } catch (error) {
            // Handle file read error
            vscode.window.showErrorMessage(`Error reading file ${filePath}: ${error}`);
            console.error('Error reading file:', error);
        }

    } else {
        // User cancelled the file open dialog
        // Handle accordingly
    }
}

async function createNewFile(cell: vscode.NotebookCell, activeNotebook: vscode.NotebookDocument) {
    const isSHACL = cell.document.languageId === 'shacl';
    const isSPARQL = cell.document.languageId === 'sparql';

    const notebookDir = vscode.Uri.file(path.dirname(activeNotebook.uri.fsPath));
    const defaultUri = vscode.Uri.joinPath(notebookDir, isSPARQL ? 'query.rq' : isSHACL ? 'shape.ttl' : '');

    const saveLabel = isSPARQL ? 'Create Query' : isSHACL ? 'Create SHACL Shape' : '';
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
        title: 'Create New File'
    });

    if (!newFileUri) {
        return; // User cancelled
    }

    try {
        // Calculate relative path for the cell metadata and validate workspace/notebook root
        const notebookDirPath = path.dirname(activeNotebook.uri.fsPath);
        const relativeCellContentFilePath = path.relative(notebookDirPath, newFileUri.fsPath).replace(/\\/g, '/');
        const resolvedFilePath = resolveSafeNotebookPath(activeNotebook.uri, relativeCellContentFilePath);
        if (!resolvedFilePath) {
            vscode.window.showErrorMessage(
                `Blocked creating linked file (must be a non-hidden .rq/.sparql/.ttl/.shacl file within the workspace): ${newFileUri.fsPath}`
            );
            return;
        }
        const safeRelativePath = path.relative(notebookDirPath, resolvedFilePath).replace(/\\/g, '/');

        const initialContent = Buffer.from('# SPARQL Query\n');
        await vscode.workspace.fs.writeFile(vscode.Uri.file(resolvedFilePath), initialContent);

        const cellLangageLabel = cell.document.languageId;
        const newCell = new vscode.NotebookCellData(vscode.NotebookCellKind.Code, `# from file ${safeRelativePath}\n# ${cellLangageLabel}\n`, cell.document.languageId);
        newCell.metadata = {
            file: safeRelativePath
        };

        const notebookEdit = vscode.NotebookEdit.replaceCells(new vscode.NotebookRange(cell.index, cell.index + 1), [newCell]);
        const edit = new vscode.WorkspaceEdit();
        edit.set(activeNotebook.uri, [notebookEdit]);
        const applied = await vscode.workspace.applyEdit(edit);
        if (applied) {
            linkedFileRegistry.authorize(activeNotebook.uri.toString(), resolvedFilePath);
        }

    } catch (error) {
        vscode.window.showErrorMessage(`Error creating file ${newFileUri.fsPath}: ${error}`);
        console.error('Error creating file:', error);
    }
}