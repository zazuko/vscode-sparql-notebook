import builtins, { expand } from '@zazuko/prefixes';
import { PrefixMap } from './model/sparql-result-json.model';

const FORBIDDEN_PREFIX_KEYS = new Set([
    '__proto__',
    'constructor',
    'prototype',
    'toString',
    'valueOf',
    'hasOwnProperty',
    'isPrototypeOf',
    'propertyIsEnumerable',
    'toLocaleString',
    '__defineGetter__',
    '__defineSetter__',
    '__lookupGetter__',
    '__lookupSetter__',
]);

export function isSafePrefixKey(key: string): boolean {
    return typeof key === 'string' && !FORBIDDEN_PREFIX_KEYS.has(key);
}

function buildEffectivePrefixEntries(customPrefixes: Record<string, string>): Array<[string, string]> {
    const merged: Record<string, string> = Object.create(null);
    for (const [key, value] of Object.entries(builtins)) {
        if (isSafePrefixKey(key) && typeof value === 'string' && value.length > 0) {
            merged[key] = value;
        }
    }
    for (const [key, value] of Object.entries(customPrefixes)) {
        merged[key] = value;
    }
    // Sort longest namespace IRI first so shrink() stops at the first matching prefix
    return Object.entries(merged).sort(([, iriA], [, iriB]) => iriB.length - iriA.length);
}

/**
 * Manages prefix-to-IRI mappings for shrinking/expanding URIs without mutating
 * the shared `@zazuko/prefixes` built-in dictionary or allowing prototype-key
 * pollution/shadowing.
 */
export class Prefixes {
    #customPrefixes: Record<string, string> = Object.create(null);
    #sortedEntries: Array<[string, string]> = buildEffectivePrefixEntries(this.#customPrefixes);

    loadMap(prefixMap: PrefixMap | null | undefined): void {
        const nextCustom: Record<string, string> = Object.create(null);
        if (prefixMap && typeof prefixMap === 'object') {
            for (const [key, value] of Object.entries(prefixMap)) {
                if (isSafePrefixKey(key) && typeof value === 'string' && value.length > 0) {
                    nextCustom[key] = value;
                }
            }
        }
        this.#customPrefixes = nextCustom;
        this.#sortedEntries = buildEffectivePrefixEntries(nextCustom);
    }

    clear(): void {
        this.#customPrefixes = Object.create(null);
        this.#sortedEntries = buildEffectivePrefixEntries(this.#customPrefixes);
    }

    /**
     * Converts a full IRI to a CURIE using custom prefixes overlaid on `@zazuko/prefixes`
     * built-ins. Uses plain string prefix matching (avoiding `new RegExp` injection/ReDoS).
     */
    shrink(uri: string): string {
        if (typeof uri !== 'string' || uri.length === 0) {
            return '';
        }

        for (const [key, baseIri] of this.#sortedEntries) {
            if (uri.startsWith(baseIri)) {
                return `${key}:${uri.slice(baseIri.length)}`;
            }
        }

        return '';
    }

    expand(curie: string): string {
        if (typeof curie !== 'string' || curie.length === 0) {
            return '';
        }
        const colonIdx = curie.indexOf(':');
        if (colonIdx >= 0) {
            const prefixName = curie.slice(0, colonIdx);
            if (isSafePrefixKey(prefixName) && Object.prototype.hasOwnProperty.call(this.#customPrefixes, prefixName)) {
                return `${this.#customPrefixes[prefixName]}${curie.slice(colonIdx + 1)}`;
            }
        }
        return expand(curie);
    }
}

export const prefix = new Prefixes();
