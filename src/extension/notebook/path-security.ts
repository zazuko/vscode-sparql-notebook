import * as path from 'path';
import * as vscode from 'vscode';
import {
    ALLOWED_LINKED_FILE_EXTENSIONS,
    hasHiddenPathSegment,
    isAllowedLinkedFileExtension,
    isPathWithinDirectory,
    resolveSafeLinkedFilePath,
} from './path-security-core';

export {
    ALLOWED_LINKED_FILE_EXTENSIONS,
    hasHiddenPathSegment,
    isAllowedLinkedFileExtension,
    isPathWithinDirectory,
    resolveSafeLinkedFilePath,
};

/**
 * Returns the allowed root directory for files referenced by a notebook:
 * the containing workspace folder if the notebook is in a workspace, otherwise
 * the notebook's own directory.
 */
export function getAllowedNotebookRoot(notebookUri: vscode.Uri): string {
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(notebookUri);
    return workspaceFolder ? workspaceFolder.uri.fsPath : path.dirname(notebookUri.fsPath);
}

/**
 * Resolves a relative linked-cell file path referenced by a notebook cell against
 * the notebook's directory, ensuring it is relative, uses an allowlisted SPARQL/SHACL
 * extension, contains no hidden/dot segments, and stays within the allowed
 * workspace/notebook root (including after symlink resolution).
 */
export function resolveSafeNotebookPath(notebookUri: vscode.Uri, targetPath: string): string | null {
    const notebookDirectory = path.dirname(notebookUri.fsPath);
    const allowedRoot = getAllowedNotebookRoot(notebookUri);
    return resolveSafeLinkedFilePath(notebookDirectory, allowedRoot, targetPath);
}
