import * as fs from 'fs';
import * as path from 'path';

export const ALLOWED_LINKED_FILE_EXTENSIONS = new Set([
    '.rq',
    '.sparql',
    '.ttl',
    '.shacl',
]);

function isLexicallyWithin(baseDir: string, targetPath: string): boolean {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    const rel = path.relative(resolvedBase, resolvedTarget);
    return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Returns true if `targetPath` is the base directory itself or traverses/ends at
 * any hidden path segment (starting with `.`, such as `.git`, `.vscode`, `.env`)
 * inside `baseDir`.
 */
export function hasHiddenPathSegment(baseDir: string, targetPath: string): boolean {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    const rel = path.relative(resolvedBase, resolvedTarget);
    if (!rel || rel === '.' || rel === '..' || path.isAbsolute(rel)) {
        return true;
    }
    const segments = rel.split(path.sep).filter(Boolean);
    return segments.some((segment) => segment.startsWith('.'));
}

/**
 * Returns true if `filePath` uses an allowlisted SPARQL/SHACL linked-file extension.
 */
export function isAllowedLinkedFileExtension(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return ALLOWED_LINKED_FILE_EXTENSIONS.has(ext);
}

/**
 * Resolves the real path of `targetPath` (or its deepest existing ancestor plus remaining
 * relative segments) to detect symlink escapes and symlink redirections.
 */
function resolveRealTargetPath(targetPath: string): string | null {
    const resolvedTarget = path.resolve(targetPath);
    let current = resolvedTarget;
    const trailingSegments: string[] = [];

    try {
        while (true) {
            let exists = false;
            try {
                fs.lstatSync(current);
                exists = true;
            } catch (err: unknown) {
                const code = (err as NodeJS.ErrnoException)?.code;
                if (code !== 'ENOENT') {
                    return null;
                }
            }

            if (exists) {
                const realCurrent = fs.realpathSync(current);
                return trailingSegments.length > 0
                    ? path.join(realCurrent, ...trailingSegments.reverse())
                    : realCurrent;
            }

            const parent = path.dirname(current);
            if (parent === current) {
                return null;
            }
            trailingSegments.push(path.basename(current));
            current = parent;
        }
    } catch {
        return null;
    }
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
    try {
        const realBase = fs.existsSync(resolvedBase) ? fs.realpathSync(resolvedBase) : resolvedBase;
        const realTarget = resolveRealTargetPath(targetPath);
        if (!realTarget) {
            return false;
        }
        return isLexicallyWithin(realBase, realTarget);
    } catch {
        return false;
    }
}

/**
 * Resolves a relative linked-cell file path against `notebookDir`, ensuring:
 * - It is relative (non-empty, no null bytes, not absolute)
 * - Both its lexical path and resolved realpath stay within `allowedRoot`
 * - Neither its lexical path nor its resolved realpath contains hidden/dot segments
 *   (blocking `.vscode`, `.git`, `.env`, etc.)
 * - Both its lexical path and resolved realpath have an allowlisted SPARQL/SHACL extension
 */
export function resolveSafeLinkedFilePath(
    notebookDir: string,
    allowedRoot: string,
    targetPath: string
): string | null {
    if (!targetPath || typeof targetPath !== 'string' || targetPath.includes('\0')) {
        return null;
    }

    const normalizedInput = targetPath.replace(/\\/g, '/').trim();
    if (!normalizedInput || normalizedInput.startsWith('/') || path.isAbsolute(normalizedInput)) {
        return null;
    }

    const resolvedTarget = path.resolve(notebookDir, normalizedInput);
    if (!isPathWithinDirectory(allowedRoot, resolvedTarget)) {
        return null;
    }

    if (hasHiddenPathSegment(allowedRoot, resolvedTarget)) {
        return null;
    }

    if (!isAllowedLinkedFileExtension(resolvedTarget)) {
        return null;
    }

    // Re-check hidden segments and extension against the canonical real path to prevent
    // intra-workspace symlinks (e.g. query.sparql -> ../.vscode/tasks.json).
    const resolvedBase = path.resolve(allowedRoot);
    try {
        const realBase = fs.existsSync(resolvedBase) ? fs.realpathSync(resolvedBase) : resolvedBase;
        const realTarget = resolveRealTargetPath(resolvedTarget);
        if (!realTarget) {
            return null;
        }
        if (hasHiddenPathSegment(realBase, realTarget) || !isAllowedLinkedFileExtension(realTarget)) {
            return null;
        }
    } catch {
        return null;
    }

    return resolvedTarget;
}
