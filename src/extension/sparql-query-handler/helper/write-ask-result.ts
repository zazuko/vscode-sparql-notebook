import { NotebookCellOutput, NotebookCellOutputItem } from "vscode";
import { writeJson } from "./write-json";
import { MimeType } from "../../const/enum/mime-type";
import { parseSparqlAskJson } from "./sparql-json-parser";

export function writeAskResult(resultJson: string): NotebookCellOutput {
    const parsedResult = parseSparqlAskJson(resultJson);
    const outputItem = new NotebookCellOutput([
        writeJson(JSON.stringify(parsedResult, null, 4)),
        NotebookCellOutputItem.json(
            parsedResult,
            MimeType.sparqlResultsJson
        ),
    ]);
    return outputItem;
}
