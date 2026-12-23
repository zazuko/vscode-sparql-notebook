import { ExtractedEndpoint } from "./extracted-endpoint";

/**
 * Class representing a set of inline SPARQL endpoints extracted from cell comments.
 * It can contain multiple endpoints of different kinds (file, http).
 */
export class EndpointSet {
    readonly #endpoints: ExtractedEndpoint[];

    constructor(endpoints: ExtractedEndpoint[]) {
        this.#endpoints = endpoints;
    }

    get #hasHttpEndpoint(): boolean {
        return this.#endpoints.some(e => e.kind === 'http');
    }

    get #hasFileEndpoint(): boolean {
        return this.#endpoints.some(e => e.kind === 'file');
    }

    /**
     * Returns a human-readable validation error if the inline endpoint declarations
     * are conflicting or invalid (e.g., mixing file and HTTP endpoints, or declaring
     * multiple HTTP endpoints), or `null` when valid.
     */
    get validationError(): string | null {
        if (this.#hasFileEndpoint && this.#hasHttpEndpoint) {
            return 'SPARQL query contains both file and http endpoints. Please remove one of them.';
        }

        if (this.#hasHttpEndpoint && this.#endpoints.length > 1) {
            return 'SPARQL query contains multiple http endpoints. Please remove all but one.';
        }

        return null;
    }

    /**
     * Returns true when the cell declared conflicting/invalid inline endpoints.
     * Callers executing queries MUST fail closed when this is true instead of
     * falling back to a globally connected endpoint.
     */
    get hasError(): boolean {
        return this.validationError !== null;
    }

    /**
     * Get the configured endpoints from the SPARQL query.
     *
     * Returns an empty array if no endpoints were declared or if the declared
     * endpoints are conflicting (check `validationError` / `hasError` to distinguish).
     *
     * @returns the extracted endpoints from the SPARQL query.
     */
    getEndpoints(): ExtractedEndpoint[] {
        if (this.#endpoints.length === 0 || this.validationError !== null) {
            return [];
        }
        return this.#endpoints;
    }
}
