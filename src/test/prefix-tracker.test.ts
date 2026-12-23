import * as assert from "assert";
import {
    extractPrefixesFromText,
    formatPrefixDeclarations,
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
});
