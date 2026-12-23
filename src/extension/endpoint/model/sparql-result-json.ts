export interface SparqlResultJson {
    head: {
        vars: string[];
    };
    results?: {
        bindings: {
            [key: string]: Term;
        }[];
    },
    boolean?: boolean;
}

export interface Term {
    type: string;
    value: string;
    datatype?: string;
     
    "xml:lang"?: string;
};

