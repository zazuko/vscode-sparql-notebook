import * as vscode from "vscode";

import { extensionId, storageKey } from "../../extension";
import { EndpointConnectionTreeDataProvider } from "../../sparql-connection-menu/endpoint-tree-data-provider.class";
import { EndpointConnectionListItem } from "../../sparql-connection-menu/endpoint-connection-list-item.class";
import { EndpointConfigurationV1 } from "../../model/endpoint-configuration-v1";
import { notebookEndpoint } from "../../endpoint/endpoint";
import { SparqlNotebookCellStatusBarItemProvider } from "../../notebook/SparqlNotebookCellStatusBarItemProvider";
import { EndpointEditorPanel } from "../../ui/editor/editor-panel";

export function deleteConnection(
    context: vscode.ExtensionContext,
    connectionsSidepanel: EndpointConnectionTreeDataProvider,
    sparqlNotebookCellStatusBarItemProvider?: SparqlNotebookCellStatusBarItemProvider,
    endpointEditorPanel?: EndpointEditorPanel
) {
    return async (item: EndpointConnectionListItem) => {
        const deletedId = item.config.id;
        const wasActive = Boolean(deletedId && connectionsSidepanel.isActive(deletedId));

        const endpointConfigurationList = context.globalState.get<EndpointConfigurationV1[]>(storageKey, []);

        // remove item from list
        const listWithoutItem = endpointConfigurationList.filter(({ id }) => id !== deletedId);

        // update global state without item
        await context.globalState.update(storageKey, listWithoutItem);

        // delete all associated secrets from SecretStorage
        const secretKeys = new Set<string>([
            item.config.passwordKey ?? '',
            item.config.updatePasswordKey ?? '',
            deletedId ? `${extensionId}.${deletedId}` : '',
            deletedId ? `${extensionId}.${deletedId}.updatePassword` : '',
            deletedId ? `${extensionId}.${deletedId}.qleverUpdateToken` : '',
            item.config.name ?? '',
            item.config.name ? `${extensionId}.${item.config.name}` : '',
        ]);

        for (const key of secretKeys) {
            if (key) {
                await context.secrets.delete(key);
            }
        }

        // Disconnect and clear in-memory endpoint credentials if the deleted connection was active
        if (wasActive) {
            notebookEndpoint.endpoint = null;
            notebookEndpoint.updateEndpoint = null;
            connectionsSidepanel.setActive(null);
            sparqlNotebookCellStatusBarItemProvider?.updateCellStatusBarItems();
        } else {
            connectionsSidepanel.refresh();
        }

        if (deletedId) {
            endpointEditorPanel?.handleConnectionDeleted(deletedId);
        }

        // show success message
        vscode.window.showInformationMessage(
            `Successfully deleted connection configuration "${item.config.name}"`
        );
    };

}
