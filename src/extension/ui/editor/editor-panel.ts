import { Disposable, WebviewPanel, ExtensionContext, ViewColumn, window, Uri, TreeItemCollapsibleState } from "vscode";

import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";

import { EndpointConnectionTreeDataProvider } from "../../sparql-connection-menu/endpoint-tree-data-provider.class";
import { SparqlNotebookCellStatusBarItemProvider } from "../../notebook/SparqlNotebookCellStatusBarItemProvider";
import { EndpointConnectionListItem } from "../../sparql-connection-menu/endpoint-connection-list-item.class";
import { EndpointConfigurationV1 } from "../../model/endpoint-configuration-v1";
import { connectionManager } from "../../extension";
import { connectToEndpoint } from "../../commands/sparql-connection/connect-to-endpoint";
import {
    isFileEndpointUrlString,
    sanitizeConnectionUpdatePayload,
} from "../../connection/connection-security";

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeConnectionUpdate(data: unknown) {
    const sanitized = sanitizeConnectionUpdatePayload(data);
    if (!sanitized) {
        return null;
    }
    if (isFileEndpointUrlString(sanitized.endpointURL) && !Uri.parse(sanitized.endpointURL!).fsPath) {
        return null;
    }
    return sanitized;
}

export class EndpointEditorPanel {
    #panel: WebviewPanel | undefined;
    #messageSubscription: Disposable | undefined;
    #context: ExtensionContext;
    #connectionsSidepanel: EndpointConnectionTreeDataProvider;
    #sparqlNotebookCellStatusBarItemProvider: SparqlNotebookCellStatusBarItemProvider;

    constructor(
        context: ExtensionContext,
        connectionsSidepanel: EndpointConnectionTreeDataProvider,
        sparqlNotebookCellStatusBarItemProvider: SparqlNotebookCellStatusBarItemProvider,
    ) {
        this.#context = context;
        this.#connectionsSidepanel = connectionsSidepanel;
        this.#sparqlNotebookCellStatusBarItemProvider = sparqlNotebookCellStatusBarItemProvider;
    }

    /**
     * Show the endpoint editor panel.
     * 
     * @returns void
     */
    public showPanel() {
        if (this.#panel) {
            this.#panel.reveal(ViewColumn.One);
            console.log('Revealed existing endpoint editor panel');
            return;
        }
        this.#panel = window.createWebviewPanel(
            'endpointEditor',
            'Endpoint Editor',
            ViewColumn.One,
            {
                enableScripts: true,
                localResourceRoots: [Uri.file(path.join(this.#context.extensionPath, 'out', 'webview', 'endpoint-view', 'browser'))
                ]
            }
        );
        this.#panel.webview.html = this.#getWebviewContent(this.#panel, this.#context.extensionPath);



        this.#panel.onDidDispose(() => {
            this.#messageSubscription?.dispose();
            this.#messageSubscription = undefined;
            this.#panel = undefined;
        }, null, this.#context.subscriptions);

        // Register the webview message handler here so it is always attached to the correct panel
        this.#messageSubscription = this.#panel.webview.onDidReceiveMessage(async (message: unknown) => {
            if (!message || typeof message !== 'object') {
                return;
            }
            const msg = message as Record<string, unknown>;
            if (msg['type'] === 'update-connection') {
                const updatedConfigPartial = sanitizeConnectionUpdate(msg['data']);
                if (!updatedConfigPartial) {
                    console.warn('Rejected invalid update-connection message from webview');
                    window.showErrorMessage('Invalid endpoint configuration data. URLs must not contain embedded credentials.');
                    return;
                }
                const updatedConfig = await connectionManager.update(updatedConfigPartial);
                this.#connectionsSidepanel.refresh();

                // inform the webview about the active connection change
                this.#panel?.webview.postMessage({ type: 'active-connection', data: updatedConfig });

                // connect to the updated endpoint
                const item = new EndpointConnectionListItem(updatedConfig, true, TreeItemCollapsibleState.None);
                connectToEndpoint(this.#context, this.#connectionsSidepanel, this.#sparqlNotebookCellStatusBarItemProvider)(item);
            } else if (msg['type'] === 'browse-file') {
                const uris = await window.showOpenDialog({
                    canSelectFiles: true,
                    canSelectFolders: false,
                    canSelectMany: false,
                    filters: {
                        'RDF Files': ['ttl', 'nt', 'rdf', 'trig', 'nq']
                    },
                    title: 'Select RDF File for Read-Only Endpoint'
                });
                if (uris && uris.length > 0) {
                    this.#panel?.webview.postMessage({
                        type: 'file-selected',
                        data: uris[0].toString(true)
                    });
                }
            }
        });
    }

    /**
     * Edit an existing endpoint connection.
     * 
     * @param config The updated connection configuration.
     */
    public editConnection(config: Partial<EndpointConfigurationV1>) {
        this.#panel?.webview.postMessage({ type: 'active-connection', data: config });
    }

    /**
     * Notify the open editor panel if a connection was deleted so stale state is cleared.
     */
    public handleConnectionDeleted(deletedId: string): void {
        this.#panel?.webview.postMessage({ type: 'connection-deleted', data: { id: deletedId } });
    }

    // Utility to get webview HTML for Angular app
    #getWebviewContent(panel: WebviewPanel, extensionPath: string) {
        const appDistPath = Uri.file(
            path.join(extensionPath, 'out', 'webview', 'endpoint-view', 'browser')
        );
        const indexHtmlPath = path.join(appDistPath.fsPath, 'index.html');
        let indexHtml = '';
        try {
            indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
        } catch (e) {
            const errorText = escapeHtml(e instanceof Error ? e.message : String(e));
            return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none';"></head><body><h1>Could not load Angular app</h1><pre>${errorText}</pre></body></html>`;
        }

        const nonce = crypto.randomBytes(16).toString('base64');

        // Remove any <base> tag (blocked by CSP base-uri 'none')
        indexHtml = indexHtml.replace(/<base\b[^>]*>/gi, '');

        // Inject CSP nonce for Angular's CSP_NONCE token
        if (indexHtml.includes('__CSP_NONCE__')) {
            indexHtml = indexHtml.replace(/__CSP_NONCE__/g, nonce);
        } else {
            indexHtml = indexHtml.replace(/<app-root\b([^>]*)>/i, `<app-root$1 ngCspNonce="${nonce}">`);
        }

        const csp = [
            "default-src 'none'",
            `script-src 'nonce-${nonce}' ${panel.webview.cspSource}`,
            `style-src ${panel.webview.cspSource} 'nonce-${nonce}'`,
            `img-src ${panel.webview.cspSource} data:`,
            `font-src ${panel.webview.cspSource}`,
            "connect-src 'none'",
            "object-src 'none'",
            "base-uri 'none'",
            "frame-ancestors 'none'"
        ].join('; ');
        const cspMetaTag = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;

        if (/<head[^>]*>/i.test(indexHtml)) {
            indexHtml = indexHtml.replace(/<head[^>]*>/i, (match) => `${match}\n  ${cspMetaTag}`);
        } else {
            indexHtml = `${cspMetaTag}\n${indexHtml}`;
        }

        // Attach nonce to script tags and rewrite local resource URLs to webview URIs
        indexHtml = indexHtml.replace(/<script\b([^>]*)>/gi, (match, attrs: string) => {
            if (/\bnonce=/i.test(attrs)) {
                return match;
            }
            return `<script nonce="${nonce}"${attrs}>`;
        });
        indexHtml = indexHtml.replace(/src="(.+?)"/g, (match, src: string) => {
            if (src.startsWith('http') || src.startsWith('data:')) {return match;}
            const resourceUri = panel.webview.asWebviewUri(Uri.file(path.join(appDistPath.fsPath, src)));
            return `src="${resourceUri}"`;
        });
        indexHtml = indexHtml.replace(/href="(.+?)"/g, (match, href: string) => {
            if (href.startsWith('http') || href.startsWith('data:') || href.startsWith('#')) {return match;}
            const resourceUri = panel.webview.asWebviewUri(Uri.file(path.join(appDistPath.fsPath, href)));
            return `href="${resourceUri}"`;
        });
        return indexHtml;
    }

}
