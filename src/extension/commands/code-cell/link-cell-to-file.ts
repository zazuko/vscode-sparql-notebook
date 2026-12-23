import * as vscode from "vscode";
import * as path from 'path';

export async function linkCellToFile(cell: vscode.NotebookCell) {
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
        filters['SHACL Shapes'] = ['ttl'];
        filters['All Files'] = ['*']
    }
    if (isSPARQL) {
        filters['SPARQL Query'] = ['rq', 'sparql'];
        filters['All Files'] = ['*']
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
            const relativeFilePath = path.relative(path.dirname(activeNotebook.uri.fsPath), filePath).replace(/\\/g, '/');
            const notebookFilePath = activeNotebook.uri.fsPath;
            const notebookFilename = path.basename(activeNotebook.uri.fsPath);
            const notebookPathWithoutFilename = notebookFilePath.replace(new RegExp(`${notebookFilename}$`), '');
            const fileContent = await vscode.workspace.fs.readFile(vscode.Uri.file(notebookPathWithoutFilename + relativeFilePath));

            // Determine language based on file extension
            const ext = path.extname(filePath).toLowerCase();
            const languageId = (ext === '.shacl' || ext === '.ttl') ? 'shacl' : 'sparql';

            const newCell = new vscode.NotebookCellData(vscode.NotebookCellKind.Code, `# from file ${relativeFilePath}\n${(await fileContent).toString()}`, languageId);

            newCell.metadata = {
                file: relativeFilePath
            };
            // Logic to add the notebook cell using the fileContent
            const notebookEdit = vscode.NotebookEdit.replaceCells(new vscode.NotebookRange(cell.index, cell.index + 1), [newCell]);
            const edit = new vscode.WorkspaceEdit();
            edit.set(activeNotebook.uri, [notebookEdit]);
            vscode.workspace.applyEdit(edit);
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
        filters['SHACL Shapes'] = ['ttl'];
        filters['All Files'] = ['*']
    }
    if (isSPARQL) {
        filters['SPARQL Query'] = ['rq', 'sparql'];
        filters['All Files'] = ['*']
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
        const initialContent = Buffer.from('# SPARQL Query\n');
        await vscode.workspace.fs.writeFile(newFileUri, initialContent);

        // Calculate relative path for the cell metadata
        const notebookDirPath = path.dirname(activeNotebook.uri.fsPath);
        const relativeCellContentFilePath = path.relative(notebookDirPath, newFileUri.fsPath).replace(/\\/g, '/');
        const cellLangageLabel = cell.document.languageId;
        const newCell = new vscode.NotebookCellData(vscode.NotebookCellKind.Code, `# from file ${relativeCellContentFilePath}\n# ${cellLangageLabel}\n`, cell.document.languageId);
        newCell.metadata = {
            file: relativeCellContentFilePath
        };

        const notebookEdit = vscode.NotebookEdit.replaceCells(new vscode.NotebookRange(cell.index, cell.index + 1), [newCell]);
        const edit = new vscode.WorkspaceEdit();
        edit.set(activeNotebook.uri, [notebookEdit]);
        vscode.workspace.applyEdit(edit);

    } catch (error) {
        vscode.window.showErrorMessage(`Error creating file ${newFileUri.fsPath}: ${error}`);
        console.error('Error creating file:', error);
    }
}