import { WebviewPanel, ExtensionContext, ViewColumn, window, Uri, TreeItemCollapsibleState } from "vscode";

import * as fs from "fs";
import * as path from "path";

import { EndpointConnectionTreeDataProvider } from "../../sparql-connection-menu/endpoint-tree-data-provider.class";
import { SparqlNotebookCellStatusBarItemProvider } from "../../notebook/SparqlNotebookCellStatusBarItemProvider";
import { EndpointConnectionListItem } from "../../sparql-connection-menu/endpoint-connection-list-item.class";
import { EndpointConfigurationV1, EndpointConfigurationV1WithPassword } from "../../model/endpoint-configuration-v1";
import { connectionManager } from "../../extension";
import { connectToEndpoint } from "../../commands/sparql-connection/connect-to-endpoint";

const ALLOWED_READ_URL_PROTOCOLS = new Set(['http:', 'https:', 'file:']);
const ALLOWED_UPDATE_URL_PROTOCOLS = new Set(['http:', 'https:']);

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function isValidEndpointUrl(value: string, allowedProtocols: Set<string>): boolean {
    if (!value) {
        return true;
    }
    try {
        const parsed = new URL(value);
        if (!allowedProtocols.has(parsed.protocol)) {
            return false;
        }
        if (parsed.protocol === 'file:') {
            return Boolean(parsed.pathname && parsed.pathname !== '/' && Uri.parse(value).fsPath);
        }
        return true;
    } catch {
        return false;
    }
}

function isFileUrl(value: string | undefined): boolean {
    if (!value) {
        return false;
    }
    try {
        return new URL(value).protocol === 'file:';
    } catch {
        return false;
    }
}

function sanitizeConnectionUpdate(data: unknown): Partial<EndpointConfigurationV1WithPassword> | null {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return null;
    }
    const raw = data as Record<string, unknown>;
    if (typeof raw['id'] !== 'string' || raw['id'].trim().length === 0) {
        return null;
    }

    const sanitized: Partial<EndpointConfigurationV1WithPassword> = {
        id: raw['id'],
    };

    if (typeof raw['configVersion'] === 'number' && Number.isFinite(raw['configVersion'])) {
        sanitized.configVersion = raw['configVersion'];
    }
    if (typeof raw['name'] === 'string') {
        sanitized.name = raw['name'];
    }
    if (typeof raw['endpointURL'] === 'string') {
        if (!isValidEndpointUrl(raw['endpointURL'], ALLOWED_READ_URL_PROTOCOLS)) {
            return null;
        }
        sanitized.endpointURL = raw['endpointURL'];
    }
    if (typeof raw['user'] === 'string') {
        sanitized.user = raw['user'];
    }
    if (typeof raw['updateEndpointURL'] === 'string') {
        if (!isValidEndpointUrl(raw['updateEndpointURL'], ALLOWED_UPDATE_URL_PROTOCOLS)) {
            return null;
        }
        sanitized.updateEndpointURL = raw['updateEndpointURL'];
    }
    if (typeof raw['updateUser'] === 'string') {
        sanitized.updateUser = raw['updateUser'];
    }
    if (typeof raw['isQLever'] === 'boolean') {
        sanitized.isQLever = raw['isQLever'];
    }
    if (typeof raw['password'] === 'string') {
        sanitized.password = raw['password'];
    }
    if (typeof raw['updatePassword'] === 'string') {
        sanitized.updatePassword = raw['updatePassword'];
    }
    if (typeof raw['qleverUpdateToken'] === 'string') {
        sanitized.qleverUpdateToken = raw['qleverUpdateToken'];
    }

    // File endpoints are strictly read-only
    if (isFileUrl(sanitized.endpointURL)) {
        sanitized.user = '';
        sanitized.isQLever = false;
        sanitized.updateEndpointURL = '';
        sanitized.updateUser = '';
        delete sanitized.password;
        delete sanitized.updatePassword;
        delete sanitized.qleverUpdateToken;
    }

    return sanitized;
}

export class EndpointEditorPanel {
    #panel: WebviewPanel | undefined;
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
            this.#panel = undefined;
        }, null, this.#context.subscriptions);

        // Register the webview message handler here so it is always attached to the correct panel
        this.#panel.webview.onDidReceiveMessage(async (message: unknown) => {
            if (!message || typeof message !== 'object') {
                return;
            }
            const msg = message as Record<string, unknown>;
            if (msg['type'] === 'update-connection') {
                const updatedConfigPartial = sanitizeConnectionUpdate(msg['data']);
                if (!updatedConfigPartial) {
                    console.warn('Rejected invalid update-connection message from webview');
                    window.showErrorMessage('Invalid endpoint configuration data.');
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

        const csp = [
            "default-src 'none'",
            `script-src ${panel.webview.cspSource}`,
            `style-src ${panel.webview.cspSource} 'unsafe-inline'`,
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

        // Rewrite local resource URLs to webview URIs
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
