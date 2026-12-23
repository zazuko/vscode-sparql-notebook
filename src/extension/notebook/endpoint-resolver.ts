
import { Endpoint, FileEndpoint, HttpEndpoint } from "../endpoint";
import { EndpointKind } from "../endpoint/const/endpoint-kind";
import { SparqlQuery } from '../endpoint/model/sparql-query';
import { notebookEndpoint } from '../endpoint/endpoint';
import { NotebookFileLoader } from './notebook-file-loader';
import { Uri, window } from 'vscode';
import { connectionManager } from '../extension';

const ALLOWED_INLINE_PROTOCOLS = new Set(['http:', 'https:']);

function parseAndValidateInlineHttpUrl(rawUrl: string): URL | null {
    try {
        const parsed = new URL(rawUrl);
        if (!ALLOWED_INLINE_PROTOCOLS.has(parsed.protocol)) {
            return null;
        }
        if (parsed.username || parsed.password) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

function isLocalOrPrivateHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host === '::1' || host === '0.0.0.0' || host.endsWith('.local')) {
        return true;
    }
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
        return true;
    }
    const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!ipv4Match) {
        return false;
    }
    const [, a, b] = ipv4Match.map(Number);
    return (
        a === 127 ||
        a === 10 ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 169 && b === 254)
    );
}

function isConfiguredEndpointUrl(url: URL): boolean {
    try {
        const connections = connectionManager.getConnections();
        return connections.some(cfg => cfg.endpointURL === url.href || cfg.updateEndpointURL === url.href);
    } catch {
        return false;
    }
}

export class EndpointResolver {

    private fileLoader: NotebookFileLoader;
    private approvedInlineEndpoints = new Set<string>();

    constructor() {
        this.fileLoader = new NotebookFileLoader();
    }

    /**
     * Returns an Endpoint instance for the given SPARQL query, either from the document or the global connection.
     * 
     * @param sparqlQuery - The SPARQL query to get the endpoint for.
     * @param notebookUri - The URI of the current notebook, used for resolving relative file paths.
     * @returns An Endpoint instance for the given SPARQL query, or null if no endpoint could be found.
     */
    public async getDocumentOrConnectionClient(sparqlQuery: SparqlQuery, notebookUri?: Uri): Promise<Endpoint | null> {

        const documentEndpointSet = sparqlQuery.extractEndpoint();
        const documentEndpoints = documentEndpointSet.getEndpoints();

        const queryOptions = sparqlQuery.extractQueryOptions();

        if (documentEndpoints.length > 0) {

            if (documentEndpoints[0].kind === EndpointKind.Http) {
                const parsedUrl = parseAndValidateInlineHttpUrl(documentEndpoints[0].endpoint);
                if (!parsedUrl) {
                    window.showErrorMessage(`Blocked invalid or unsafe inline endpoint URL: ${documentEndpoints[0].endpoint}`);
                    return null;
                }
                if (!await this.confirmInlineEndpoint(parsedUrl)) {
                    return null;
                }
                return new HttpEndpoint(parsedUrl.href, "", "");
            }

            if (documentEndpoints[0].kind === EndpointKind.File) {
                // file endpoint
                const oxigraphStore = new FileEndpoint();

                for (const extractFileEndpoint of documentEndpoints) {
                    await this.fileLoader.loadFileToStore(extractFileEndpoint.endpoint, oxigraphStore, notebookUri);
                }

                if (queryOptions.size > 0) {
                    const hasUseDefaultGraphAsUnion = queryOptions.get('use_default_graph_as_union');

                    if (hasUseDefaultGraphAsUnion && hasUseDefaultGraphAsUnion === 'true') {
                        oxigraphStore.useDefaultGraphAsUnion();
                    }
                }

                return oxigraphStore;
            }
        }

        // its not a document endpoint use notebook endpoint configuration
        if (sparqlQuery.isUpdateQuery) {
            return notebookEndpoint.updateEndpoint;
        }
        return notebookEndpoint.endpoint;
    }

    private async confirmInlineEndpoint(url: URL): Promise<boolean> {
        if (this.approvedInlineEndpoints.has(url.href) || isConfiguredEndpointUrl(url)) {
            return true;
        }

        const localWarning = isLocalOrPrivateHost(url.hostname)
            ? ' Warning: this targets a local or private network address.'
            : '';
        const choice = await window.showWarningMessage(
            `This cell specifies an inline SPARQL endpoint (${url.href}). Allow sending the query to this URL?${localWarning}`,
            { modal: true },
            'Allow'
        );

        if (choice === 'Allow') {
            this.approvedInlineEndpoints.add(url.href);
            return true;
        }
        return false;
    }
}
