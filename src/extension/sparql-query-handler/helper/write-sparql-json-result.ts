import { NotebookCellOutput, NotebookCellOutputItem } from "vscode";
import { PrefixMap } from "../../model/prefix-map";
import { writeJson } from "./write-json";
import { MimeType } from "../../const/enum/mime-type";
import { writeDataTableRendererCompatibleJson } from "./write-data-table-renderer-compatible-json";
import { parseSparqlSelectJson } from "./sparql-json-parser";

/**
 * Writes a SPARQL query result in JSON format as a NotebookCellOutput.
 * Parses the incoming JSON exactly once and shares the parsed representation across:
 * 1. A JSON string formatted for Markdown syntax highlighting.
 * 2. A JSON object for the custom SPARQL results renderer.
 * 3. A DataTable-compatible JSON string for rendering in data tables.
 *
 * @param resultJson - The raw SPARQL query result in JSON format.
 * @param prefixMap - Optional. A mapping of prefixes used to shorten URIs in the result.
 * @returns A NotebookCellOutput containing the formatted outputs.
 */
export function writeSparqlJsonResult(resultJson: string, prefixMap: PrefixMap = {}): NotebookCellOutput {
    const parsedResult = parseSparqlSelectJson(resultJson);

    const outputItem = new NotebookCellOutput([
        writeJson(JSON.stringify(parsedResult, null, 4)),
        NotebookCellOutputItem.json(
            parsedResult,
            MimeType.sparqlResultsJson
        ),
        writeDataTableRendererCompatibleJson(parsedResult, prefixMap)
    ]);
    outputItem.metadata = { prefixMap };
    return outputItem;
}
