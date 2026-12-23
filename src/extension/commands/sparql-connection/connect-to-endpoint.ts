import { ExtensionContext, window } from 'vscode';

import { Endpoint } from "../../endpoint";
import { storageKey, extensionId } from "../../extension";
import { notebookEndpoint } from '../../endpoint/endpoint';
import { SparqlNotebookCellStatusBarItemProvider } from '../../notebook/SparqlNotebookCellStatusBarItemProvider';
import { SparqlQuery } from '../../endpoint/model/sparql-query';
import { EndpointConnectionTreeDataProvider } from '../../sparql-connection-menu/endpoint-tree-data-provider.class';
import { EndpointConnectionListItem } from '../../sparql-connection-menu/endpoint-connection-list-item.class';
import { EndpointConfigurationV1 } from '../../model/endpoint-configuration-v1';
import { endpointFactory } from '../../endpoint/endpoint-factory';
import {
    hasEndpointOriginChanged,
    isInsecureRemoteHttpUrl,
    redactUrlCredentials,
} from '../../connection/connection-security';

async function confirmCleartextCredentialsIfNeeded(
    config: EndpointConfigurationV1,
    context: ExtensionContext
): Promise<boolean> {
    const readPassword = config.passwordKey ? await context.secrets.get(config.passwordKey) : undefined;
    const hasReadCreds = Boolean(config.user && readPassword);

    const updateKey = config.updatePasswordKey ?? `${extensionId}.${config.id}.updatePassword`;
    const updatePassword = await context.secrets.get(updateKey);
    const sameOriginAsRead = !hasEndpointOriginChanged(config.endpointURL, config.updateEndpointURL);
    // EndpointFactory.createUpdateEndpoint falls back to readPassword only for same-origin update endpoints
    const effectiveUpdatePassword = updatePassword || (sameOriginAsRead ? readPassword : undefined);
    const effectiveUpdateUser = config.updateUser || (sameOriginAsRead ? config.user : undefined);
    const hasUpdateCreds = Boolean(effectiveUpdateUser && effectiveUpdatePassword);
    const hasQleverToken = Boolean(config.isQLever && await context.secrets.get(`${extensionId}.${config.id}.qleverUpdateToken`));

    const sendsReadCredsOverHttp = hasReadCreds && isInsecureRemoteHttpUrl(config.endpointURL);
    const sendsUpdateCredsOverHttp = (hasUpdateCreds || hasQleverToken) && isInsecureRemoteHttpUrl(config.updateEndpointURL);

    if (!sendsReadCredsOverHttp && !sendsUpdateCredsOverHttp) {
        return true;
    }

    const choice = await window.showWarningMessage(
        `Connection "${config.name}" sends credentials over unencrypted HTTP. Use HTTPS to protect credentials in transit. Connect anyway?`,
        { modal: true },
        'Connect Anyway'
    );
    return choice === 'Connect Anyway';
}


/**
 * Connect to a SPARQL endpoint
 * 
 * @param context The extension context.
 * @param connectionsSidepanel The connections side panel.
 * @param sparqlNotebookCellStatusBarItemProvider The SPARQL notebook cell status bar item provider.
 * @returns A function that connects to the endpoint.
 */
export function connectToEndpoint(
    context: ExtensionContext,
    connectionsSidepanel: EndpointConnectionTreeDataProvider,
    sparqlNotebookCellStatusBarItemProvider: SparqlNotebookCellStatusBarItemProvider
) {
    return async (item?: EndpointConnectionListItem) => {
        let selectedId = item?.config.id;

        if (selectedId === undefined) {
            // no item selected, show quick pick
            const connections = context.globalState.get<EndpointConfigurationV1[]>(storageKey, []);
            const quickPickItems = connections.map(({ id, name }) => ({
                label: name,
                description: id,
                id,
            }));

            const picked = await window.showQuickPick(quickPickItems, {
                ignoreFocusOut: true,
                placeHolder: 'Select a SPARQL endpoint connection',
            });

            if (!picked) {
                window.showErrorMessage(`No endpoint connection selected.`);
                return;
            }
            selectedId = picked.id;
        }

        // find the connection configuration
        const endpointConfiguration = context.globalState.get<EndpointConfigurationV1[]>(storageKey, []).find(connection => connection.id === selectedId);


        if (endpointConfiguration === undefined) {
            // connection not found
            window.showErrorMessage(
                `"${selectedId}" not found. Please add the connection config in the sidebar before connecting.`
            );
            return;
        }

        // Require explicit confirmation before transmitting any credentials over unencrypted HTTP
        const allowed = await confirmCleartextCredentialsIfNeeded(endpointConfiguration, context);
        if (!allowed) {
            return;
        }

        const readEndpoint = await endpointFactory.createReadOnlyEndpoint(endpointConfiguration, context);

        if (readEndpoint === null) {
            notebookEndpoint.endpoint = null;
            notebookEndpoint.updateEndpoint = null;
            connectionsSidepanel.setActive(null);
        } else {
            const testedEndpoint = await testConnectionWithConfiguration(readEndpoint, endpointConfiguration);
            if (testedEndpoint) {
                notebookEndpoint.endpoint = testedEndpoint;
                connectionsSidepanel.setActive(endpointConfiguration.id);
                notebookEndpoint.updateEndpoint = await endpointFactory.createUpdateEndpoint(endpointConfiguration, context);
                window.showInformationMessage(`Successfully connected to "${endpointConfiguration.name}"`);
            }
        }
        // update the status bar of all SPARQL notebook cells
        sparqlNotebookCellStatusBarItemProvider.updateCellStatusBarItems();
    };
}


async function testConnectionWithConfiguration(endpoint: Endpoint, config: EndpointConfigurationV1): Promise<Endpoint | null> {
    try {
        const result = await endpoint.query(new SparqlQuery("SELECT * WHERE {?s ?p ?o.} LIMIT 1"));
        if (!result || result.status !== 200) {
            window.showErrorMessage(
                `Failed to connect to "${redactUrlCredentials(config.endpointURL)}". HTTP status: ${result?.status} ${result?.statusText ?? ''} ${result?.data ?? ''}`
            );
            return null;
        }
        return endpoint;
    } catch (err: unknown) {
        console.warn(err);
        const message = err instanceof Error ? err.message : String(err);
        window.showErrorMessage(
            `Failed to connect to "${config.name}": ${message}`
        );
        return null;
    }
}
