import { shrink } from "@zazuko/prefixes";
import { PrefixMap } from "../../model/prefix-map";
import { NotebookCellOutputItem } from "vscode";
import { MimeType } from "../../const/enum/mime-type";
import { ParsedSparqlSelectResult, parseSparqlSelectJson } from "./sparql-json-parser";

/**
 * Transforms a SPARQL query result (either a raw JSON string or an already-parsed
 * result object) into a simplified JSON array of objects for Data Table Renderers.
 *
 * @param resultJsonInput - Raw SPARQL JSON string or already-parsed SPARQL result object.
 * @param prefixMap - Optional. A mapping of prefixes used to shorten URIs in the result.
 * @returns A NotebookCellOutputItem containing the DataTable-compatible JSON string.
 */
export function writeDataTableRendererCompatibleJson(
    resultJsonInput: string | ParsedSparqlSelectResult,
    prefixMap: PrefixMap = {}
) {
    const resultJson =
        typeof resultJsonInput === "string"
            ? parseSparqlSelectJson(resultJsonInput)
            : resultJsonInput;

    const rawBindings = Array.isArray(resultJson.results?.bindings)
        ? resultJson.results.bindings
        : [];

    const dtJson = rawBindings
        .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item))
        .map(item => {
            const dtMap = Object.keys(item).reduce((prev, key) => {
                const rawField = item[key];
                if (!rawField || typeof rawField !== "object" || Array.isArray(rawField)) {
                    return prev;
                }
                const fieldTypeValue = rawField as { value?: unknown; type?: unknown };
                if (typeof fieldTypeValue.value !== "string") {
                    return prev;
                }
                let fieldValue = fieldTypeValue.value;

                if (fieldTypeValue.type === "uri") {
                    try {
                        const prefixedValue = shrink(fieldValue, prefixMap);
                        fieldValue = prefixedValue.length > 0 ? prefixedValue : fieldValue;
                    } catch {
                        // Fall back to full IRI if shrinking fails
                    }
                }

                prev.set(key, fieldValue);
                return prev;
            }, new Map<string, string>());

            return Object.fromEntries(dtMap.entries());
        });

    const jsonStringified = JSON.stringify(dtJson, null, "   ");
    return NotebookCellOutputItem.text(jsonStringified, MimeType.json);
}
