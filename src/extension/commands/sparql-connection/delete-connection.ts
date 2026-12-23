import * as vscode from "vscode";

import { extensionId, storageKey } from "../../extension";
import { EndpointConnectionTreeDataProvider } from "../../sparql-connection-menu/endpoint-tree-data-provider.class";
import { EndpointConnectionListItem } from "../../sparql-connection-menu/endpoint-connection-list-item.class";
import { EndpointConfigurationV1 } from "../../model/endpoint-configuration-v1";

export function deleteConnection(context: vscode.ExtensionContext, connectionsSidepanel: EndpointConnectionTreeDataProvider) {
    return async (item: EndpointConnectionListItem) => {
        const endpointConfigurationList = context.globalState.get<EndpointConfigurationV1[]>(storageKey, []);

        // remove item from list
        const listWithoutItem = endpointConfigurationList.filter(({ id }) => id !== item.config.id);

        // update global state without item
        await context.globalState.update(storageKey, listWithoutItem);

        // delete all associated secrets from SecretStorage
        const secretKeys = new Set<string>([
            item.config.passwordKey ?? '',
            item.config.updatePasswordKey ?? '',
            item.config.id ? `${extensionId}.${item.config.id}` : '',
            item.config.id ? `${extensionId}.${item.config.id}.updatePassword` : '',
            item.config.id ? `${extensionId}.${item.config.id}.qleverUpdateToken` : '',
            item.config.name ?? '',
            item.config.name ? `${extensionId}.${item.config.name}` : '',
        ]);

        for (const key of secretKeys) {
            if (key) {
                await context.secrets.delete(key);
            }
        }

        // refresh connections sidepanel
        connectionsSidepanel.refresh();

        // show success message
        vscode.window.showInformationMessage(
            `Successfully deleted connection configuration "${item.config.name}"`
        );
    };

}