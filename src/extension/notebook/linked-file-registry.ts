import * as path from 'path';

/**
 * Tracks linked cell file paths that have been explicitly verified for save-back
 * in the current session (either loaded successfully from disk when the notebook
 * opened, or linked/created interactively by the user).
 *
 * This prevents crafted `.sparqlbook` files with non-existent or unread
 * `cell.metadata.file` entries from silently creating or overwriting workspace
 * files on save / auto-save.
 */
export class LinkedFileRegistry {
    readonly #authorizedByNotebook = new Map<string, Set<string>>();

    authorize(notebookKey: string, resolvedFilePath: string): void {
        const normalizedPath = path.resolve(resolvedFilePath);
        let paths = this.#authorizedByNotebook.get(notebookKey);
        if (!paths) {
            paths = new Set<string>();
            this.#authorizedByNotebook.set(notebookKey, paths);
        }
        paths.add(normalizedPath);
    }

    isAuthorized(notebookKey: string, resolvedFilePath: string): boolean {
        const normalizedPath = path.resolve(resolvedFilePath);
        return this.#authorizedByNotebook.get(notebookKey)?.has(normalizedPath) ?? false;
    }

    clearNotebook(notebookKey: string): void {
        this.#authorizedByNotebook.delete(notebookKey);
    }

    clearAll(): void {
        this.#authorizedByNotebook.clear();
    }
}

export const linkedFileRegistry = new LinkedFileRegistry();
