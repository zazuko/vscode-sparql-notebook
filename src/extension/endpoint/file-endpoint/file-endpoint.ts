
import { NotebookCellExecution, Uri, window } from 'vscode';
import * as fs from 'fs';

import { Endpoint, SimpleHttpResponse } from '../endpoint';
import { RdfMimeType, SparqlStore } from '../../sparql-store/sparql-store';
import { SparqlQuery } from '../model/sparql-query';
import { SPARQLQueryKind } from "../../const/enum/sparql-query-kind";
import { MimeType } from '../../const/enum/mime-type';
import SHACLValidator from 'rdf-validate-shacl';
import { Readable } from 'stream';

import { rdfEnvironment, prefixList } from '../../rdf/rdf-environment';

export const DEFAULT_MAX_RDF_FILE_BYTES = 100 * 1024 * 1024; // 100 MiB

async function readRdfFileWithSizeLimit(
    filePath: string,
    maxBytes: number = DEFAULT_MAX_RDF_FILE_BYTES
): Promise<string> {
    const stats = await fs.promises.stat(filePath);
    if (!stats.isFile()) {
        throw new Error(`Path is not a regular file: ${filePath}`);
    }
    if (stats.size > maxBytes) {
        const limitMb = Math.round(maxBytes / (1024 * 1024));
        throw new Error(`RDF file exceeds maximum supported size of ${limitMb} MB.`);
    }
    return fs.promises.readFile(filePath, 'utf-8');
}

/**
 * Represents an HTTP SPARQL endpoint.
 */
export class FileEndpoint extends Endpoint {
    override isQLeverEndpoint: boolean = false;

    #url: string = '';
    readonly #store: SparqlStore;

    /**
     * Creates a new instance of the HttpEndpoint class.
     * @param endpointUrl - The URL of the SPARQL endpoint.
     * @param user - The username for authentication.
     * @param password - The password for authentication.
     */
    constructor() {
        super();
        this.#store = new SparqlStore();
    }

    /**
     * Getter for the URL of the SPARQL endpoint. In this case a file path.
     * 
     * @returns The URL of the SPARQL endpoint.
     */
    get url(): string {
        return this.#url;
    }

    useDefaultGraphAsUnion() {
        this.#store.setQueryOptions({ use_default_graph_as_union: true });
    }

    /**
     * Adds a file to the endpoint.
     * 
     * @param rdfFile - The file to add.
     * @returns True if the file was loaded successfully, false otherwise.
     */
    public async addFile(rdfFile: Uri): Promise<boolean> {
        this.#url = rdfFile.path;
        if (!rdfFile) {
            // show window error message
            window.showErrorMessage('No file selected');
            return false;
        }

        const mimeType = this.getMimeType(rdfFile);

        if (!mimeType) {
            // show window error message
            window.showErrorMessage('File format not supported');
            return false;
        }

        try {
            const fileContent = await readRdfFileWithSizeLimit(rdfFile.fsPath);
            this.#store.load(fileContent, mimeType, rdfFile);
            return true;
        } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            window.showErrorMessage(`File error: ${message}`);
            console.error(e);
            return false;
        }
    }

    /**
     * Executes a SPARQL query against the endpoint.
     * @param sparqlQuery - The SPARQL query to execute.
     * @param execution - The execution object.
     */
    public async query(sparqlQuery: SparqlQuery, _execution?: NotebookCellExecution): Promise<SimpleHttpResponse> | never {
        const handler = this.getQueryKindHandler(sparqlQuery.kind);

        if (!handler) {
            throw new Error(`Query type "${sparqlQuery.kind}" is not supported by FileEndpoint`);
        }

        return {
            headers: { 'content-type': handler.contentType },
            data: handler.execute(sparqlQuery),
            status: 200,
            statusText: 'OK'
        };
    }

    private getMimeType(rdfFile: Uri): RdfMimeType | undefined {
        if (rdfFile.fsPath.endsWith('.ttl')) {
            return RdfMimeType.turtle;
        } else if (rdfFile.fsPath.endsWith('.nt')) {
            return RdfMimeType.nTriples;
        } else if (rdfFile.fsPath.endsWith('.rdf')) {
            return RdfMimeType.rdfXML;
        } else if (rdfFile.fsPath.endsWith('.trig')) {
            return RdfMimeType.trig;
        } else if (rdfFile.fsPath.endsWith('.nq')) {
            return RdfMimeType.nQuads;
        }
        return undefined;
    }

    private getQueryKindHandler(kind: SPARQLQueryKind): { contentType: string, execute: (query: SparqlQuery) => string } | undefined {
        switch (kind) {
            case SPARQLQueryKind.ask:
                return {
                    contentType: MimeType.sparqlResultsJson,
                    execute: (q) => this.#store.ask(q)
                };
            case SPARQLQueryKind.select:
                return {
                    contentType: MimeType.sparqlResultsJson,
                    execute: (q) => this.#store.select(q)
                };
            case SPARQLQueryKind.describe:
                return {
                    contentType: MimeType.turtle,
                    execute: (q) => this.#store.describe(q)
                };
            case SPARQLQueryKind.construct:
                return {
                    contentType: MimeType.turtle,
                    execute: (q) => this.#store.construct(q)
                };
            case SPARQLQueryKind.insert:
            case SPARQLQueryKind.delete:
            case SPARQLQueryKind.load:
            case SPARQLQueryKind.clear:
            case SPARQLQueryKind.drop:
            case SPARQLQueryKind.create:
                return {
                    contentType: MimeType.plainText,
                    execute: (q) => {
                        this.#store.update(q);
                        return 'Update successful';
                    }
                };
            default:
                return undefined;
        }
    }

    /**
     * SHACL validation is not supported for file endpoint.
     * @param shaclGraphAsTurtle - The SHACL graph in Turtle format.
     * @param execution - The execution object.
     */
    public async validate(shaclGraphAsTurtle: string, _execution: NotebookCellExecution): Promise<SimpleHttpResponse> {

        const fileUri = Uri.file(this.#url);
        const mimeType = this.getMimeType(fileUri);
        const dataDataset = await rdfEnvironment.dataset();
        try { // file 
            if (!mimeType) {
                return Promise.reject(new Error("SHACL validation failed: File format not supported"));
            }
            // Read file content with size guard
            const fileContent = await readRdfFileWithSizeLimit(fileUri.fsPath);

            const dataStream = rdfEnvironment.formats.parsers.import(mimeType, Readable.from([fileContent]));
            if (!dataStream) {
                return Promise.reject(new Error(`No parser error file ${fileUri.fsPath} with mimeType: ${mimeType}`));
            }
            dataStream.on('prefix', (prefix, namespace) => {
                prefixList.addPrefix(prefix, namespace);
            });

            await dataDataset.import(dataStream as unknown as Parameters<typeof dataDataset.import>[0]);

        } catch (error) {
            return Promise.reject(new Error("SHACL validation failed: Input file " + fileUri.fsPath + " " + error));
        }

        try { // shapes graph   
            const shapeStream = rdfEnvironment.formats.parsers.import(MimeType.turtle, Readable.from([shaclGraphAsTurtle]));
            if (!shapeStream) {
                return Promise.reject(new Error(`No parser found for SHACL graph with mimeType: ${MimeType.turtle}`));
            }

            shapeStream.on('prefix', (prefix, namespace) => {
                prefixList.addPrefix(prefix, namespace);
            });

            const shapeDataset = await rdfEnvironment.dataset().import(shapeStream as unknown as Parameters<typeof dataDataset.import>[0]);

            const validator = new SHACLValidator(shapeDataset as unknown as ConstructorParameters<typeof SHACLValidator>[0]);
            const report = await validator.validate(dataDataset);
            const reportDataset = rdfEnvironment.dataset().addAll(report.dataset);

            const reportTurtle = await reportDataset.serialize(
                { format: MimeType.turtle, prefixes: prefixList.serializerPrefixes }
            );

            const response: SimpleHttpResponse = {
                headers: { 'content-type': MimeType.turtle },
                data: reportTurtle,
                status: 200,
                statusText: 'OK'
            };
            return Promise.resolve(response);
        } catch (error) {
            return Promise.reject(new Error("SHACL validation failed: SHACL cell parse error " + error));
        }
    }
}
