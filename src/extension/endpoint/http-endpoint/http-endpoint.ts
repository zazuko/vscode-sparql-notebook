import { Disposable, NotebookCellExecution, workspace } from 'vscode';
import { getAcceptHeader, getContentTypeHeader } from '../sparql-utils';
import { Endpoint, SimpleHttpResponse } from '../endpoint';
import { SparqlQuery } from '../model/sparql-query';
import { MimeType } from '../../const/enum/mime-type';
import {
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_REQUEST_TIMEOUT_SECONDS,
  fetchWithSafeRedirects,
  normalizeRequestTimeoutMs,
  readResponseTextWithLimit,
} from '../../notebook/endpoint-url-security';

export interface HttpEndpointOptions {
  validateRedirect?: (nextUrl: URL, previousUrl: URL) => Promise<boolean> | boolean;
  timeoutMs?: number;
  maxResponseBytes?: number;
}

function redactUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = '[REDACTED]';
      parsed.password = '[REDACTED]';
    }
    return parsed.href;
  } catch {
    return '[INVALID URL]';
  }
}

function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    sanitized[key] = key.toLowerCase() === 'authorization' ? '[REDACTED]' : value;
  }
  return sanitized;
}

/**
 * Represents an HTTP SPARQL endpoint.
 */
export class HttpEndpoint extends Endpoint {
  #url: string;
  #user: string;
  #password: string;
  #validateRedirect?: (nextUrl: URL, previousUrl: URL) => Promise<boolean> | boolean;
  #timeoutMsOverride?: number;
  #maxResponseBytes: number;
  readonly isQLeverEndpoint: boolean;

  /**
   * Creates a new instance of the HttpEndpoint class.
   * @param endpointUrl - The URL of the SPARQL endpoint.
   * @param user - The username for authentication.
   * @param password - The password for authentication.
   * @param isQLever - Whether the endpoint is a QLever store.
   * @param options - Optional redirect validation, timeout, and response size settings.
   */
  constructor(
    endpointUrl: string,
    user: string,
    password: string,
    isQLever: boolean = false,
    options?: HttpEndpointOptions
  ) {
    super();
    this.#url = endpointUrl;
    this.#user = user;
    this.#password = password;
    this.isQLeverEndpoint = isQLever;
    this.#validateRedirect = options?.validateRedirect;
    this.#timeoutMsOverride = options?.timeoutMs;
    this.#maxResponseBytes = options?.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  }

  get url(): string {
    return this.#url;
  }

  #getRequestTimeoutMs(): number {
    if (this.#timeoutMsOverride !== undefined) {
      return this.#timeoutMsOverride;
    }
    const configuredSeconds = workspace
      .getConfiguration('sparqlbook')
      .get<number>('requestTimeoutSeconds', DEFAULT_REQUEST_TIMEOUT_SECONDS);
    return normalizeRequestTimeoutMs(configuredSeconds);
  }

  async #executeBoundedPost(
    headers: Record<string, string>,
    body: string,
    execution?: NotebookCellExecution
  ): Promise<{ response: Response; data: string }> {
    const abortController = new AbortController();
    const timeoutMs = this.#getRequestTimeoutMs();
    let timedOut = false;
    let cancelled = false;
    let cancelSubscription: Disposable | undefined;

    if (execution) {
      cancelSubscription = execution.token.onCancellationRequested(() => {
        console.warn('Request cancelled');
        cancelled = true;
        abortController.abort();
      });
    }

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, timeoutMs);

    try {
      const response = await fetchWithSafeRedirects(
        this.#url,
        {
          method: 'POST',
          headers,
          body,
          signal: abortController.signal,
        },
        {
          validateRedirect: this.#validateRedirect,
        }
      );

      const data = await readResponseTextWithLimit(response, this.#maxResponseBytes);
      return { response, data };
    } catch (err: unknown) {
      if (timedOut) {
        const timeoutSeconds = Math.max(1, Math.round(timeoutMs / 1000));
        throw new Error(
          `Request timed out after ${timeoutSeconds} seconds (adjust "sparqlbook.requestTimeoutSeconds" if needed).`
        );
      }
      if (cancelled || (err instanceof Error && err.name === 'AbortError')) {
        throw new Error('Request was aborted');
      }
      throw err;
    } finally {
      clearTimeout(timeoutHandle);
      cancelSubscription?.dispose();
    }
  }

  /**
   * Executes a SPARQL query against the endpoint using fetch.
   * @param sparqlQuery - The SPARQL query to execute.
   * @param execution - The execution object.
   */
  public async query(sparqlQuery: SparqlQuery, execution?: NotebookCellExecution): Promise<SimpleHttpResponse> {
    const queryKind = sparqlQuery.kind;
    const contentType = getContentTypeHeader(queryKind);
    const acceptContentType = getAcceptHeader(queryKind);
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      Accept: acceptContentType,
    };

    // QLever update queries use Bearer token auth; otherwise use Basic Auth if credentials are present
    if (sparqlQuery.isUpdateQuery && this.isQLeverEndpoint) {
      if (this.#password) {
        headers['Authorization'] = `Bearer ${this.#password}`;
      }
    } else if (this.#user && this.#password) {
      const encoded = Buffer.from(`${this.#user}:${this.#password}`).toString('base64');
      headers['Authorization'] = `Basic ${encoded}`;
    }

    // set the useragent header to vscode extension
    headers['User-Agent'] = 'Mozilla/5.0 (compatible; vscode-sparql-notebook)';

    console.log('Executing SPARQL query (fetch):', { url: redactUrlForLog(this.#url), headers: redactHeaders(headers) });

    const { response, data } = await this.#executeBoundedPost(headers, sparqlQuery.queryString, execution);

    const mimeTypeStr = response.headers.get('content-type') || '';
    console.log('SPARQL query response:', response.status, response.statusText, mimeTypeStr);

    if (this.isQLeverEndpoint && sparqlQuery.isUpdateQuery && response.status === 200) {
      try {
        JSON.parse(data);
      } catch {
        throw new Error('Invalid JSON response from QLever update endpoint.');
      }
      const httpResponse: SimpleHttpResponse = {
        headers: { "content-type": MimeType.plainText },
        data: 'experimental',
        status: response.status,
        statusText: response.statusText
      };
      return httpResponse;
    }

    const httpResponse: SimpleHttpResponse = {
      headers: { "content-type": mimeTypeStr.split(';')[0] },
      data,
      status: response.status,
      statusText: response.statusText
    };
    return httpResponse;
  }

  /**
   * Validates a SHACL graph against the endpoint.
   * @param shaclGraphAsTurtle - The SHACL graph to validate.
   * @param execution - The execution object.
   */
  public async validate(shaclGraphAsTurtle: string, execution?: NotebookCellExecution): Promise<SimpleHttpResponse> {
    const headers: Record<string, string> = {
      'Content-Type': 'text/turtle',
      Accept: 'text/turtle',
    };

    // Basic Auth if needed
    if (this.#user && this.#password) {
      const encoded = Buffer.from(`${this.#user}:${this.#password}`).toString('base64');
      headers['Authorization'] = `Basic ${encoded}`;
    }

    headers['User-Agent'] = 'Mozilla/5.0 (compatible; vscode-sparql-notebook)';

    console.log('Executing SHACL validation (fetch):', { url: redactUrlForLog(this.#url), headers: redactHeaders(headers) });

    const { response, data } = await this.#executeBoundedPost(headers, shaclGraphAsTurtle, execution);

    const mimeTypeStr = response.headers.get('content-type') || '';
    console.log('SHACL validation response:', response.status, response.statusText, mimeTypeStr);

    const httpResponse: SimpleHttpResponse = {
      headers: { "content-type": mimeTypeStr.split(';')[0] },
      data,
      status: response.status,
      statusText: response.statusText
    };
    return httpResponse;
  }
}
