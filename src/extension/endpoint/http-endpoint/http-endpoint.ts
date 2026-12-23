import { NotebookCellExecution } from 'vscode';
import { getAcceptHeader, getContentTypeHeader } from '../sparql-utils';
import { Endpoint, SimpleHttpResponse } from '../endpoint';
import { SparqlQuery } from '../model/sparql-query';
import { MimeType } from '../../const/enum/mime-type';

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
  readonly isQLeverEndpoint: boolean;

  /**
   * Creates a new instance of the HttpEndpoint class.
   * @param endpointUrl - The URL of the SPARQL endpoint.
   * @param user - The username for authentication.
   * @param password - The password for authentication.
   */
  constructor(endpointUrl: string, user: string, password: string, isQLever: boolean = false) {
    super();
    this.#url = endpointUrl;
    this.#user = user;
    this.#password = password;
    this.isQLeverEndpoint = isQLever;
  }

  get url(): string {
    return this.#url;
  }

  /**
   * Executes a SPARQL query against the endpoint using fetch.
   * @param sparqlQuery - The SPARQL query to execute.
   * @param execution - The execution object.
   */
  public async query(sparqlQuery: SparqlQuery, execution?: NotebookCellExecution): Promise<SimpleHttpResponse> {
    const abortController = new AbortController();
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

    if (execution) {
      execution.token.onCancellationRequested(() => {
        console.warn('Request cancelled');
        abortController.abort();
      });
    }

    console.log('Executing SPARQL query (fetch):', { url: this.#url, headers: redactHeaders(headers) });

    let response: Response;
    try {
      response = await fetch(this.#url, {
        method: 'POST',
        headers,
        body: sparqlQuery.queryString,
        signal: abortController.signal,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Request was aborted');
      }
      throw err;
    }

    const mimeTypeStr = response.headers.get('content-type') || '';



    console.log('SPARQL query response:', response.status, response.statusText, mimeTypeStr);
    const data = await response.text();

    if (this.isQLeverEndpoint && sparqlQuery.isUpdateQuery && response.status === 200) {

      JSON.parse(data);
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
    const abortController = new AbortController();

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

    if (execution) {
      execution.token.onCancellationRequested(() => {
        console.warn('Request cancelled');
        abortController.abort();
      });
    }

    console.log('Executing SHACL validation (fetch):', { url: this.#url, headers: redactHeaders(headers) });

    let response: Response;
    try {
      response = await fetch(this.#url, {
        method: 'POST',
        headers,
        body: shaclGraphAsTurtle,
        signal: abortController.signal,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Request was aborted');
      }
      throw err;
    }

    const mimeTypeStr = response.headers.get('content-type') || '';
    console.log('SHACL validation response:', response.status, response.statusText, mimeTypeStr);
    const data = await response.text();

    const httpResponse: SimpleHttpResponse = {
      headers: { "content-type": mimeTypeStr.split(';')[0] },
      data,
      status: response.status,
      statusText: response.statusText
    };
    return httpResponse;
  }
}
