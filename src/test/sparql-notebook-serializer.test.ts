import * as assert from 'assert';
import * as vscode from 'vscode';
import { TextDecoder, TextEncoder } from 'util';
import { SparqlNotebookSerializer } from '../extension/notebook/file-io/sparql-notebook-serializer.class';

suite('SparqlNotebookSerializer Test Suite', () => {
    const serializer = new SparqlNotebookSerializer();
    const token = new vscode.CancellationTokenSource().token;
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    test('Serializes multi-line cells to TOML with literal multi-line strings', async () => {
        const query = 'SELECT * WHERE {\n  ?s ?p ?o .\n  FILTER(REGEX(STR(?o), "^https://example\\\\.org/"))\n}';
        const notebook = new vscode.NotebookData([
            new vscode.NotebookCellData(vscode.NotebookCellKind.Markup, '# Title\n\nDescription', 'markdown'),
            new vscode.NotebookCellData(vscode.NotebookCellKind.Code, query, 'sparql'),
        ]);
        notebook.cells[1].metadata = { file: 'queries/test.rq' };

        const bytes = await serializer.serializeNotebook(notebook, token);
        const toml = decoder.decode(bytes);

        assert.ok(toml.startsWith('version = 2\n'), 'Should include version = 2 header');
        assert.ok(toml.includes("value = '''\nSELECT * WHERE {"), 'Should use TOML multi-line literal string');
        assert.ok(!toml.includes('\\n'), 'Should not escape newlines as \\n');
        assert.ok(toml.includes('[cells.metadata]'), 'Should serialize cell metadata');
        assert.ok(toml.includes('file = "queries/test.rq"'), 'Should include linked file metadata');

        const roundTripped = await serializer.deserializeNotebook(bytes, token);
        assert.strictEqual(roundTripped.cells.length, 2);
        assert.strictEqual(roundTripped.cells[0].kind, vscode.NotebookCellKind.Markup);
        assert.strictEqual(roundTripped.cells[0].value, '# Title\n\nDescription');
        assert.strictEqual(roundTripped.cells[1].kind, vscode.NotebookCellKind.Code);
        assert.strictEqual(roundTripped.cells[1].languageId, 'sparql');
        assert.strictEqual(roundTripped.cells[1].value, query);
        assert.deepStrictEqual(roundTripped.cells[1].metadata, { file: 'queries/test.rq' });
    });

    test('Round-trips TOML edge cases (triple single quotes, trailing quote, trailing newline, empty)', async () => {
        const cells = [
            new vscode.NotebookCellData(
                vscode.NotebookCellKind.Code,
                "PREFIX ex: <http://example.org/>\nSELECT * WHERE {\n  ?s ex:text '''multi\nline''' .\n}",
                'shacl'
            ),
            new vscode.NotebookCellData(vscode.NotebookCellKind.Code, "SELECT *\nWHERE { ?s ?p 'o'", 'sparql'),
            new vscode.NotebookCellData(vscode.NotebookCellKind.Code, 'SELECT * WHERE {\n  ?s ?p ?o .\n}\n', 'sparql'),
            new vscode.NotebookCellData(vscode.NotebookCellKind.Code, 'ASK { ?s ?p ?o }', 'sparql'),
            new vscode.NotebookCellData(vscode.NotebookCellKind.Code, '', 'sparql'),
        ];
        const notebook = new vscode.NotebookData(cells);

        const bytes = await serializer.serializeNotebook(notebook, token);
        const toml = decoder.decode(bytes);
        assert.ok(!toml.includes('\\n'), 'Multi-line cells should never fall back to escaped \\n');

        const roundTripped = await serializer.deserializeNotebook(bytes, token);

        assert.strictEqual(roundTripped.cells.length, cells.length);
        for (let i = 0; i < cells.length; i++) {
            assert.strictEqual(roundTripped.cells[i].value, cells[i].value, `Cell ${i} value mismatch`);
            assert.strictEqual(roundTripped.cells[i].languageId, cells[i].languageId, `Cell ${i} languageId mismatch`);
            assert.strictEqual(roundTripped.cells[i].kind, cells[i].kind, `Cell ${i} kind mismatch`);
        }
    });

    test('Deserializes legacy JSON format for backward compatibility', async () => {
        const legacyJson = JSON.stringify([
            {
                kind: vscode.NotebookCellKind.Markup,
                language: 'markdown',
                value: '# Legacy Notebook\n\nSome text'
            },
            {
                kind: vscode.NotebookCellKind.Code,
                language: 'sparql',
                value: 'SELECT * WHERE {\n  ?s ?p ?o .\n}',
                metadata: { file: 'legacy.rq' }
            }
        ], null, 2);

        const result = await serializer.deserializeNotebook(encoder.encode(legacyJson), token);

        assert.strictEqual(result.cells.length, 2);
        assert.strictEqual(result.cells[0].kind, vscode.NotebookCellKind.Markup);
        assert.strictEqual(result.cells[0].value, '# Legacy Notebook\n\nSome text');
        assert.strictEqual(result.cells[1].kind, vscode.NotebookCellKind.Code);
        assert.strictEqual(result.cells[1].languageId, 'sparql');
        assert.strictEqual(result.cells[1].value, 'SELECT * WHERE {\n  ?s ?p ?o .\n}');
        assert.deepStrictEqual(result.cells[1].metadata, { file: 'legacy.rq' });
    });

    test('Returns empty NotebookData for empty or invalid input', async () => {
        const emptyResult = await serializer.deserializeNotebook(encoder.encode(''), token);
        assert.strictEqual(emptyResult.cells.length, 0);

        const invalidJson = await serializer.deserializeNotebook(encoder.encode('[not valid json'), token);
        assert.strictEqual(invalidJson.cells.length, 0);

        const invalidToml = await serializer.deserializeNotebook(encoder.encode('[[cells]\nbroken ='), token);
        assert.strictEqual(invalidToml.cells.length, 0);
    });
});
