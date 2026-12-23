import * as assert from "assert";
import { SparqlQuery } from "../extension/endpoint/model/sparql-query";
import { SPARQLQueryKind } from "../extension/const/enum/sparql-query-kind";
import { EndpointKind } from "../extension/endpoint/const/endpoint-kind";

suite("SparqlQuery Test Suite", () => {
    test("Detects query kinds with prefixes and comments", () => {
        const selectQuery = new SparqlQuery(
            "# comment\nPREFIX ex: <http://example.org/>\nSELECT * WHERE { ?s ?p ?o }"
        );
        assert.strictEqual(selectQuery.kind, SPARQLQueryKind.select);

        const askQuery = new SparqlQuery("ASK { ?s ?p ?o }");
        assert.strictEqual(askQuery.kind, SPARQLQueryKind.ask);

        const constructQuery = new SparqlQuery("CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }");
        assert.strictEqual(constructQuery.kind, SPARQLQueryKind.construct);

        const describeQuery = new SparqlQuery("DESCRIBE <http://example.org/resource>");
        assert.strictEqual(describeQuery.kind, SPARQLQueryKind.describe);

        const insertQuery = new SparqlQuery("INSERT DATA { <http://example.org/s> <http://example.org/p> \"o\" }");
        assert.strictEqual(insertQuery.kind, SPARQLQueryKind.insert);

        const deleteQuery = new SparqlQuery("DELETE WHERE { ?s ?p ?o }");
        assert.strictEqual(deleteQuery.kind, SPARQLQueryKind.delete);
    });

    test("Extracts HTTP and local file endpoints", () => {
        const httpQuery = new SparqlQuery(
            "# [endpoint=https://example.org/sparql]\nSELECT * WHERE { ?s ?p ?o }"
        );
        assert.deepStrictEqual(httpQuery.extractEndpoint().getEndpoints(), [
            { kind: EndpointKind.Http, endpoint: "https://example.org/sparql" }
        ]);

        const fileQuery = new SparqlQuery(
            "# [endpoint=../data/sample.ttl]\n# [endpoint=./extra.trig]\nSELECT * WHERE { ?s ?p ?o }"
        );
        assert.deepStrictEqual(fileQuery.extractEndpoint().getEndpoints(), [
            { kind: EndpointKind.File, endpoint: "../data/sample.ttl" },
            { kind: EndpointKind.File, endpoint: "./extra.trig" }
        ]);
    });

    test("Extracts query options from comment directives", () => {
        const query = new SparqlQuery([
            "# [endpoint=./data.trig]",
            "# [use_default_graph_as_union=true]",
            "SELECT * WHERE { ?s ?p ?o }"
        ].join("\n"));

        const options = query.extractQueryOptions();
        assert.strictEqual(options.get("use_default_graph_as_union"), "true");
    });
});
