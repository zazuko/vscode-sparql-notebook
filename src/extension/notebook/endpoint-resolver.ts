import { Disposable, Uri, window, workspace } from 'vscode';
import { Endpoint, FileEndpoint, HttpEndpoint } from "../endpoint";
import { EndpointKind } from "../endpoint/const/endpoint-kind";
import { SparqlQuery } from '../endpoint/model/sparql-query';
import { notebookEndpoint } from '../endpoint/endpoint';
import { NotebookFileLoader } from './notebook-file-loader';
import { connectionManager } from '../extension';
import {
    parseAndValidateInlineHttpUrl,
    resolvesToLocalOrPrivateHost,
} from './endpoint-url-security';

export interface EndpointResolutionResult {
    endpoint: Endpoint | null;
    errorMessage?: string;
}

function isConfiguredEndpointUrl(url: URL): boolean {
    try {
        const connections = connectionManager.getConnections();
        return connections.some(cfg => cfg.endpointURL === url.href || cfg.updateEndpointURL === url.href);
    } catch {
        return false;
    }
}

export class EndpointResolver implements Disposable {

    private fileLoader: NotebookFileLoader;
    private approvedInlineEndpointsByNotebook = new Map<string, Set<string>>();
    private closeSubscription: Disposable;

    constructor() {
        this.fileLoader = new NotebookFileLoader();
        this.closeSubscription = workspace.onDidCloseNotebookDocument((notebook) => {
            this.approvedInlineEndpointsByNotebook.delete(notebook.uri.toString());
        });
    }

    /**
     * Resolves an Endpoint instance for the given SPARQL query, failing closed when
     * inline endpoint declarations are invalid, conflicting, or not approved.
     */
    public async resolveEndpoint(sparqlQuery: SparqlQuery, notebookUri?: Uri): Promise<EndpointResolutionResult> {
        const documentEndpointSet = sparqlQuery.extractEndpoint();

        // Fail closed on conflicting inline endpoints: never fall back to global notebookEndpoint
        if (documentEndpointSet.validationError) {
            window.showErrorMessage(documentEndpointSet.validationError);
            return { endpoint: null, errorMessage: documentEndpointSet.validationError };
        }

        const documentEndpoints = documentEndpointSet.getEndpoints();
        const queryOptions = sparqlQuery.extractQueryOptions();

        if (documentEndpoints.length > 0) {
            if (documentEndpoints[0].kind === EndpointKind.Http) {
                const parsedUrl = parseAndValidateInlineHttpUrl(documentEndpoints[0].endpoint);
                if (!parsedUrl) {
                    const errorMessage = `Blocked invalid or unsafe inline endpoint URL: ${documentEndpoints[0].endpoint}`;
                    window.showErrorMessage(errorMessage);
                    return { endpoint: null, errorMessage };
                }

                const initialIsLocalOrPrivate = await resolvesToLocalOrPrivateHost(parsedUrl.hostname);
                if (!await this.confirmInlineEndpoint(parsedUrl, notebookUri, initialIsLocalOrPrivate)) {
                    return {
                        endpoint: null,
                        errorMessage: `Execution cancelled: inline endpoint (${parsedUrl.href}) was not approved.`,
                    };
                }

                return {
                    endpoint: new HttpEndpoint(parsedUrl.href, "", "", false, {
                        validateRedirect: async (nextUrl: URL, previousUrl: URL): Promise<boolean> => {
                            const nextIsLocalOrPrivate = await resolvesToLocalOrPrivateHost(nextUrl.hostname);
                            if (!initialIsLocalOrPrivate && nextIsLocalOrPrivate) {
                                window.showErrorMessage(
                                    `Blocked redirect from public inline endpoint to local or private address: ${nextUrl.href}`
                                );
                                return false;
                            }
                            if (nextUrl.origin !== previousUrl.origin) {
                                return this.confirmInlineEndpoint(nextUrl, notebookUri, nextIsLocalOrPrivate);
                            }
                            return true;
                        },
                    }),
                };
            }

            if (documentEndpoints[0].kind === EndpointKind.File) {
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

                return { endpoint: oxigraphStore };
            }
        }

        // No inline endpoint declared: use global notebook endpoint configuration
        if (sparqlQuery.isUpdateQuery) {
            return { endpoint: notebookEndpoint.updateEndpoint };
        }
        return { endpoint: notebookEndpoint.endpoint };
    }

    /**
     * Returns an Endpoint instance for the given SPARQL query, either from the document or the global connection.
     *
     * @param sparqlQuery - The SPARQL query to get the endpoint for.
     * @param notebookUri - The URI of the current notebook, used for resolving relative file paths.
     * @returns An Endpoint instance for the given SPARQL query, or null if no endpoint could be found.
     */
    public async getDocumentOrConnectionClient(sparqlQuery: SparqlQuery, notebookUri?: Uri): Promise<Endpoint | null> {
        const result = await this.resolveEndpoint(sparqlQuery, notebookUri);
        return result.endpoint;
    }

    private getNotebookApprovalKey(notebookUri?: Uri): string {
        return notebookUri ? notebookUri.toString() : '<untitled>';
    }

    private async confirmInlineEndpoint(
        url: URL,
        notebookUri?: Uri,
        knownLocalOrPrivate?: boolean
    ): Promise<boolean> {
        const notebookKey = this.getNotebookApprovalKey(notebookUri);
        const approvedForNotebook = this.approvedInlineEndpointsByNotebook.get(notebookKey);
        if (approvedForNotebook?.has(url.href) || isConfiguredEndpointUrl(url)) {
            return true;
        }

        const isLocalOrPrivate = knownLocalOrPrivate ?? await resolvesToLocalOrPrivateHost(url.hostname);
        const localWarning = isLocalOrPrivate
            ? ' Warning: this targets a local or private network address.'
            : '';
        const choice = await window.showWarningMessage(
            `This cell specifies an inline SPARQL endpoint (${url.href}). Allow sending the query to this URL?${localWarning}`,
            { modal: true },
            'Allow'
        );

        if (choice === 'Allow') {
            let set = this.approvedInlineEndpointsByNotebook.get(notebookKey);
            if (!set) {
                set = new Set<string>();
                this.approvedInlineEndpointsByNotebook.set(notebookKey, set);
            }
            set.add(url.href);
            return true;
        }
        return false;
    }

    public dispose(): void {
        this.closeSubscription.dispose();
        this.approvedInlineEndpointsByNotebook.clear();
    }
}
