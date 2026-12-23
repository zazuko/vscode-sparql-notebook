import { MimeType } from "../const/enum/mime-type";
import { SPARQLQueryKind, isUpdateQueryKind } from "../const/enum/sparql-query-kind";

const QUERY_KIND_BY_KEYWORD: ReadonlyMap<string, SPARQLQueryKind> = new Map([
    ['select', SPARQLQueryKind.select],
    ['construct', SPARQLQueryKind.construct],
    ['describe', SPARQLQueryKind.describe],
    ['ask', SPARQLQueryKind.ask],
    ['json', SPARQLQueryKind.json],
    ['insert', SPARQLQueryKind.insert],
    ['delete', SPARQLQueryKind.delete],
    ['with', SPARQLQueryKind.with],
    ['load', SPARQLQueryKind.load],
    ['clear', SPARQLQueryKind.clear],
    ['drop', SPARQLQueryKind.drop],
    ['create', SPARQLQueryKind.create],
    ['copy', SPARQLQueryKind.copy],
    ['move', SPARQLQueryKind.move],
    ['add', SPARQLQueryKind.add],
]);

/**
 * Token-aware SPARQL 1.1/1.2 prologue scanner that skips whitespace, `#` comments,
 * and `BASE` / `PREFIX` / `VERSION` declarations before reading the first top-level
 * operation keyword.
 *
 * Avoids line-based misclassifications such as:
 * - Single-line `PREFIX ex: <...> INSERT DATA { ... }`
 * - `WITH <g> DELETE { ... } WHERE { { SELECT ... } }` matching the inner `SELECT`
 * - Missing SPARQL 1.1 Update forms (`WITH`, `COPY`, `MOVE`, `ADD`)
 */
export function getSPARQLQueryKind(query: string): SPARQLQueryKind {
    if (!query || typeof query !== 'string') {
        return SPARQLQueryKind.unknown;
    }

    const len = query.length;
    let pos = 0;

    const skipWhitespaceAndComments = (): void => {
        while (pos < len) {
            const ch = query[pos];
            if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\uFEFF') {
                pos++;
            } else if (ch === '#') {
                while (pos < len && query[pos] !== '\n' && query[pos] !== '\r') {
                    pos++;
                }
            } else {
                break;
            }
        }
    };

    const readWord = (): string | null => {
        const start = pos;
        while (pos < len && /[A-Za-z0-9_]/.test(query[pos])) {
            pos++;
        }
        return pos > start ? query.slice(start, pos) : null;
    };

    const consumeIriRef = (): boolean => {
        skipWhitespaceAndComments();
        if (pos >= len || query[pos] !== '<') {
            return false;
        }
        pos++; // opening '<'
        while (pos < len && query[pos] !== '>' && query[pos] !== '\n' && query[pos] !== '\r') {
            pos++;
        }
        if (pos < len && query[pos] === '>') {
            pos++; // closing '>'
            return true;
        }
        return false;
    };

    const consumePrefixNameAndColon = (): boolean => {
        skipWhitespaceAndComments();
        while (pos < len && !/[:\s<>#]/.test(query[pos])) {
            pos++;
        }
        skipWhitespaceAndComments();
        if (pos < len && query[pos] === ':') {
            pos++;
            return true;
        }
        return false;
    };

    const consumeStringLiteral = (): boolean => {
        skipWhitespaceAndComments();
        if (pos >= len || (query[pos] !== '"' && query[pos] !== "'")) {
            return false;
        }
        const quote = query[pos++];
        while (pos < len) {
            const ch = query[pos++];
            if (ch === '\\') {
                pos++; // skip escaped character
            } else if (ch === quote) {
                return true;
            }
        }
        return false;
    };

    while (pos < len) {
        skipWhitespaceAndComments();
        if (pos >= len) {
            break;
        }

        const word = readWord();
        if (!word) {
            return SPARQLQueryKind.unknown;
        }

        const lower = word.toLowerCase();
        if (lower === 'base') {
            if (!consumeIriRef()) {
                return SPARQLQueryKind.unknown;
            }
            continue;
        }
        if (lower === 'prefix') {
            if (!consumePrefixNameAndColon() || !consumeIriRef()) {
                return SPARQLQueryKind.unknown;
            }
            continue;
        }
        if (lower === 'version') {
            if (!consumeStringLiteral()) {
                return SPARQLQueryKind.unknown;
            }
            continue;
        }

        return QUERY_KIND_BY_KEYWORD.get(lower) ?? SPARQLQueryKind.unknown;
    }

    return SPARQLQueryKind.unknown;
}

export function getAcceptHeader(queryType: SPARQLQueryKind): MimeType {
    if (isUpdateQueryKind(queryType)) {
        return MimeType.any;
    }
    switch (queryType) {
        case SPARQLQueryKind.ask:
        case SPARQLQueryKind.select:
            return MimeType.sparqlResultsJson;
        case SPARQLQueryKind.construct:
        case SPARQLQueryKind.describe:
            return MimeType.turtle;
        case SPARQLQueryKind.json:
            return MimeType.json;
        default:
            throw new Error('Unknown query type: ' + queryType);
    }
}

export function getContentTypeHeader(queryType: SPARQLQueryKind): MimeType {
    if (isUpdateQueryKind(queryType)) {
        return MimeType.sparqlUpdate;
    }
    switch (queryType) {
        case SPARQLQueryKind.ask:
        case SPARQLQueryKind.select:
        case SPARQLQueryKind.construct:
        case SPARQLQueryKind.describe:
        case SPARQLQueryKind.json:
            return MimeType.sparqlQuery;
        default:
            throw new Error('Unknown query type: ' + queryType);
    }
}
