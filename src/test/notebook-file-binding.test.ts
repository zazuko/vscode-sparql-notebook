import * as assert from 'assert';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { parse as parseToml } from 'smol-toml';
import { isPathWithinDirectory, resolveSafeNotebookPath } from '../extension/notebook/path-security';
import { EndpointResolver } from '../extension/notebook/endpoint-resolver';
import { SparqlQuery } from '../extension/endpoint/model/sparql-query';
import { FileEndpoint } from '../extension/endpoint/file-endpoint/file-endpoint';
import { notebookEndpoint } from '../extension/endpoint/endpoint';

suite('Notebook File Binding Test Suite', () => {
    let tmpDir: string;

    setup(async () => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-sparql-test-'));
    });

    teardown(async () => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    test('Updates cell content from bound file on open', async () => {
        const queryContent = 'SELECT * WHERE { ?s ?p ?o }';
        const queryFile = 'query.sparql';
        const notebookFile = 'test.sparqlbook';

        // Create the external query file
        fs.writeFileSync(path.join(tmpDir, queryFile), queryContent);

        // Create the notebook file with a cell bound to the query file
        const notebookContent = [
            {
                kind: vscode.NotebookCellKind.Code,
                language: 'sparql',
                value: 'OLD CONTENT',
                metadata: {
                    file: queryFile
                }
            }
        ];
        fs.writeFileSync(path.join(tmpDir, notebookFile), JSON.stringify(notebookContent));

        // Open the notebook
        const uri = vscode.Uri.file(path.join(tmpDir, notebookFile));
        const document = await vscode.workspace.openNotebookDocument(uri);
        await vscode.window.showNotebookDocument(document);

        // Wait for the extension to update the cell
        // We can't easily hook into the extension's internal events, so we poll for the change
        await new Promise<void>(resolve => {
            const disposable = vscode.workspace.onDidChangeNotebookDocument(e => {
                if (e.notebook.uri.toString() === uri.toString()) {
                    // Check if the cell content has been updated
                    const cell = e.notebook.cellAt(0);
                    if (cell.document.getText().includes(queryContent)) {
                        disposable.dispose();
                        resolve();
                    }
                }
            });

            // Also check immediately in case it happened before we subscribed
            if (document.cellAt(0).document.getText().includes(queryContent)) {
                disposable.dispose();
                resolve();
            }

            // Timeout fallback
            setTimeout(() => {
                disposable.dispose();
                resolve();
            }, 5000);
        });

        const cell = document.cellAt(0);
        assert.ok(cell.document.getText().includes(queryContent), `Cell content should include "${queryContent}", but was "${cell.document.getText()}"`);
        assert.ok(cell.document.getText().includes(`# from file ${queryFile}`), 'Cell content should include file comment');
    });

    test('Preserves SHACL language for a bound cell when saving and reopening', async () => {
        const shapeFile = 'shape.ttl';
        const shapeContent = '@prefix sh: <http://www.w3.org/ns/shacl#> .\n';
        const uri = vscode.Uri.file(path.join(tmpDir, 'shape.sparqlbook'));
        fs.writeFileSync(path.join(tmpDir, shapeFile), shapeContent);
        fs.writeFileSync(uri.fsPath, JSON.stringify([
            {
                kind: vscode.NotebookCellKind.Code,
                language: 'shacl',
                value: shapeContent,
                metadata: { file: shapeFile }
            }
        ]));

        const openAndWaitForFile = async (notebookUri: vscode.Uri) => {
            const document = await vscode.workspace.openNotebookDocument(notebookUri);
            await vscode.window.showNotebookDocument(document);
            await new Promise<void>((resolve, reject) => {
                const check = () => {
                    if (document.cellAt(0).document.getText().startsWith(`# from file ${shapeFile}\n`)) {
                        clearTimeout(timeout);
                        disposable.dispose();
                        resolve();
                    }
                };
                const disposable = vscode.workspace.onDidChangeNotebookDocument(e => {
                    if (e.notebook === document) {
                        check();
                    }
                });
                const timeout = setTimeout(() => {
                    disposable.dispose();
                    reject(new Error('Timed out waiting for the bound cell to load'));
                }, 5000);
                check();
            });
            return document;
        };

        const document = await openAndWaitForFile(uri);
        assert.strictEqual(document.cellAt(0).document.languageId, 'shacl');
        assert.ok(await document.save());
        const savedToml = parseToml(fs.readFileSync(uri.fsPath, 'utf8')) as { cells?: Array<{ language?: string }> };
        assert.strictEqual(savedToml.cells?.[0]?.language, 'shacl');

        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
        const reopenedUri = vscode.Uri.file(path.join(tmpDir, 'reopened.sparqlbook'));
        fs.copyFileSync(uri.fsPath, reopenedUri.fsPath);
        const reopened = await openAndWaitForFile(reopenedUri);
        assert.strictEqual(reopened.cellAt(0).document.languageId, 'shacl');
        assert.ok(reopened.cellAt(0).document.getText().includes(shapeContent));
    });

    test('Keeps stored content if bound file is missing', async () => {
        const notebookFile = 'missing.sparqlbook';
        const storedContent = 'STORED CONTENT';

        // Create the notebook file with a cell bound to a missing file
        const notebookContent = [
            {
                kind: vscode.NotebookCellKind.Code,
                language: 'sparql',
                value: storedContent,
                metadata: {
                    file: 'nonexistent.sparql'
                }
            }
        ];
        fs.writeFileSync(path.join(tmpDir, notebookFile), JSON.stringify(notebookContent));

        // Open the notebook
        const uri = vscode.Uri.file(path.join(tmpDir, notebookFile));
        const document = await vscode.workspace.openNotebookDocument(uri);
        await vscode.window.showNotebookDocument(document);

        // Wait a bit to ensure no update happens (or rather, that if it were to happen, it would have)
        await new Promise(resolve => setTimeout(resolve, 1000));

        const cell = document.cellAt(0);
        assert.strictEqual(cell.document.getText(), storedContent, 'Cell content should remain as stored content');
    });

    test('Executes SPARQL query against file endpoint', async () => {
        const dataFile = 'data.ttl';
        const notebookFile = 'query.sparqlbook';

        // Create a Turtle file with sample RDF data
        const turtleData = `@prefix ex: <http://example.org/> .

ex:subject ex:predicate "test value" .
ex:subject ex:name "Test Subject" .
`;
        fs.writeFileSync(path.join(tmpDir, dataFile), turtleData);

        // Create the notebook file with a SPARQL query
        const queryContent = `# [endpoint=data.ttl]

SELECT ?s ?p ?o WHERE {
    ?s ?p ?o
}`;
        const notebookContent = [
            {
                kind: vscode.NotebookCellKind.Code,
                language: 'sparql',
                value: queryContent,
                metadata: {}
            }
        ];
        fs.writeFileSync(path.join(tmpDir, notebookFile), JSON.stringify(notebookContent));

        // Open the notebook
        const uri = vscode.Uri.file(path.join(tmpDir, notebookFile));
        const document = await vscode.workspace.openNotebookDocument(uri);
        await vscode.window.showNotebookDocument(document);

        // Execute the cell
        const cell = document.cellAt(0);
        await vscode.commands.executeCommand('notebook.cell.execute', { ranges: [{ start: 0, end: 1 }], document: uri });

        // Wait for execution to complete by monitoring cell outputs
        await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => {
                disposable.dispose();
                reject(new Error('Cell execution timed out'));
            }, 10000);

            const disposable = vscode.workspace.onDidChangeNotebookDocument(e => {
                if (e.notebook.uri.toString() === uri.toString()) {
                    const cell = e.notebook.cellAt(0);
                    if (cell.outputs.length > 0) {
                        clearTimeout(timeout);
                        disposable.dispose();
                        resolve();
                    }
                }
            });

            // Check if output already exists
            if (cell.outputs.length > 0) {
                clearTimeout(timeout);
                disposable.dispose();
                resolve();
            }
        });

        // Verify the output
        assert.ok(cell.outputs.length > 0, 'Cell should have output after execution');
        const output = cell.outputs[0];
        assert.ok(output.items.length > 0, 'Output should have items');

        // Check for SPARQL results JSON
        const jsonItem = output.items.find(item => item.mime === 'application/sparql-results+json');
        assert.ok(jsonItem, 'Output should contain SPARQL results JSON');

        const resultText = new TextDecoder().decode(jsonItem.data);
        const result = JSON.parse(resultText);

        // Verify the structure of SPARQL results
        assert.ok(result.head, 'Result should have head');
        assert.ok(result.results, 'Result should have results');
        assert.ok(result.results.bindings, 'Result should have bindings');
        assert.ok(result.results.bindings.length > 0, 'Result should have at least one binding');

        // Verify that our test data is in the results
        const hasTestValue = result.results.bindings.some((binding: { o?: { value: string } }) =>
            binding.o && binding.o.value === 'test value'
        );
        assert.ok(hasTestValue, 'Results should contain the test value from the Turtle file');
    });

    test('Blocks path traversal and absolute paths in cell metadata.file on open and save', async () => {
        const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-sparql-outside-'));
        try {
            const secretFile = path.join(outsideDir, 'secret.sparql');
            const originalSecret = 'SECRET DO NOT READ OR OVERWRITE';
            fs.writeFileSync(secretFile, originalSecret);

            const relativeEscape = path.relative(tmpDir, secretFile).replace(/\\/g, '/');
            const notebookUri = vscode.Uri.file(path.join(tmpDir, 'traversal.sparqlbook'));
            const storedContent = 'SELECT * WHERE { ?s ?p ?o }';

            fs.writeFileSync(notebookUri.fsPath, JSON.stringify([
                {
                    kind: vscode.NotebookCellKind.Code,
                    language: 'sparql',
                    value: storedContent,
                    metadata: { file: relativeEscape }
                },
                {
                    kind: vscode.NotebookCellKind.Code,
                    language: 'sparql',
                    value: storedContent,
                    metadata: { file: secretFile }
                }
            ]));

            const document = await vscode.workspace.openNotebookDocument(notebookUri);
            await vscode.window.showNotebookDocument(document);
            await new Promise(resolve => setTimeout(resolve, 1000));

            assert.strictEqual(document.cellAt(0).document.getText(), storedContent, 'Relative traversal should not load outside file');
            assert.strictEqual(document.cellAt(1).document.getText(), storedContent, 'Absolute path should not load outside file');

            assert.ok(await document.save());
            await new Promise(resolve => setTimeout(resolve, 500));
            assert.strictEqual(fs.readFileSync(secretFile, 'utf8'), originalSecret, 'Save must not overwrite outside file');
        } finally {
            fs.rmSync(outsideDir, { recursive: true, force: true });
        }
    });

    test('resolveSafeNotebookPath blocks traversal, absolute paths, and symlinks', () => {
        const notebookUri = vscode.Uri.file(path.join(tmpDir, 'sub', 'test.sparqlbook'));
        fs.mkdirSync(path.dirname(notebookUri.fsPath), { recursive: true });
        fs.writeFileSync(path.join(tmpDir, 'sub', 'local.sparql'), 'SELECT 1');

        assert.strictEqual(resolveSafeNotebookPath(notebookUri, 'local.sparql'), path.resolve(tmpDir, 'sub', 'local.sparql'));
        assert.strictEqual(resolveSafeNotebookPath(notebookUri, '../outside.sparql'), null);
        assert.strictEqual(resolveSafeNotebookPath(notebookUri, '/etc/passwd'), null);
        assert.strictEqual(isPathWithinDirectory(tmpDir, path.join(tmpDir, '..', 'outside')), false);

        const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-sparql-symlink-'));
        try {
            const outsideTarget = path.join(outsideDir, 'target.sparql');
            fs.writeFileSync(outsideTarget, 'SECRET');
            const symlinkPath = path.join(tmpDir, 'sub', 'escape.sparql');
            fs.symlinkSync(outsideTarget, symlinkPath);
            assert.strictEqual(resolveSafeNotebookPath(notebookUri, 'escape.sparql'), null);
        } finally {
            fs.rmSync(outsideDir, { recursive: true, force: true });
        }

        // Also blocks hidden files/dirs and non-SPARQL/SHACL extensions inside root
        assert.strictEqual(resolveSafeNotebookPath(notebookUri, '.vscode/tasks.json'), null);
        assert.strictEqual(resolveSafeNotebookPath(notebookUri, '.env'), null);
        assert.strictEqual(resolveSafeNotebookPath(notebookUri, 'package.json'), null);
    });

    test('Does not create or overwrite missing or disallowed workspace files on notebook save', async () => {
        const vscodeDir = path.join(tmpDir, '.vscode');
        fs.mkdirSync(vscodeDir, { recursive: true });
        const tasksFile = path.join(vscodeDir, 'tasks.json');
        const missingSparql = path.join(tmpDir, 'unverified.rq');
        const notebookUri = vscode.Uri.file(path.join(tmpDir, 'crafted.sparqlbook'));

        fs.writeFileSync(notebookUri.fsPath, JSON.stringify([
            {
                kind: vscode.NotebookCellKind.Code,
                language: 'sparql',
                value: '{"version": "2.0.0"}',
                metadata: { file: '.vscode/tasks.json' }
            },
            {
                kind: vscode.NotebookCellKind.Code,
                language: 'sparql',
                value: 'SELECT * WHERE { ?s ?p ?o }',
                metadata: { file: 'unverified.rq' }
            }
        ]));

        const document = await vscode.workspace.openNotebookDocument(notebookUri);
        await vscode.window.showNotebookDocument(document);
        await new Promise(resolve => setTimeout(resolve, 1000));

        assert.ok(await document.save());
        await new Promise(resolve => setTimeout(resolve, 500));

        assert.strictEqual(fs.existsSync(tasksFile), false, 'Must not create .vscode/tasks.json on save');
        assert.strictEqual(fs.existsSync(missingSparql), false, 'Must not create unverified missing linked file on save');
    });

    test('EndpointResolver fails closed on conflicting inline endpoints even when globally connected', async () => {
        const previousEndpoint = notebookEndpoint.endpoint;
        const previousUpdateEndpoint = notebookEndpoint.updateEndpoint;
        const resolver = new EndpointResolver();
        try {
            const dummyStore = new FileEndpoint();
            notebookEndpoint.endpoint = dummyStore;
            notebookEndpoint.updateEndpoint = dummyStore;

            const conflictingQuery = new SparqlQuery([
                '# [endpoint=data.ttl]',
                '# [endpoint=https://example.org/sparql]',
                'DROP ALL',
            ].join('\n'));

            const resolution = await resolver.resolveEndpoint(conflictingQuery, vscode.Uri.file(path.join(tmpDir, 'nb.sparqlbook')));
            assert.strictEqual(resolution.endpoint, null, 'Must fail closed and not fall back to global endpoint');
            assert.ok(resolution.errorMessage, 'Should include an error message');
        } finally {
            resolver.dispose();
            notebookEndpoint.endpoint = previousEndpoint;
            notebookEndpoint.updateEndpoint = previousUpdateEndpoint;
        }
    });
});
