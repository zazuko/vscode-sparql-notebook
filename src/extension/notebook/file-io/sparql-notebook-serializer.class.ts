import * as vscode from "vscode";
import { TextDecoder, TextEncoder } from "util";
import { parse as parseToml, stringify as stringifyToml } from "smol-toml";

import { RawNotebookCell } from "./raw-notebook-cell.model";
import { SparqlNotebookCell } from "./sparql-notebook-cell.class";

interface TomlNotebookDocument {
    version?: number;
    cells?: RawNotebookCell[];
}

function hasDisallowedLiteralControlChars(value: string): boolean {
    // TOML literal strings disallow ASCII control characters other than tab (\t), LF (\n), and CR (\r)
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if ((code <= 0x08) || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f) || code === 0x7f) {
            return true;
        }
    }
    return false;
}

/**
 * Escapes a multi-line string as a TOML multi-line basic string (`"""\n..."""`),
 * preserving real newlines for Git diffs while escaping backslashes, `"""`, and control chars.
 */
function formatMultilineBasicString(value: string): string {
    let escaped = value
        .replace(/\\/g, "\\\\")
        .replace(/"""/g, '""\\"')
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, (ch) => {
            return "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0");
        });

    if (escaped.endsWith('"')) {
        escaped = escaped.slice(0, -1) + '\\"';
    }

    return `"""\n${escaped}"""`;
}

/**
 * Formats a single cell's `value` field for TOML, preferring multi-line literal strings
 * (`'''...'''`) and falling back to multi-line basic strings (`"""..."""`) so multi-line
 * queries and SHACL shapes always keep real newlines for Git diffs.
 */
function formatTomlValue(value: string): string {
    const normalized = value.replace(/\r\n/g, "\n");
    if (!normalized.includes("\n")) {
        return stringifyToml({ value: normalized }).trim().slice("value = ".length);
    }
    if (!normalized.includes("'''") && !normalized.endsWith("'") && !hasDisallowedLiteralControlChars(normalized)) {
        return `'''\n${normalized}'''`;
    }
    return formatMultilineBasicString(normalized);
}

/**
 * Sparql Notebook Serializer
 * This class is responsible for serializing and deserializing the notebook
 */
export class SparqlNotebookSerializer implements vscode.NotebookSerializer {

    /**
     * Implementation of the deserializeNotebook method.
     * Supports both the current TOML format and the legacy JSON array format for backward compatibility.
     *
     * @param content
     * @param _token
     * @returns
     */
    async deserializeNotebook(
        content: Uint8Array,
        _token: vscode.CancellationToken
    ): Promise<vscode.NotebookData> {
        const contents = new TextDecoder().decode(content);
        const trimmed = contents.trimStart();

        if (!trimmed) {
            return new vscode.NotebookData([]);
        }

        const raw = this.isLegacyJson(trimmed)
            ? this.parseLegacyJson(contents)
            : this.parseTomlNotebook(contents);

        const cells = raw.map((item) => {
            return new SparqlNotebookCell(
                item.kind,
                item.value ?? "",
                item.language ?? "sparql",
                item.metadata ? { ...item.metadata } : null
            );
        });

        return new vscode.NotebookData(cells);
    }

    /**
     * Implementation of the serializeNotebook method.
     * Serializes the notebook data to a Git-friendly TOML format using multi-line literal strings.
     *
     * @param data
     * @param _token
     * @returns
     */
    async serializeNotebook(
        data: vscode.NotebookData,
        _token: vscode.CancellationToken
    ): Promise<Uint8Array> {
        const lines: string[] = ["version = 2"];

        for (const cell of data.cells) {
            lines.push("");
            lines.push("[[cells]]");
            lines.push(`kind = ${cell.kind}`);
            lines.push(stringifyToml({ language: cell.languageId }).trim());
            lines.push(`value = ${formatTomlValue(cell.value)}`);

            if (cell.metadata && Object.keys(cell.metadata).length > 0) {
                const metadataToml = stringifyToml({ metadata: cell.metadata }).trim();
                if (metadataToml) {
                    // Rewrite `[metadata]` / `[[metadata.*]]` headers to `[cells.metadata]`
                    const cellMetadataToml = metadataToml.replace(/^(\[+)(metadata(?:\]|\.))/gm, "$1cells.$2");
                    lines.push("");
                    lines.push(cellMetadataToml);
                }
            }
        }

        lines.push("");
        return new TextEncoder().encode(lines.join("\n"));
    }

    private isLegacyJson(trimmed: string): boolean {
        return trimmed.startsWith("[") && !trimmed.startsWith("[[");
    }

    private parseLegacyJson(contents: string): RawNotebookCell[] {
        try {
            const parsed = JSON.parse(contents);
            return Array.isArray(parsed) ? (parsed as RawNotebookCell[]) : [];
        } catch {
            return [];
        }
    }

    private parseTomlNotebook(contents: string): RawNotebookCell[] {
        try {
            const parsed = parseToml(contents) as TomlNotebookDocument;
            return Array.isArray(parsed.cells) ? parsed.cells : [];
        } catch {
            return [];
        }
    }
}
