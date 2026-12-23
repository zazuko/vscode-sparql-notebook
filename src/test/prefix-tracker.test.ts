import * as assert from "assert";
import {
    convertPrefixDeclarations,
    DEFAULT_SHACL_PREFIXES,
    ensureDefaultShaclPrefixes,
    extractEndpointLines,
    extractPrefixesFromText,
    formatPrefixDeclarations,
    getInitialPrefixesForCell,
    mergePrefixMaps
} from "../extension/notebook/prefix-utils";

suite("Prefix Utils Test Suite", () => {
    test("Extracts SPARQL PREFIX declarations including empty prefix and fragment IRIs", () => {
        const query = [
            "# [endpoint=https://example.org/sparql]",
            "# PREFIX commented: <http://ignored.example.org/>",
            "PREFIX : <http://default.example.org/>",
            "prefix ex: <http://example.org/#>",
            "PREFIX  foaf :  <http://xmlns.com/foaf/0.1/>",
            "SELECT * WHERE { ?s ?p ?o }"
        ].join("\n");

        const prefixes = extractPrefixesFromText(query, "sparql");
        assert.deepStrictEqual(prefixes, {
            "": "http://default.example.org/",
            ex: "http://example.org/#",
            foaf: "http://xmlns.com/foaf/0.1/"
        });
    });

    test("Extracts both @prefix and PREFIX declarations from SHACL cells", () => {
        const shacl = [
            "# @prefix ignored: <http://ignored.example.org/> .",
            "@prefix : <http://default.example.org/> .",
            "@prefix sh: <http://www.w3.org/ns/shacl#> .",
            "PREFIX schema: <https://schema.org/>",
            "",
            ":PersonShape a sh:NodeShape ."
        ].join("\n");

        const prefixes = extractPrefixesFromText(shacl, "shacl");
        assert.deepStrictEqual(prefixes, {
            "": "http://default.example.org/",
            sh: "http://www.w3.org/ns/shacl#",
            schema: "https://schema.org/"
        });
    });

    test("Merges prefix maps with later declarations overriding earlier ones", () => {
        const merged = mergePrefixMaps(
            { ex: "http://old.example.org/", foaf: "http://xmlns.com/foaf/0.1/" },
            { ex: "http://new.example.org/", sh: "http://www.w3.org/ns/shacl#" }
        );

        assert.deepStrictEqual(merged, {
            ex: "http://new.example.org/",
            foaf: "http://xmlns.com/foaf/0.1/",
            sh: "http://www.w3.org/ns/shacl#"
        });
    });

    test("Formats prefix declarations for sparql and shacl cells", () => {
        const prefixes = {
            ex: "http://example.org/",
            sh: "http://www.w3.org/ns/shacl#"
        };

        assert.strictEqual(
            formatPrefixDeclarations(prefixes, "sparql"),
            "PREFIX ex: <http://example.org/>\nPREFIX sh: <http://www.w3.org/ns/shacl#>\n\n"
        );

        assert.strictEqual(
            formatPrefixDeclarations(prefixes, "shacl"),
            "@prefix ex: <http://example.org/> .\n@prefix sh: <http://www.w3.org/ns/shacl#> .\n\n"
        );

        assert.strictEqual(formatPrefixDeclarations({}, "sparql"), "");
    });

    test("Includes default sh, xsd, and rdfs prefixes for new SHACL cells without overwriting existing ones", () => {
        assert.deepStrictEqual(
            getInitialPrefixesForCell({}, "shacl"),
            DEFAULT_SHACL_PREFIXES
        );

        assert.deepStrictEqual(
            getInitialPrefixesForCell({ ex: "http://example.org/", sh: "http://custom-shacl/" }, "shacl"),
            {
                ex: "http://example.org/",
                sh: "http://custom-shacl/",
                xsd: "http://www.w3.org/2001/XMLSchema#",
                rdfs: "http://www.w3.org/2000/01/rdf-schema#"
            }
        );

        assert.deepStrictEqual(getInitialPrefixesForCell({}, "sparql"), {});
    });

    test("Converts prefix declarations when switching between sparql and shacl", () => {
        const sparqlText = [
            "# comment line",
            "PREFIX : <http://default.example.org/>",
            "prefix ex: <http://example.org/> # inline comment",
            "",
            "SELECT * WHERE { ?s ?p ?o }"
        ].join("\n");

        const expectedShacl = [
            "# comment line",
            "@prefix : <http://default.example.org/> .",
            "@prefix ex: <http://example.org/> . # inline comment",
            "",
            "SELECT * WHERE { ?s ?p ?o }"
        ].join("\n");

        assert.strictEqual(convertPrefixDeclarations(sparqlText, "shacl"), expectedShacl);
        assert.strictEqual(
            convertPrefixDeclarations(expectedShacl, "sparql"),
            [
                "# comment line",
                "PREFIX : <http://default.example.org/>",
                "PREFIX ex: <http://example.org/> # inline comment",
                "",
                "SELECT * WHERE { ?s ?p ?o }"
            ].join("\n")
        );
    });

    test("Ensures sh, xsd, and rdfs prefixes when converting a cell to shacl", () => {
        const converted = convertPrefixDeclarations(
            "PREFIX ex: <http://example.org/>\nPREFIX sh: <http://www.w3.org/ns/shacl#>\n\nSELECT * WHERE { ?s ?p ?o }",
            "shacl"
        );
        const withDefaults = ensureDefaultShaclPrefixes(converted);

        assert.strictEqual(
            withDefaults,
            [
                "@prefix ex: <http://example.org/> .",
                "@prefix sh: <http://www.w3.org/ns/shacl#> .",
                "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
                "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
                "",
                "SELECT * WHERE { ?s ?p ?o }"
            ].join("\n")
        );

        assert.strictEqual(
            ensureDefaultShaclPrefixes(":MyShape a sh:NodeShape ."),
            [
                "@prefix sh: <http://www.w3.org/ns/shacl#> .",
                "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
                "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
                "",
                ":MyShape a sh:NodeShape ."
            ].join("\n")
        );
    });

    test("Extracts endpoint definition comment lines from a cell", () => {
        const text = [
            "  # [endpoint=https://example.org/sparql]",
            "# [endpoint=../data/local.ttl]",
            "# regular comment",
            "PREFIX ex: <http://example.org/>",
            "SELECT * WHERE { ?s ?p ?o }"
        ].join("\n");

        assert.deepStrictEqual(extractEndpointLines(text), [
            "# [endpoint=https://example.org/sparql]",
            "# [endpoint=../data/local.ttl]"
        ]);

        assert.deepStrictEqual(extractEndpointLines("SELECT * WHERE { ?s ?p ?o }"), []);
    });
});
