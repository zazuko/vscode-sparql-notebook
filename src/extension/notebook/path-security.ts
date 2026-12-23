import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

function isLexicallyWithin(baseDir: string, targetPath: string): boolean {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    const rel = path.relative(resolvedBase, resolvedTarget);
    return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Checks whether `targetPath` is inside `baseDir`, using both lexical path
 * normalization and `fs.realpathSync` (when paths exist) to prevent symlink escapes.
 */
export function isPathWithinDirectory(baseDir: string, targetPath: string): boolean {
    if (!isLexicallyWithin(baseDir, targetPath)) {
        return false;
    }

    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);

    try {
        const realBase = fs.existsSync(resolvedBase) ? fs.realpathSync(resolvedBase) : resolvedBase;
        let current = resolvedTarget;

        while (true) {
            let exists = false;
            try {
                fs.lstatSync(current);
                exists = true;
            } catch (err: unknown) {
                const code = (err as NodeJS.ErrnoException)?.code;
                if (code !== 'ENOENT') {
                    return false;
                }
            }

            if (exists) {
                const realCurrent = fs.realpathSync(current);
                return isLexicallyWithin(realBase, realCurrent);
            }

            const parent = path.dirname(current);
            if (parent === current) {
                return false;
            }
            current = parent;
        }
    } catch {
        return false;
    }
}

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
 * Resolves a relative file path referenced by a notebook cell or query against
 * the notebook's directory, ensuring it is not absolute and does not escape
 * the allowed workspace/notebook root.
 */
export function resolveSafeNotebookPath(notebookUri: vscode.Uri, targetPath: string): string | null {
    if (!targetPath || typeof targetPath !== 'string') {
        return null;
    }

    const normalizedInput = targetPath.replace(/\\/g, '/').trim();
    if (!normalizedInput || normalizedInput.startsWith('/') || path.isAbsolute(normalizedInput)) {
        return null;
    }

    const notebookDirectory = path.dirname(notebookUri.fsPath);
    const allowedRoot = getAllowedNotebookRoot(notebookUri);
    const resolvedTarget = path.resolve(notebookDirectory, normalizedInput);

    if (!isPathWithinDirectory(allowedRoot, resolvedTarget)) {
        return null;
    }

    return resolvedTarget;
}
