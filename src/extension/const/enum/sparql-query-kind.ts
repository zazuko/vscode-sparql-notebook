export enum SPARQLQueryKind {
    select = 'select',
    construct = 'construct',
    describe = 'describe',
    ask = 'ask',
    insert = 'insert',
    delete = 'delete',
    with = 'with',
    load = 'load',
    clear = 'clear',
    drop = 'drop',
    create = 'create',
    copy = 'copy',
    move = 'move',
    add = 'add',
    json = 'json', // Fuseki extension
    unknown = 'unknown'
}

export const UPDATE_QUERY_KINDS: ReadonlySet<SPARQLQueryKind> = new Set([
    SPARQLQueryKind.insert,
    SPARQLQueryKind.delete,
    SPARQLQueryKind.with,
    SPARQLQueryKind.load,
    SPARQLQueryKind.clear,
    SPARQLQueryKind.drop,
    SPARQLQueryKind.create,
    SPARQLQueryKind.copy,
    SPARQLQueryKind.move,
    SPARQLQueryKind.add,
]);

export function isUpdateQueryKind(kind: SPARQLQueryKind): boolean {
    return UPDATE_QUERY_KINDS.has(kind);
}
