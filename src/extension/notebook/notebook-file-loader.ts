
import { RelativePattern, Uri, window, workspace } from 'vscode';
import * as path from 'path';
import { FileEndpoint } from '../endpoint/file-endpoint/file-endpoint';
import { getAllowedNotebookRoot, hasHiddenPathSegment, isPathWithinDirectory } from './path-security';

export class NotebookFileLoader {

    public async loadFileToStore(filePathPattern: string, fileEndpoint: FileEndpoint, notebookUri?: Uri): Promise<void> {
        const fileUri: Uri[] = [];
        const normalizedInput = filePathPattern.replace(/\\/g, '/').trim();

        if (!normalizedInput || normalizedInput.startsWith('/') || path.isAbsolute(normalizedInput)) {
            window.showErrorMessage(`Blocked loading file with absolute path: ${filePathPattern}`);
            return;
        }

        if (!notebookUri) {
            window.showErrorMessage('Notebook URI is required for relative paths');
            return;
        }

        const notebookDirectory = path.dirname(notebookUri.fsPath);
        const allowedRoot = getAllowedNotebookRoot(notebookUri);
        const normalizedPattern = path.resolve(notebookDirectory, normalizedInput);

        if (!isPathWithinDirectory(allowedRoot, normalizedPattern) || hasHiddenPathSegment(allowedRoot, normalizedPattern)) {
            window.showErrorMessage(`Blocked loading file outside workspace/notebook directory or inside hidden folder: ${filePathPattern}`);
            return;
        }

        const fileName = path.basename(normalizedPattern);
        const directory = path.dirname(normalizedPattern);

        const relativePattern = new RelativePattern(directory, fileName);
        const files = await workspace.findFiles(relativePattern);

        const safeFiles = files.filter(
            uri => isPathWithinDirectory(allowedRoot, uri.fsPath) && !hasHiddenPathSegment(allowedRoot, uri.fsPath)
        );
        fileUri.push(...safeFiles);
        if (safeFiles.length === 0) {
            window.showErrorMessage(`No files found for pattern ${filePathPattern}`);
        }

        for (const uri of fileUri) {
            await fileEndpoint.addFile(uri);
        };
    }
}
