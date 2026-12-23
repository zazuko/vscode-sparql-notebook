import * as vscode from "vscode";

import { SparqlNotebookController } from "./notebook/sparql-notebook-controller";
import { EndpointConnectionTreeDataProvider } from "./sparql-connection-menu/endpoint-tree-data-provider.class";

import { SparqlNotebookSerializer, MarkdownNotebookSerializer } from "./notebook/file-io";
import { backupLegacyNotebookIfNeeded, notifyLegacyBackupCreated } from "./notebook/file-io/legacy-notebook-backup";
import { resolveSafeNotebookPath } from "./notebook/path-security";
import { linkedFileRegistry } from "./notebook/linked-file-registry";
import { MarkdownNotebookController, markdownNotebookType } from "./notebook/markdown-notebook-controller";
import { NotebookPrefixTracker } from "./notebook/notebook-prefix-tracker";

import { deleteConnection } from "./commands/sparql-connection/delete-connection";
import { addConnection } from "./commands/sparql-connection/add-connection";
import { connectToEndpoint } from "./commands/sparql-connection/connect-to-endpoint";

import { exportToMarkdown } from "./commands/export/export-to-markdown";
import { linkCellToFile } from "./commands/code-cell/link-cell-to-file";
import { saveCellToFile } from "./commands/code-cell/save-cell-to-file";
import { insertCell } from "./commands/code-cell/insert-cell";

import { createStoreFromFile } from "./commands/store-from-file/store-from-file";
import { SparqlNotebookCellStatusBarItemProvider } from './notebook/SparqlNotebookCellStatusBarItemProvider';

import * as path from "path";
import { EndpointConnectionListItem } from "./sparql-connection-menu/endpoint-connection-list-item.class";
import { connectionConfigurationManager } from "./connection/connectioin-configuration";
import { EndpointEditorPanel } from "./ui/editor/editor-panel";


export const extensionId = "sparql-notebook";
export const storageKey = `${extensionId}-connections`;
export const connectionManager = connectionConfigurationManager;

/**
 * Activate the extension.
 * 
 * @param context activate the form provider
 */
export async function activate(context: vscode.ExtensionContext) {
  await connectionManager.initialize(context);

  const connectionsSidepanel = new EndpointConnectionTreeDataProvider();
  const sparqlNotebookCellStatusBarItemProvider = new SparqlNotebookCellStatusBarItemProvider();

  // Instantiate the EndpointEditorPanel class
  const endpointEditorPanel = new EndpointEditorPanel(context, connectionsSidepanel, sparqlNotebookCellStatusBarItemProvider,
  );

  // Register command to show the endpoint editor webview
  context.subscriptions.push(
    vscode.commands.registerCommand(
      `${extensionId}.showEndpointEditor`,
      () => endpointEditorPanel.showPanel()
    )
  );

  // register the sparql notebook serializer
  context.subscriptions.push(
    vscode.workspace.registerNotebookSerializer(
      extensionId,
      new SparqlNotebookSerializer()
    )
  );

  // register the notebook controller
  const sparqlNotebookController = new SparqlNotebookController();
  context.subscriptions.push(sparqlNotebookController);

  // track prefixes across notebook cells and preserve them in new cells
  const supportedNotebookTypes = [extensionId, markdownNotebookType];
  context.subscriptions.push(new NotebookPrefixTracker(supportedNotebookTypes));

  // Register markdown notebook integration if enabled
  const markdownConfig = vscode.workspace.getConfiguration("sparqlbook");
  const markdownIntegrationEnabled = markdownConfig.get("markdownIntegration.enabled", true);

  if (markdownIntegrationEnabled) {
    // register the markdown notebook serializer
    context.subscriptions.push(
      vscode.workspace.registerNotebookSerializer(
        markdownNotebookType,
        new MarkdownNotebookSerializer()
      )
    );

    // register the markdown notebook controller
    const markdownNotebookController = new MarkdownNotebookController();
    context.subscriptions.push(markdownNotebookController);
  }

  // register the cell status bar item provider
  context.subscriptions.push(vscode.notebooks.registerNotebookCellStatusBarItemProvider(extensionId, sparqlNotebookCellStatusBarItemProvider));

  // register the connections sidepanel
  vscode.window.registerTreeDataProvider(storageKey, connectionsSidepanel);

  vscode.commands.registerCommand(
    `${extensionId}.deleteConnectionConfiguration`,
    deleteConnection(context, connectionsSidepanel, sparqlNotebookCellStatusBarItemProvider, endpointEditorPanel)
  );

  vscode.commands.registerCommand(
    `${extensionId}.addNewConnectionConfiguration`,
    addConnection(endpointEditorPanel)
  );
  vscode.commands.registerCommand(
    `${extensionId}.connect`,
    connectToEndpoint(context, connectionsSidepanel, sparqlNotebookCellStatusBarItemProvider)
  );

  const treeView = vscode.window.createTreeView('sparql-notebook-connections', {
    treeDataProvider: connectionsSidepanel
  });

  treeView.onDidChangeSelection(e => {
    const selected = e.selection[0] as EndpointConnectionListItem | undefined;

    if (selected && selected.config) {
      endpointEditorPanel.showPanel();
      endpointEditorPanel.editConnection(selected.config);

    }
  });

  // create store from file
  vscode.commands.registerCommand(
    `${extensionId}.createStoreFromFile`,
    createStoreFromFile(sparqlNotebookCellStatusBarItemProvider)
  );

  //  export related commands
  context.subscriptions.push(
    vscode.commands.registerCommand(
      `${extensionId}.exportToMarkdown`,
      exportToMarkdown
    )
  );

  // code cell related commands
  vscode.commands.registerCommand(
    `${extensionId}.linkCellToFile`,
    linkCellToFile
  );

  vscode.commands.registerCommand(
    `${extensionId}.saveCellToFile`,
    saveCellToFile
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      `${extensionId}.insertSparqlCell`,
      insertCell("sparql")
    ),
    vscode.commands.registerCommand(
      `${extensionId}.insertShaclCell`,
      insertCell("shacl")
    )
  );


  // load external notebook files
  // Execute code after a notebook is loaded
  context.subscriptions.push(vscode.workspace.onDidOpenNotebookDocument(async notebookDocument => {
    // Check if the notebook is a SPARQL Notebook
    if (notebookDocument.notebookType !== extensionId || !vscode.workspace.isTrusted) {
      return;
    }
    // reload the cells with external query file content
    // this has to be done here because we work with relative query file paths
    // and the notebook path is not available in the deserializer
    const notebookDirectory = path.dirname(notebookDocument.uri.fsPath);
    const notebookKey = notebookDocument.uri.toString();

    const linkedCells = notebookDocument.getCells().filter(
      cell => cell.kind === vscode.NotebookCellKind.Code && Boolean(cell.metadata["file"])
    );

    const notebookEdits: vscode.NotebookEdit[] = [];
    const loadedPaths: string[] = [];

    for (const cell of linkedCells) {
      const rawFilePath = String(cell.metadata['file']);
      const resolvedFilePath = resolveSafeNotebookPath(notebookDocument.uri, rawFilePath);
      if (!resolvedFilePath) {
        vscode.window.showErrorMessage(
          `Blocked reading linked file (must be a non-hidden .rq/.sparql/.ttl/.shacl file within the workspace): ${rawFilePath}`
        );
        continue;
      }

      const relativeSparqlFilePath = path.relative(notebookDirectory, resolvedFilePath).replace(/\\/g, '/');

      try {
        const fileContent = await vscode.workspace.fs.readFile(vscode.Uri.file(resolvedFilePath));
        const newCell = new vscode.NotebookCellData(
          vscode.NotebookCellKind.Code,
          `# from file ${relativeSparqlFilePath}\n${fileContent.toString()}`,
          cell.document.languageId
        );

        newCell.metadata = {
          file: relativeSparqlFilePath
        };
        notebookEdits.push(
          vscode.NotebookEdit.replaceCells(new vscode.NotebookRange(cell.index, cell.index + 1), [newCell])
        );
        loadedPaths.push(resolvedFilePath);
      } catch (error) {
        // Handle file read error; do NOT authorize save-back for unread/missing files
        vscode.window.showErrorMessage(`Error reading linked file ${rawFilePath}: ${error}`);
        console.error('Error reading file:', error);
      }
    }

    if (notebookEdits.length > 0) {
      const edit = new vscode.WorkspaceEdit();
      edit.set(notebookDocument.uri, notebookEdits);
      const applied = await vscode.workspace.applyEdit(edit);
      if (applied) {
        for (const resolvedPath of loadedPaths) {
          linkedFileRegistry.authorize(notebookKey, resolvedPath);
        }
      }
    }
  }));

  context.subscriptions.push(vscode.workspace.onDidCloseNotebookDocument(notebookDocument => {
    if (notebookDocument.notebookType === extensionId) {
      linkedFileRegistry.clearNotebook(notebookDocument.uri.toString());
    }
  }));

  context.subscriptions.push(vscode.workspace.onWillSaveNotebookDocument(event => {
    if (event.notebook.notebookType !== extensionId) {
      return;
    }
    event.waitUntil((async () => {
      const backupUri = await backupLegacyNotebookIfNeeded(event.notebook);
      if (backupUri) {
        notifyLegacyBackupCreated(backupUri);
      }
    })());
  }));

  context.subscriptions.push(vscode.workspace.onDidSaveNotebookDocument(async notebookDocument => {
    // Check if the notebook is a SPARQL Notebook
    if (notebookDocument.notebookType !== extensionId || !vscode.workspace.isTrusted) {
      return;
    }

    const notebookKey = notebookDocument.uri.toString();
    const linkedCells = notebookDocument.getCells().filter(
      cell => cell.kind === vscode.NotebookCellKind.Code && Boolean(cell.metadata["file"])
    );

    for (const cell of linkedCells) {
      const rawFilePath = String(cell.metadata["file"]);
      const resolvedFilePath = resolveSafeNotebookPath(notebookDocument.uri, rawFilePath);
      if (!resolvedFilePath) {
        vscode.window.showErrorMessage(
          `Blocked writing linked file (must be a non-hidden .rq/.sparql/.ttl/.shacl file within the workspace): ${rawFilePath}`
        );
        continue;
      }

      if (!linkedFileRegistry.isAuthorized(notebookKey, resolvedFilePath)) {
        vscode.window.showWarningMessage(
          `Skipped writing unverified linked file "${rawFilePath}". Re-link the cell to enable saving back to disk.`
        );
        continue;
      }

      const targetUri = vscode.Uri.file(resolvedFilePath);
      try {
        // Never silently recreate a missing/deleted file during notebook save
        await vscode.workspace.fs.stat(targetUri);
      } catch {
        vscode.window.showWarningMessage(
          `Skipped writing linked file "${rawFilePath}" because the target file does not exist on disk.`
        );
        continue;
      }

      // Re-validate immediately prior to write to mitigate TOCTOU symlink swaps
      if (!resolveSafeNotebookPath(notebookDocument.uri, rawFilePath)) {
        vscode.window.showErrorMessage(`Blocked writing linked file: ${rawFilePath}`);
        continue;
      }

      try {
        const sparqlQuery = cell.document.getText().replace(/^# from file.*[\r\n]/, '');
        const content = Buffer.from(sparqlQuery, 'utf-8');
        await vscode.workspace.fs.writeFile(targetUri, content);
      } catch (error) {
        vscode.window.showErrorMessage(`Error writing file: ${rawFilePath}: ${error}`);
        console.error('Error writing file:', error);
      }
    }
  }));

};

// this method is called when your extension is deactivated
export function deactivate() { }
