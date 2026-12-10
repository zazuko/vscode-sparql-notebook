
import rdfEnvironment from '@zazuko/env';

import prettyFormats from '@rdfjs-elements/formats-pretty';
rdfEnvironment.formats.import(prettyFormats);

const customPrefixes: Record<string, string> = {
    sh: 'http://www.w3.org/ns/shacl#',
    rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
    rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
    xsd: 'http://www.w3.org/2001/XMLSchema#'
};

class PrefixList {
    #buliltInPrefixes: Map<string, string> = new Map([
        ['sh', 'http://www.w3.org/ns/shacl#'],
        ['rdf', 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'],
        ['rdfs', 'http://www.w3.org/2000/01/rdf-schema#'],
        ['xsd', 'http://www.w3.org/2001/XMLSchema#']
    ]);

    #prefixMap: Map<string, string> = new Map();

    addPrefix(prefix: string, namespace: string | { value: string }) {
        const namespaceValue = typeof namespace === 'string' ? namespace : namespace.value;

        // check if the namespace is a valid URL
        try {
            new URL(namespaceValue);
        } catch {
            return;
        }

        // check if the namespace is allready in the map
        if (this.#hasNamespace(namespaceValue)) {
            return;
        }
        this.#prefixMap.set(prefix, namespaceValue);
    }

    clearPrefixes() {
        this.#prefixMap.clear();
        for (const [prefix, namespace] of this.#buliltInPrefixes) {
            this.#prefixMap.set(prefix, namespace);
        }
    }

    #hasNamespace(namespace: string): boolean {
        for (const ns of this.#prefixMap.values()) {
            if (ns === namespace) {
                return true;
            }
        }
        return false;
    }

    getPrefixes(): Record<string, string> {
        const prefixes: Record<string, string> = {};
        for (const [prefix, namespace] of this.#prefixMap) {
            prefixes[prefix] = namespace;
        }
        return prefixes;
    }


    get serializerPrefixes(): [string, string][] {
        return Array.from(this.#prefixMap.entries());
    }
}

export const prefixList = new PrefixList();

export { rdfEnvironment };





