import { PrefixMap } from "../model/prefix-map";

const SPARQL_PREFIX_REGEX = /(?:^|\s)PREFIX\s+([^\s:]*)\s*:\s*<([^>\s]+)>/gi;
const TURTLE_PREFIX_REGEX = /(?:^|\s)@prefix\s+([^\s:]*)\s*:\s*<([^>\s]+)>\s*\./gi;

const FORBIDDEN_PREFIX_KEYS = new Set([
    "__proto__",
    "constructor",
    "prototype",
    "toString",
    "valueOf",
    "hasOwnProperty",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toLocaleString",
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__",
]);

/**
 * Returns true if `key` is a safe prefix name that cannot pollute or shadow
 * `Object.prototype` properties. Empty string (`""`) is allowed for the default
 * SPARQL/Turtle prefix (`PREFIX : <...>`).
 */
export function isSafePrefixKey(key: string): boolean {
    if (typeof key !== "string") {
        return false;
    }
    return !FORBIDDEN_PREFIX_KEYS.has(key);
}

/**
 * Default prefixes included in newly created SHACL cells when not already
 * declared in the notebook.
 */
export const DEFAULT_SHACL_PREFIXES: PrefixMap = {
    sh: "http://www.w3.org/ns/shacl#",
    xsd: "http://www.w3.org/2001/XMLSchema#",
    rdfs: "http://www.w3.org/2000/01/rdf-schema#",
};

/**
 * Strips full-line `#` comments from SPARQL or Turtle/SHACL text.
 */
function stripCommentLines(text: string): string {
    return text
        .split(/\r?\n/)
        .filter((line) => !line.trimStart().startsWith("#"))
        .join("\n");
}

/**
 * Extracts prefix declarations from a SPARQL or SHACL/Turtle text block.
 *
 * - For `shacl` cells, both Turtle `@prefix name: <uri> .` and SPARQL `PREFIX name: <uri>`
 *   declarations are recognized.
 * - For `sparql` cells (and default), SPARQL `PREFIX name: <uri>` declarations are recognized.
 */
export function extractPrefixesFromText(text: string, languageId: string = "sparql"): PrefixMap {
    const prefixes: PrefixMap = {};
    if (!text) {
        return prefixes;
    }

    const cleaned = stripCommentLines(text);

    if (languageId === "shacl") {
        TURTLE_PREFIX_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = TURTLE_PREFIX_REGEX.exec(cleaned)) !== null) {
            if (isSafePrefixKey(match[1])) {
                prefixes[match[1]] = match[2];
            }
        }
    }

    SPARQL_PREFIX_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SPARQL_PREFIX_REGEX.exec(cleaned)) !== null) {
        if (isSafePrefixKey(match[1])) {
            prefixes[match[1]] = match[2];
        }
    }

    return prefixes;
}

/**
 * Merges multiple PrefixMap objects in order; later entries override earlier ones
 * for the same prefix name.
 */
export function mergePrefixMaps(...maps: PrefixMap[]): PrefixMap {
    const merged: PrefixMap = {};
    for (const map of maps) {
        if (!map || typeof map !== "object") {
            continue;
        }
        for (const [prefix, uri] of Object.entries(map)) {
            if (isSafePrefixKey(prefix) && typeof uri === "string") {
                merged[prefix] = uri;
            }
        }
    }
    return merged;
}

/**
 * Formats a PrefixMap into prefix declarations for the given cell language.
 *
 * Returns an empty string when `prefixes` has no entries.
 */
export function formatPrefixDeclarations(prefixes: PrefixMap, languageId: string): string {
    const entries = Object.entries(prefixes);
    if (entries.length === 0) {
        return "";
    }

    const lines = entries.map(([prefix, uri]) =>
        languageId === "shacl"
            ? `@prefix ${prefix}: <${uri}> .`
            : `PREFIX ${prefix}: <${uri}>`
    );

    return `${lines.join("\n")}\n\n`;
}

/**
 * Returns the prefixes to pre-populate into a newly created empty cell of the
 * given language. For `shacl` cells, ensures `DEFAULT_SHACL_PREFIXES` (`sh`,
 * `xsd`, `rdfs`) are present without overwriting existing notebook prefixes.
 */
export function getInitialPrefixesForCell(notebookPrefixes: PrefixMap, languageId: string): PrefixMap {
    if (languageId !== "shacl") {
        return { ...notebookPrefixes };
    }

    const result: PrefixMap = mergePrefixMaps(notebookPrefixes);
    for (const [prefix, uri] of Object.entries(DEFAULT_SHACL_PREFIXES)) {
        if (!Object.prototype.hasOwnProperty.call(result, prefix)) {
            result[prefix] = uri;
        }
    }
    return result;
}

const LINE_SPARQL_PREFIX_REGEX = /^(\s*)PREFIX\s+([^\s:]*)\s*:\s*<([^>\s]+)>(\s*(?:#.*)?)$/i;
const LINE_TURTLE_PREFIX_REGEX = /^(\s*)@prefix\s+([^\s:]*)\s*:\s*<([^>\s]+)>\s*\.(\s*(?:#.*)?)$/i;

/**
 * Converts prefix declarations in `text` to match `targetLanguageId` (`"sparql"` or `"shacl"`),
 * preserving all other lines, comments, and query/shape content.
 */
export function convertPrefixDeclarations(text: string, targetLanguageId: string): string {
    if (!text) {
        return text;
    }

    const lineEnding = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);

    const convertedLines = lines.map((line) => {
        if (line.trimStart().startsWith("#")) {
            return line;
        }

        if (targetLanguageId === "shacl") {
            const match = LINE_SPARQL_PREFIX_REGEX.exec(line);
            if (match) {
                const [, indent, prefix, uri, trailing] = match;
                return `${indent}@prefix ${prefix}: <${uri}> .${trailing}`;
            }
        } else if (targetLanguageId === "sparql") {
            const match = LINE_TURTLE_PREFIX_REGEX.exec(line);
            if (match) {
                const [, indent, prefix, uri, trailing] = match;
                return `${indent}PREFIX ${prefix}: <${uri}>${trailing}`;
            }
        }

        return line;
    });

    return convertedLines.join(lineEnding);
}

/**
 * Ensures a SHACL cell declares `DEFAULT_SHACL_PREFIXES` (`sh`, `xsd`, `rdfs`),
 * inserting any missing ones right after the existing prefix block (or at the
 * top of the cell if none exist).
 */
export function ensureDefaultShaclPrefixes(text: string): string {
    const existing = extractPrefixesFromText(text, "shacl");
    const missingLines: string[] = [];

    for (const [prefix, uri] of Object.entries(DEFAULT_SHACL_PREFIXES)) {
        if (!Object.prototype.hasOwnProperty.call(existing, prefix)) {
            missingLines.push(`@prefix ${prefix}: <${uri}> .`);
        }
    }

    if (missingLines.length === 0) {
        return text;
    }

    if (text.trim() === "") {
        return `${missingLines.join("\n")}\n\n`;
    }

    const lineEnding = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);

    let lastPrefixLineIndex = -1;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trimStart().startsWith("#") &&
            (LINE_TURTLE_PREFIX_REGEX.test(line) || LINE_SPARQL_PREFIX_REGEX.test(line))) {
            lastPrefixLineIndex = i;
        }
    }

    if (lastPrefixLineIndex >= 0) {
        lines.splice(lastPrefixLineIndex + 1, 0, ...missingLines);
        return lines.join(lineEnding);
    }

    return `${missingLines.join(lineEnding)}${lineEnding}${lineEnding}${text}`;
}

const ENDPOINT_COMMENT_REGEX = /\[endpoint=.*\]/;

/**
 * Extracts `# [endpoint=...]` comment lines from a cell's text.
 */
export function extractEndpointLines(text: string): string[] {
    if (!text) {
        return [];
    }

    return text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith("#") && ENDPOINT_COMMENT_REGEX.test(line));
}
