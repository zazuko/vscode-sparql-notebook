import * as vscode from "vscode";
import { PrefixMap } from "../model/prefix-map";
import { extractPrefixesFromText, formatPrefixDeclarations, mergePrefixMaps } from "./prefix-utils";

const SUPPORTED_CELL_LANGUAGES = new Set(["sparql", "shacl"]);

/**
 * Tracks prefix declarations across all SPARQL and SHACL cells in open notebooks
 * and pre-populates newly created empty code cells with those prefixes.
 */
export class NotebookPrefixTracker implements vscode.Disposable {
    readonly #notebookPrefixes = new Map<string, PrefixMap>();
    readonly #supportedNotebookTypes: Set<string>;
    readonly #disposables: vscode.Disposable[] = [];

    constructor(supportedNotebookTypes: string[]) {
        this.#supportedNotebookTypes = new Set(supportedNotebookTypes);

        // Scan notebooks that are already open when the extension activates
        for (const notebook of vscode.workspace.notebookDocuments) {
            this.updateFromNotebook(notebook);
        }

        this.#disposables.push(
            vscode.workspace.onDidOpenNotebookDocument((notebook) => {
                this.updateFromNotebook(notebook);
            }),
            vscode.workspace.onDidCloseNotebookDocument((notebook) => {
                this.removeNotebook(notebook);
            }),
            vscode.workspace.onDidChangeNotebookDocument((event) => {
                void this.handleNotebookChange(event);
            }),
            vscode.workspace.onDidChangeTextDocument((event) => {
                this.handleTextDocumentChange(event);
            })
        );
    }

    /**
     * Returns the currently tracked prefixes for the given notebook.
     */
    getPrefixes(notebook: vscode.NotebookDocument): PrefixMap {
        return this.#notebookPrefixes.get(notebook.uri.toString()) ?? {};
    }

    /**
     * Scans all SPARQL and SHACL code cells in the notebook and updates the tracked prefixes.
     */
    updateFromNotebook(notebook: vscode.NotebookDocument): PrefixMap {
        if (!this.#isSupportedNotebook(notebook)) {
            return {};
        }

        const cellPrefixMaps: PrefixMap[] = [];
        for (const cell of notebook.getCells()) {
            if (
                cell.kind === vscode.NotebookCellKind.Code &&
                SUPPORTED_CELL_LANGUAGES.has(cell.document.languageId)
            ) {
                cellPrefixMaps.push(
                    extractPrefixesFromText(cell.document.getText(), cell.document.languageId)
                );
            }
        }

        const combined = mergePrefixMaps(...cellPrefixMaps);
        this.#notebookPrefixes.set(notebook.uri.toString(), combined);
        return combined;
    }

    /**
     * Removes tracked prefixes for a closed notebook.
     */
    removeNotebook(notebook: vscode.NotebookDocument): void {
        this.#notebookPrefixes.delete(notebook.uri.toString());
    }

    /**
     * Handles notebook structure changes: pre-populates newly added empty SPARQL/SHACL
     * code cells with the notebook's tracked prefixes, then refreshes tracked prefixes.
     */
    async handleNotebookChange(event: vscode.NotebookDocumentChangeEvent): Promise<void> {
        if (!this.#isSupportedNotebook(event.notebook)) {
            return;
        }

        const config = vscode.workspace.getConfiguration("sparqlbook");
        const preservePrefixes = config.get<boolean>("preservePrefixes", true);

        if (preservePrefixes) {
            const existingPrefixes = this.#notebookPrefixes.has(event.notebook.uri.toString())
                ? this.getPrefixes(event.notebook)
                : this.updateFromNotebook(event.notebook);

            if (Object.keys(existingPrefixes).length > 0) {
                const edit = new vscode.WorkspaceEdit();
                let hasEdits = false;

                for (const change of event.contentChanges) {
                    for (const cell of change.addedCells) {
                        if (
                            cell.kind === vscode.NotebookCellKind.Code &&
                            SUPPORTED_CELL_LANGUAGES.has(cell.document.languageId) &&
                            cell.document.getText().trim() === ""
                        ) {
                            const prefixBlock = formatPrefixDeclarations(
                                existingPrefixes,
                                cell.document.languageId
                            );
                            if (prefixBlock) {
                                edit.insert(cell.document.uri, new vscode.Position(0, 0), prefixBlock);
                                hasEdits = true;
                            }
                        }
                    }
                }

                if (hasEdits) {
                    await vscode.workspace.applyEdit(edit);
                }
            }
        }

        this.updateFromNotebook(event.notebook);
    }

    /**
     * Refreshes tracked prefixes when a notebook cell's text is edited.
     */
    handleTextDocumentChange(event: vscode.TextDocumentChangeEvent): void {
        if (event.document.uri.scheme !== "vscode-notebook-cell") {
            return;
        }

        const notebook = vscode.workspace.notebookDocuments.find((nb) =>
            this.#isSupportedNotebook(nb) &&
            nb.getCells().some((cell) => cell.document === event.document)
        );

        if (notebook) {
            this.updateFromNotebook(notebook);
        }
    }

    #isSupportedNotebook(notebook: vscode.NotebookDocument): boolean {
        return this.#supportedNotebookTypes.has(notebook.notebookType);
    }

    dispose(): void {
        for (const disposable of this.#disposables) {
            disposable.dispose();
        }
        this.#notebookPrefixes.clear();
    }
}
