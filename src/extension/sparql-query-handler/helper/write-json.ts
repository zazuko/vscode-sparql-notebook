import { NotebookCellOutputItem } from "vscode";
import { wrapInFencedCodeBlock } from "../../notebook/markdown-fence";

/**
 * Writes a JSON string as a NotebookCellOutputItem formatted in Markdown.
 * Uses a dynamically sized backtick fence to prevent Markdown fence-breakout injection.
 * 
 * @param jsonResult The JSON string to be formatted.
 * @returns A NotebookCellOutputItem containing the formatted JSON string as Markdown.
 */
export function writeJson(jsonResult: string): NotebookCellOutputItem {
    return NotebookCellOutputItem.text(
        wrapInFencedCodeBlock(jsonResult, "json"),
        "text/markdown"
    );
}
