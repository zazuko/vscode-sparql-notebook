import { Term } from './model/sparql-result-json.model';

/**
 * Maximum nesting depth allowed when recursively rendering RDF-star triple terms.
 * Prevents stack overflow / UI freeze DoS from deeply nested untrusted payloads.
 */
export const MAX_TRIPLE_NESTING_DEPTH = 16;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Runtime guard validating that an untrusted value has the minimal shape of a SPARQL JSON Term.
 */
export function isValidTerm(value: unknown): value is Term {
    if (!isPlainRecord(value)) {
        return false;
    }
    return typeof value['type'] === 'string' && Object.prototype.hasOwnProperty.call(value, 'value');
}

/**
 * Safely reads a variable binding from a SPARQL JSON result row using own-property lookup,
 * preventing `Object.prototype` property access (e.g. `toString`, `constructor`, `__proto__`).
 */
export function getBindingTerm(binding: unknown, varName: string): Term | undefined {
    if (!isPlainRecord(binding) || typeof varName !== 'string') {
        return undefined;
    }
    if (!Object.prototype.hasOwnProperty.call(binding, varName)) {
        return undefined;
    }
    const candidate = binding[varName];
    return isValidTerm(candidate) ? candidate : undefined;
}

/**
 * Safely extracts the `head.vars` list from an untrusted SPARQL JSON result object.
 */
export function getSafeResultVars(result: unknown): string[] {
    if (!isPlainRecord(result) || !isPlainRecord(result['head'])) {
        return [];
    }
    const vars = result['head']['vars'];
    if (!Array.isArray(vars)) {
        return [];
    }
    return vars.filter((v): v is string => typeof v === 'string');
}

/**
 * Safely extracts `results.bindings` rows from an untrusted SPARQL JSON result object.
 */
export function getSafeResultBindings(result: unknown): Record<string, Term>[] {
    if (!isPlainRecord(result) || !isPlainRecord(result['results'])) {
        return [];
    }
    const bindings = result['results']['bindings'];
    if (!Array.isArray(bindings)) {
        return [];
    }
    return bindings.filter((row): row is Record<string, Term> => isPlainRecord(row));
}

/**
 * Safely extracts subject/predicate/object terms from an RDF-star triple term
 * while enforcing `maxDepth` to prevent unbounded recursion DoS.
 */
export function extractTripleTerms(
    term: unknown,
    depth: number,
    maxDepth: number = MAX_TRIPLE_NESTING_DEPTH
): { terms: Term[]; truncated: boolean } {
    if (depth >= maxDepth) {
        return { terms: [], truncated: true };
    }
    if (!isValidTerm(term) || term.type !== 'triple' || !isPlainRecord(term.value)) {
        return { terms: [], truncated: false };
    }

    const tripleVal = term.value as Record<string, unknown>;
    const terms: Term[] = [];
    for (const key of ['subject', 'predicate', 'object'] as const) {
        if (Object.prototype.hasOwnProperty.call(tripleVal, key)) {
            const candidate = tripleVal[key];
            if (isValidTerm(candidate)) {
                terms.push(candidate);
            }
        }
    }
    return { terms, truncated: false };
}

/**
 * Safely detects whether an untrusted SPARQL JSON payload is an ASK result.
 */
export function isAskResult(data: unknown): boolean {
    return (
        isPlainRecord(data) &&
        Object.prototype.hasOwnProperty.call(data, 'boolean') &&
        typeof data['boolean'] === 'boolean'
    );
}
