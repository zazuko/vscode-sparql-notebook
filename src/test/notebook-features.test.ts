import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { writeDataTableRendererCompatibleJson } from "../extension/sparql-query-handler/helper/write-data-table-renderer-compatible-json";

async function waitForCellText(
    cell: vscode.NotebookCell,
    predicate: (text: string) => boolean,
    timeoutMs = 5000
): Promise<string> {
    const current = cell.document.getText();
    if (predicate(current)) {
        return current;
    }

    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            sub.dispose();
            reject(new Error(`Timed out waiting for cell text. Current: ${cell.document.getText()}`));
        }, timeoutMs);

        const sub = vscode.workspace.onDidChangeTextDocument((event) => {
            if (event.document === cell.document && predicate(event.document.getText())) {
                clearTimeout(timer);
                sub.dispose();
                resolve(event.document.getText());
            }
        });
    });
}

suite("Notebook Features Integration Test Suite", () => {
    let tmpDir: string;

    setup(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-sparql-features-"));
    });

    teardown(async () => {
        await vscode.commands.executeCommand("workbench.action.closeAllEditors");
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test("Insert SPARQL and SHACL cell commands preserve prefixes, endpoint, and SHACL defaults", async () => {
        const nbPath = path.join(tmpDir, "prefixes.sparqlbook");
        fs.writeFileSync(
            nbPath,
            [
                "version = 2",
                "",
                "[[cells]]",
                "kind = 2",
                'language = "sparql"',
                "value = '''",
                "# [endpoint=https://example.org/sparql]",
                "PREFIX ex: <http://example.org/>",
                "SELECT * WHERE { ?s ex:p ?o }",
                "'''",
                ""
            ].join("\n")
        );

        const doc = await vscode.workspace.openNotebookDocument(vscode.Uri.file(nbPath));
        await vscode.window.showNotebookDocument(doc);

        await vscode.commands.executeCommand("sparql-notebook.insertSparqlCell", doc.cellAt(0));
        assert.strictEqual(doc.cellCount, 2);
        const sparqlCell = doc.cellAt(1);
        assert.strictEqual(sparqlCell.document.languageId, "sparql");

        const sparqlText = await waitForCellText(sparqlCell, (t) => t.includes("PREFIX ex:"));
        assert.ok(sparqlText.includes("# [endpoint=https://example.org/sparql]"));
        assert.ok(sparqlText.includes("PREFIX ex: <http://example.org/>"));

        await vscode.commands.executeCommand("sparql-notebook.insertShaclCell", doc.cellAt(1));
        assert.strictEqual(doc.cellCount, 3);
        const shaclCell = doc.cellAt(2);
        assert.strictEqual(shaclCell.document.languageId, "shacl");

        const shaclText = await waitForCellText(shaclCell, (t) => t.includes("@prefix sh:"));
        assert.ok(shaclText.includes("# [endpoint=https://example.org/sparql]"));
        assert.ok(shaclText.includes("@prefix ex: <http://example.org/> ."));
        assert.ok(shaclText.includes("@prefix sh: <http://www.w3.org/ns/shacl#> ."));
        assert.ok(shaclText.includes("@prefix xsd: <http://www.w3.org/2001/XMLSchema#> ."));
        assert.ok(shaclText.includes("@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> ."));
    });

    test("Creates a one-time .bak backup before overwriting a legacy JSON notebook", async () => {
        const nbPath = path.join(tmpDir, "legacy.sparqlbook");
        const legacyContent = JSON.stringify([
            {
                kind: vscode.NotebookCellKind.Code,
                language: "sparql",
                value: "SELECT * WHERE { ?s ?p ?o }"
            }
        ]);
        fs.writeFileSync(nbPath, legacyContent);

        const doc = await vscode.workspace.openNotebookDocument(vscode.Uri.file(nbPath));
        await vscode.window.showNotebookDocument(doc);

        // Dirty the notebook so save() writes to disk
        const edit = new vscode.WorkspaceEdit();
        edit.insert(doc.cellAt(0).document.uri, new vscode.Position(0, 0), "# edited\n");
        await vscode.workspace.applyEdit(edit);

        assert.ok(await doc.save());

        const backupPath = `${nbPath}.bak`;
        assert.ok(fs.existsSync(backupPath), "Backup .bak file should be created");
        assert.strictEqual(fs.readFileSync(backupPath, "utf8"), legacyContent);
        assert.ok(fs.readFileSync(nbPath, "utf8").startsWith("version = 2\n"));
    });

    test("writeDataTableRendererCompatibleJson shrinks URIs using prefixMap", () => {
        const rawJson = JSON.stringify({
            head: { vars: ["s", "label"] },
            results: {
                bindings: [
                    {
                        s: { type: "uri", value: "http://example.org/Alice" },
                        label: { type: "literal", value: "Alice" }
                    }
                ]
            }
        });

        const outputItem = writeDataTableRendererCompatibleJson(rawJson, {
            ex: "http://example.org/"
        });
        const parsed = JSON.parse(Buffer.from(outputItem.data).toString("utf8"));
        assert.deepStrictEqual(parsed, [{ s: "ex:Alice", label: "Alice" }]);
    });
});
