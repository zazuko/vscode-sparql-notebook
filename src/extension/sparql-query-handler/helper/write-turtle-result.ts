import { NotebookCellOutput, NotebookCellOutputItem } from "vscode";
import { MimeType } from "../../const/enum/mime-type";
import { wrapInFencedCodeBlock } from "../../notebook/markdown-fence";

/**
 * Creates a NotebookCellOutput containing a Turtle result.
 * The output includes:
 * 1. The Turtle result as plain text.
 * 2. A Markdown-formatted Turtle code block for syntax highlighting (with dynamic fence sizing).
 * 3. The Turtle result as a NotebookCellOutputItem with MIME type 'text/turtle'.
 * 
 * @param resultTTL The Turtle result string to be formatted.
 * @returns A NotebookCellOutput containing the formatted Turtle result.
 */
export function writeTurtleResult(resultTTL: string): NotebookCellOutput {
    return new NotebookCellOutput([
        NotebookCellOutputItem.text(resultTTL, MimeType.plainText),
        NotebookCellOutputItem.text(
            wrapInFencedCodeBlock(resultTTL, "turtle"),
            "text/markdown"
        ),
        NotebookCellOutputItem.text(resultTTL, MimeType.turtle),
    ]);
}
