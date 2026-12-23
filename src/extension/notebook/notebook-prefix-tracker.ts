import * as vscode from "vscode";
import { PrefixMap } from "../model/prefix-map";
import {
    convertPrefixDeclarations,
    ensureDefaultShaclPrefixes,
    extractEndpointLines,
    extractPrefixesFromText,
    formatPrefixDeclarations,
    getInitialPrefixesForCell,
    mergePrefixMaps
} from "./prefix-utils";

const SUPPORTED_CELL_LANGUAGES = new Set(["sparql", "shacl"]);

/**
 * Tracks prefix declarations across all SPARQL and SHACL cells in open notebooks
 * and pre-populates newly created empty code cells with those prefixes.
 */
export class NotebookPrefixTracker implements vscode.Disposable {
    readonly #notebookPrefixes = new Map<string, PrefixMap>();
    readonly #cellLanguages = new Map<string, string>();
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
            }),
            vscode.workspace.onDidOpenTextDocument((document) => {
                void this.handleTextDocumentOpen(document);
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
            if (cell.kind === vscode.NotebookCellKind.Code) {
                this.#cellLanguages.set(cell.document.uri.toString(), cell.document.languageId);
                if (SUPPORTED_CELL_LANGUAGES.has(cell.document.languageId)) {
                    cellPrefixMaps.push(
                        extractPrefixesFromText(cell.document.getText(), cell.document.languageId)
                    );
                }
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
        for (const cell of notebook.getCells()) {
            this.#cellLanguages.delete(cell.document.uri.toString());
        }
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

        const existingPrefixes = preservePrefixes
            ? (this.#notebookPrefixes.has(event.notebook.uri.toString())
                ? this.getPrefixes(event.notebook)
                : this.updateFromNotebook(event.notebook))
            : {};

        const edit = new vscode.WorkspaceEdit();
        let hasEdits = false;

        for (const change of event.contentChanges) {
            for (const cell of change.addedCells) {
                if (
                    cell.kind === vscode.NotebookCellKind.Code &&
                    SUPPORTED_CELL_LANGUAGES.has(cell.document.languageId) &&
                    cell.document.getText().trim() === ""
                ) {
                    const previousCell = this.#findPreviousCodeCell(event.notebook, cell.index);
                    const endpointLines = previousCell
                        ? extractEndpointLines(previousCell.document.getText())
                        : [];
                    const endpointBlock = endpointLines.length > 0
                        ? `${endpointLines.join("\n")}\n\n`
                        : "";

                    let prefixBlock = "";
                    if (preservePrefixes) {
                        const cellPrefixes = getInitialPrefixesForCell(
                            existingPrefixes,
                            cell.document.languageId
                        );
                        prefixBlock = formatPrefixDeclarations(
                            cellPrefixes,
                            cell.document.languageId
                        );
                    }

                    const initialContent = `${endpointBlock}${prefixBlock}`;
                    if (initialContent) {
                        edit.insert(cell.document.uri, new vscode.Position(0, 0), initialContent);
                        hasEdits = true;
                    }
                }
            }
        }

        if (hasEdits) {
            await vscode.workspace.applyEdit(edit);
        }

        this.updateFromNotebook(event.notebook);
    }

    /**
     * Converts prefix declarations when a notebook cell's language is switched
     * between `sparql` and `shacl`.
     */
    async handleTextDocumentOpen(document: vscode.TextDocument): Promise<void> {
        if (document.uri.scheme !== "vscode-notebook-cell") {
            return;
        }

        const docUri = document.uri.toString();
        const previousLanguage = this.#cellLanguages.get(docUri);
        const newLanguage = document.languageId;
        this.#cellLanguages.set(docUri, newLanguage);

        if (
            !previousLanguage ||
            previousLanguage === newLanguage ||
            !SUPPORTED_CELL_LANGUAGES.has(previousLanguage) ||
            !SUPPORTED_CELL_LANGUAGES.has(newLanguage)
        ) {
            return;
        }

        const notebook = vscode.workspace.notebookDocuments.find((nb) =>
            this.#isSupportedNotebook(nb) &&
            nb.getCells().some((cell) => cell.document.uri.toString() === docUri)
        );
        if (!notebook) {
            return;
        }

        const currentText = document.getText();
        let nextText = convertPrefixDeclarations(currentText, newLanguage);

        if (currentText.trim() === "") {
            const config = vscode.workspace.getConfiguration("sparqlbook");
            if (config.get<boolean>("preservePrefixes", true)) {
                const existingPrefixes = this.getPrefixes(notebook);
                nextText = formatPrefixDeclarations(
                    getInitialPrefixesForCell(existingPrefixes, newLanguage),
                    newLanguage
                );
            }
        } else if (newLanguage === "shacl") {
            nextText = ensureDefaultShaclPrefixes(nextText);
        }

        if (nextText !== currentText) {
            const edit = new vscode.WorkspaceEdit();
            const fullRange = new vscode.Range(
                document.positionAt(0),
                document.positionAt(currentText.length)
            );
            edit.replace(document.uri, fullRange, nextText);
            await vscode.workspace.applyEdit(edit);
        }

        this.updateFromNotebook(notebook);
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

    #findPreviousCodeCell(notebook: vscode.NotebookDocument, cellIndex: number): vscode.NotebookCell | undefined {
        for (let i = cellIndex - 1; i >= 0; i--) {
            const candidate = notebook.cellAt(i);
            if (
                candidate.kind === vscode.NotebookCellKind.Code &&
                SUPPORTED_CELL_LANGUAGES.has(candidate.document.languageId)
            ) {
                return candidate;
            }
        }
        return undefined;
    }

    #isSupportedNotebook(notebook: vscode.NotebookDocument): boolean {
        return this.#supportedNotebookTypes.has(notebook.notebookType);
    }

    dispose(): void {
        for (const disposable of this.#disposables) {
            disposable.dispose();
        }
        this.#notebookPrefixes.clear();
        this.#cellLanguages.clear();
    }
}
