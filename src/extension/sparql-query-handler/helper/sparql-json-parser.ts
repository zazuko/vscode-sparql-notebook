export interface ParsedSparqlBindingTerm {
    type?: string;
    value: string;
}

export interface ParsedSparqlSelectResult {
    head?: { vars?: unknown[] };
    results?: { bindings?: unknown[] };
    [key: string]: unknown;
}

export interface ParsedSparqlAskResult {
    boolean: boolean;
    [key: string]: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatUnexpectedBodyPreview(raw: string): string {
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) {
        return '(empty response)';
    }
    const maxLen = 200;
    return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen)}…` : trimmed;
}

/**
 * Parses and validates a SPARQL SELECT JSON result string once.
 * Throws a descriptive Error on invalid JSON or unexpected response shape.
 */
export function parseSparqlSelectJson(resultJson: string): ParsedSparqlSelectResult {
    let parsed: unknown;
    try {
        parsed = JSON.parse(resultJson);
    } catch {
        throw new Error(
            `Endpoint returned invalid JSON for SELECT query: ${formatUnexpectedBodyPreview(resultJson)}`
        );
    }

    if (!isPlainObject(parsed)) {
        throw new Error('Endpoint returned unexpected non-object JSON for SELECT query.');
    }

    const results = parsed['results'];
    if (results !== undefined && (!isPlainObject(results) || (results['bindings'] !== undefined && !Array.isArray(results['bindings'])))) {
        throw new Error('Endpoint returned malformed SPARQL SELECT JSON (invalid "results.bindings").');
    }

    return parsed as ParsedSparqlSelectResult;
}

/**
 * Parses and validates a SPARQL ASK JSON result string once.
 * Throws a descriptive Error on invalid JSON or missing boolean field.
 */
export function parseSparqlAskJson(resultJson: string): ParsedSparqlAskResult {
    let parsed: unknown;
    try {
        parsed = JSON.parse(resultJson);
    } catch {
        throw new Error(
            `Endpoint returned invalid JSON for ASK query: ${formatUnexpectedBodyPreview(resultJson)}`
        );
    }

    if (
        !isPlainObject(parsed) ||
        !Object.prototype.hasOwnProperty.call(parsed, 'boolean') ||
        typeof parsed['boolean'] !== 'boolean'
    ) {
        throw new Error('Endpoint returned malformed SPARQL ASK JSON (missing boolean result).');
    }

    return parsed as ParsedSparqlAskResult;
}
