import { PrefixMap } from "../model/prefix-map";

const SPARQL_PREFIX_REGEX = /(?:^|\s)PREFIX\s+([^\s:]*)\s*:\s*<([^>\s]+)>/gi;
const TURTLE_PREFIX_REGEX = /(?:^|\s)@prefix\s+([^\s:]*)\s*:\s*<([^>\s]+)>\s*\./gi;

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
            prefixes[match[1]] = match[2];
        }
    }

    SPARQL_PREFIX_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SPARQL_PREFIX_REGEX.exec(cleaned)) !== null) {
        prefixes[match[1]] = match[2];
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
        for (const [prefix, uri] of Object.entries(map)) {
            merged[prefix] = uri;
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
