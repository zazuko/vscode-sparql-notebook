/**
 * Scoped blank node label shrinker.
 * Instantiated per rendered notebook output so mappings are isolated per output
 * and garbage-collected when the output is disposed (avoiding unbounded global growth).
 */
export class BNodeShrinker {
    #bNodeIdIndex = 0;
    #bNodeMap = new Map<string, string>();

    shrink(bNodeId: string): string {
        if (typeof bNodeId !== 'string' || bNodeId.length === 0) {
            return '';
        }
        const existing = this.#bNodeMap.get(bNodeId);
        if (existing !== undefined) {
            return existing;
        }
        const newBNodeId = `_:b${this.#bNodeIdIndex++}`;
        this.#bNodeMap.set(bNodeId, newBNodeId);
        return newBNodeId;
    }

    get size(): number {
        return this.#bNodeMap.size;
    }

    clear(): void {
        this.#bNodeMap.clear();
        this.#bNodeIdIndex = 0;
    }
}

export function shrinkBnode(bNodeId: string, shrinker?: BNodeShrinker): string {
    if (shrinker) {
        return shrinker.shrink(bNodeId);
    }
    if (typeof bNodeId !== 'string' || bNodeId.length === 0) {
        return '';
    }
    return bNodeId.startsWith('_:') ? bNodeId : `_:${bNodeId}`;
}
