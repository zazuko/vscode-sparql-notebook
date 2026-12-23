import * as vscode from "vscode";
import { TextDecoder, TextEncoder } from "util";
import { parseMarkdownSections, wrapInFencedCodeBlock } from "../markdown-fence";

/**
 * Markdown Notebook Serializer
 *
 * This class is responsible for serializing and deserializing markdown files as notebooks.
 * It parses markdown content and converts fenced code blocks with 'sparql' or 'shacl'
 * language identifiers into executable code cells.
 */
export class MarkdownNotebookSerializer implements vscode.NotebookSerializer {

    /**
     * Implementation of the deserializeNotebook method.
     * Converts markdown content into notebook cells.
     *
     * @param content - The raw file content
     * @param _token - Cancellation token
     * @returns NotebookData with parsed cells
     */
    async deserializeNotebook(
        content: Uint8Array,
        _token: vscode.CancellationToken
    ): Promise<vscode.NotebookData> {
        const markdownContent = new TextDecoder().decode(content);
        const sections = parseMarkdownSections(markdownContent);

        const cells: vscode.NotebookCellData[] = sections.map(section => {
            if (section.type === 'code') {
                return new vscode.NotebookCellData(
                    vscode.NotebookCellKind.Code,
                    section.content,
                    section.language || 'sparql'
                );
            } else {
                return new vscode.NotebookCellData(
                    vscode.NotebookCellKind.Markup,
                    section.content,
                    'markdown'
                );
            }
        });

        return new vscode.NotebookData(cells);
    }

    /**
     * Implementation of the serializeNotebook method.
     * Converts notebook cells back to markdown format, dynamically sizing code fences
     * so content containing backtick fences cannot break out of code blocks.
     *
     * @param data - The notebook data to serialize
     * @param _token - Cancellation token
     * @returns Serialized markdown content
     */
    async serializeNotebook(
        data: vscode.NotebookData,
        _token: vscode.CancellationToken
    ): Promise<Uint8Array> {
        const parts: string[] = [];

        for (const cell of data.cells) {
            if (cell.kind === vscode.NotebookCellKind.Code) {
                const language = cell.languageId || 'sparql';
                parts.push(wrapInFencedCodeBlock(cell.value, language));
                parts.push('');
            } else {
                parts.push(cell.value);
                parts.push('');
            }
        }

        // Join with newlines and trim trailing whitespace
        const markdown = parts.join('\n').replace(/\n+$/, '\n');

        return new TextEncoder().encode(markdown);
    }
}
