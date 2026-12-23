import * as assert from "assert";
import * as vscode from "vscode";
import { TextDecoder, TextEncoder } from "util";
import { MarkdownNotebookSerializer } from "../extension/notebook/file-io/markdown-notebook-serializer.class";

suite("MarkdownNotebookSerializer Test Suite", () => {
    const serializer = new MarkdownNotebookSerializer();
    const token = new vscode.CancellationTokenSource().token;
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    test("Deserializes markdown with sparql, shacl, and non-executable code blocks", async () => {
        const md = [
            "# Heading",
            "",
            "Intro paragraph.",
            "",
            "```sparql",
            "PREFIX ex: <http://example.org/>",
            "SELECT * WHERE { ?s ?p ?o }",
            "```",
            "",
            "```javascript",
            "console.log('keep as markdown');",
            "```",
            "",
            "```shacl",
            "@prefix sh: <http://www.w3.org/ns/shacl#> .",
            "```",
            ""
        ].join("\n");

        const notebook = await serializer.deserializeNotebook(encoder.encode(md), token);

        assert.strictEqual(notebook.cells.length, 4);
        assert.strictEqual(notebook.cells[0].kind, vscode.NotebookCellKind.Markup);
        assert.ok(notebook.cells[0].value.includes("# Heading"));

        assert.strictEqual(notebook.cells[1].kind, vscode.NotebookCellKind.Code);
        assert.strictEqual(notebook.cells[1].languageId, "sparql");
        assert.ok(notebook.cells[1].value.includes("SELECT * WHERE"));

        assert.strictEqual(notebook.cells[2].kind, vscode.NotebookCellKind.Markup);
        assert.ok(notebook.cells[2].value.includes("```javascript"));

        assert.strictEqual(notebook.cells[3].kind, vscode.NotebookCellKind.Code);
        assert.strictEqual(notebook.cells[3].languageId, "shacl");
        assert.ok(notebook.cells[3].value.includes("@prefix sh:"));
    });

    test("Serializes and round-trips notebook cells back to markdown", async () => {
        const cells = [
            new vscode.NotebookCellData(vscode.NotebookCellKind.Markup, "# Title\n\nNotes", "markdown"),
            new vscode.NotebookCellData(
                vscode.NotebookCellKind.Code,
                "PREFIX ex: <http://example.org/>\nSELECT * WHERE { ?s ?p ?o }",
                "sparql"
            ),
            new vscode.NotebookCellData(
                vscode.NotebookCellKind.Code,
                "@prefix sh: <http://www.w3.org/ns/shacl#> .\n",
                "shacl"
            )
        ];

        const bytes = await serializer.serializeNotebook(new vscode.NotebookData(cells), token);
        const markdown = decoder.decode(bytes);

        assert.ok(markdown.includes("# Title\n\nNotes"));
        assert.ok(markdown.includes("```sparql\nPREFIX ex: <http://example.org/>\nSELECT * WHERE { ?s ?p ?o }\n```"));
        assert.ok(markdown.includes("```shacl\n@prefix sh: <http://www.w3.org/ns/shacl#> .\n\n```"));

        const roundTripped = await serializer.deserializeNotebook(bytes, token);
        assert.strictEqual(roundTripped.cells.length, 3);
        assert.strictEqual(roundTripped.cells[1].languageId, "sparql");
        assert.strictEqual(roundTripped.cells[2].languageId, "shacl");
    });

    test("Handles empty input and unclosed code fences gracefully", async () => {
        const empty = await serializer.deserializeNotebook(encoder.encode(""), token);
        assert.strictEqual(empty.cells.length, 0);

        const unclosed = await serializer.deserializeNotebook(
            encoder.encode("# Title\n\n```sparql\nSELECT * WHERE { ?s ?p ?o }"),
            token
        );
        assert.strictEqual(unclosed.cells.length, 2);
        assert.strictEqual(unclosed.cells[0].kind, vscode.NotebookCellKind.Markup);
        assert.strictEqual(unclosed.cells[1].kind, vscode.NotebookCellKind.Markup);
        assert.ok(unclosed.cells[1].value.includes("```sparql"));
    });
});
