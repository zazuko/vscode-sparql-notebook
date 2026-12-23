import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    hasHiddenPathSegment,
    isAllowedLinkedFileExtension,
    isPathWithinDirectory,
    resolveSafeLinkedFilePath,
} from '../extension/notebook/path-security-core';
import { LinkedFileRegistry } from '../extension/notebook/linked-file-registry';
import {
    DEFAULT_REQUEST_TIMEOUT_SECONDS,
    MAX_REQUEST_TIMEOUT_SECONDS,
    MIN_REQUEST_TIMEOUT_SECONDS,
    fetchWithSafeRedirects,
    isLocalOrPrivateHost,
    normalizeRequestTimeoutMs,
    parseAndValidateInlineHttpUrl,
    readResponseTextWithLimit,
    resolvesToLocalOrPrivateHost,
} from '../extension/notebook/endpoint-url-security';
import {
    parseSparqlAskJson,
    parseSparqlSelectJson,
} from '../extension/sparql-query-handler/helper/sparql-json-parser';
import {
    ALLOWED_READ_URL_PROTOCOLS,
    ALLOWED_UPDATE_URL_PROTOCOLS,
    hasEndpointOriginChanged,
    isInsecureRemoteHttpUrl,
    isValidConfiguredEndpointUrl,
    isValidConnectionId,
    redactUrlCredentials,
    sanitizeConnectionUpdatePayload,
} from '../extension/connection/connection-security';
import {
    getSafeBacktickFence,
    parseMarkdownSections,
    wrapInFencedCodeBlock,
} from '../extension/notebook/markdown-fence';
import {
    getAcceptHeader,
    getContentTypeHeader,
    getSPARQLQueryKind,
} from '../extension/endpoint/sparql-utils';
import { SPARQLQueryKind, isUpdateQueryKind } from '../extension/const/enum/sparql-query-kind';
import { MimeType } from '../extension/const/enum/mime-type';
import { SparqlQuery } from '../extension/endpoint/model/sparql-query';
import { EndpointKind } from '../extension/endpoint/const/endpoint-kind';
import {
    extractPrefixesFromText,
    isSafePrefixKey,
    mergePrefixMaps,
} from '../extension/notebook/prefix-utils';
import { Prefixes } from '../renderer/prefix.class';
import { BNodeShrinker } from '../renderer/components/bnode-component/shrink-bnode';
import {
    MAX_TRIPLE_NESTING_DEPTH,
    extractTripleTerms,
    getBindingTerm,
    getSafeResultBindings,
    getSafeResultVars,
    isAskResult,
} from '../renderer/renderer-utils';
import { Term } from '../renderer/model/sparql-result-json.model';

suite('Security Hardening Unit Test Suite', () => {
    suite('H-1: Linked File Path Security & Registry', () => {
        let workspaceDir: string;
        let notebookDir: string;

        setup(() => {
            workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparql-sec-ws-'));
            notebookDir = path.join(workspaceDir, 'notebooks');
            fs.mkdirSync(notebookDir, { recursive: true });
            fs.mkdirSync(path.join(workspaceDir, 'queries'), { recursive: true });
            fs.mkdirSync(path.join(workspaceDir, '.vscode'), { recursive: true });
            fs.mkdirSync(path.join(workspaceDir, '.git', 'hooks'), { recursive: true });
            fs.writeFileSync(path.join(workspaceDir, 'queries', 'valid.rq'), 'SELECT 1');
            fs.writeFileSync(path.join(notebookDir, 'local.sparql'), 'SELECT 1');
            fs.writeFileSync(path.join(notebookDir, 'shape.ttl'), '');
            fs.writeFileSync(path.join(notebookDir, 'rules.shacl'), '');
            fs.writeFileSync(path.join(workspaceDir, '.vscode', 'tasks.json'), '{}');
            fs.writeFileSync(path.join(workspaceDir, '.env'), 'SECRET=1');
            fs.writeFileSync(path.join(workspaceDir, 'package.json'), '{}');
        });

        teardown(() => {
            fs.rmSync(workspaceDir, { recursive: true, force: true });
        });

        test('Allows valid non-hidden SPARQL/SHACL extensions inside workspace', () => {
            assert.strictEqual(
                resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'local.sparql'),
                path.resolve(notebookDir, 'local.sparql')
            );
            assert.strictEqual(
                resolveSafeLinkedFilePath(notebookDir, workspaceDir, '../queries/valid.rq'),
                path.resolve(workspaceDir, 'queries', 'valid.rq')
            );
            assert.strictEqual(
                resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'shape.ttl'),
                path.resolve(notebookDir, 'shape.ttl')
            );
            assert.strictEqual(
                resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'rules.shacl'),
                path.resolve(notebookDir, 'rules.shacl')
            );
            assert.strictEqual(isAllowedLinkedFileExtension('QUERY.RQ'), true);
        });

        test('Blocks hidden directories, dotfiles, and disallowed extensions', () => {
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '../.vscode/tasks.json'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '../.vscode/settings.json'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '../.git/hooks/pre-commit'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '../.env'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '../package.json'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '../.vscode/evil.sparql'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '.hidden.rq'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'script.js'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'bad\0.rq'), null);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, '/etc/passwd'), null);
            assert.strictEqual(hasHiddenPathSegment(workspaceDir, workspaceDir), true);
        });

        test('Blocks intra-workspace and external symlinks to disallowed or hidden targets', () => {
            const symlinkToTasks = path.join(notebookDir, 'sneaky.sparql');
            fs.symlinkSync(path.join(workspaceDir, '.vscode', 'tasks.json'), symlinkToTasks);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'sneaky.sparql'), null);

            const symlinkToPkg = path.join(notebookDir, 'pkg.rq');
            fs.symlinkSync(path.join(workspaceDir, 'package.json'), symlinkToPkg);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'pkg.rq'), null);

            const brokenSymlink = path.join(notebookDir, 'dangling.rq');
            fs.symlinkSync(path.join(workspaceDir, '.vscode', 'nonexistent.rq'), brokenSymlink);
            assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'dangling.rq'), null);

            const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sparql-sec-out-'));
            try {
                const outsideFile = path.join(outsideDir, 'outside.rq');
                fs.writeFileSync(outsideFile, 'SELECT 1');
                const escapeSymlink = path.join(notebookDir, 'escape.rq');
                fs.symlinkSync(outsideFile, escapeSymlink);
                assert.strictEqual(resolveSafeLinkedFilePath(notebookDir, workspaceDir, 'escape.rq'), null);
                assert.strictEqual(isPathWithinDirectory(workspaceDir, escapeSymlink), false);
            } finally {
                fs.rmSync(outsideDir, { recursive: true, force: true });
            }
        });

        test('LinkedFileRegistry isolates authorizations per notebook and clears on close', () => {
            const registry = new LinkedFileRegistry();
            const filePath = path.join(notebookDir, 'local.sparql');

            assert.strictEqual(registry.isAuthorized('file:///nb1.sparqlbook', filePath), false);
            registry.authorize('file:///nb1.sparqlbook', filePath);
            assert.strictEqual(registry.isAuthorized('file:///nb1.sparqlbook', filePath), true);
            assert.strictEqual(registry.isAuthorized('file:///nb2.sparqlbook', filePath), false);

            registry.clearNotebook('file:///nb1.sparqlbook');
            assert.strictEqual(registry.isAuthorized('file:///nb1.sparqlbook', filePath), false);
        });
    });

    suite('H-2: URL Validation, Private Host Detection & Safe Redirects', () => {
        test('parseAndValidateInlineHttpUrl rejects non-HTTP schemes and embedded credentials', () => {
            assert.ok(parseAndValidateInlineHttpUrl('https://query.wikidata.org/sparql'));
            assert.ok(parseAndValidateInlineHttpUrl('http://localhost:3030/rw'));
            assert.strictEqual(parseAndValidateInlineHttpUrl('file:///etc/passwd'), null);
            assert.strictEqual(parseAndValidateInlineHttpUrl('javascript:alert(1)'), null);
            assert.strictEqual(parseAndValidateInlineHttpUrl('ftp://example.org/sparql'), null);
            assert.strictEqual(parseAndValidateInlineHttpUrl('https://user:pass@example.org/sparql'), null);
            assert.strictEqual(parseAndValidateInlineHttpUrl('https://user@example.org/sparql'), null);
        });

        test('isLocalOrPrivateHost detects IPv4, IPv6, IPv6-mapped IPv4, and localhost variants', () => {
            const privateHosts = [
                'localhost',
                'LOCALHOST',
                'localhost.',
                'sub.localhost',
                'a.b.localhost.',
                'printer.local',
                'metadata.google.internal',
                '127.0.0.1',
                '127.255.255.254',
                '0.0.0.0',
                '0.1.2.3',
                '10.0.0.1',
                '172.16.0.1',
                '172.31.255.255',
                '192.168.0.1',
                '169.254.169.254',
                '100.64.0.1',
                '100.127.255.254',
                '198.18.0.1',
                '224.0.0.1',
                '0x7f000001',
                '2130706433',
                '::',
                '[::]',
                '::1',
                '[::1]',
                '0:0:0:0:0:0:0:1',
                'fe80::1',
                'fe80::1%en0',
                'fc00::1',
                'fd12:3456:789a::1',
                '[::ffff:127.0.0.1]',
                '[::ffff:7f00:1]',
                '[::ffff:a9fe:a9fe]',
                '[0:0:0:0:0:ffff:169.254.169.254]',
                '[64:ff9b::127.0.0.1]',
                '[64:ff9b::7f00:1]',
                '[64:ff9b:1::8.8.8.8]',
                '[2002:7f00:0001::1]',
                '[::127.0.0.1]',
            ];

            for (const host of privateHosts) {
                assert.strictEqual(isLocalOrPrivateHost(host), true, `Expected ${host} to be detected as local/private`);
            }

            const publicHosts = [
                'query.wikidata.org',
                'lindas.admin.ch',
                '8.8.8.8',
                '1.1.1.1',
                '172.15.255.255',
                '172.32.0.1',
                '100.63.255.255',
                '100.128.0.1',
                '2606:4700:4700::1111',
                '[::ffff:8.8.8.8]',
                '[::ffff:0808:0808]',
            ];

            for (const host of publicHosts) {
                assert.strictEqual(isLocalOrPrivateHost(host), false, `Expected ${host} to be public`);
            }
        });

        test('resolvesToLocalOrPrivateHost catches DNS aliases pointing to private IPs', async () => {
            const privateLookup = async () => [{ address: '127.0.0.1', family: 4 }];
            const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

            assert.strictEqual(await resolvesToLocalOrPrivateHost('rebind.example.org', privateLookup), true);
            assert.strictEqual(await resolvesToLocalOrPrivateHost('public.example.org', publicLookup), false);
        });

        test('fetchWithSafeRedirects follows valid same-origin 307 and preserves POST', async () => {
            const seenCalls: Array<{ url: string; method?: string; body?: unknown; redirect?: string }> = [];
            const mockFetch: typeof fetch = async (input, init) => {
                const url = String(input);
                seenCalls.push({ url, method: init?.method, body: init?.body, redirect: init?.redirect });
                if (url === 'https://example.org/sparql') {
                    return new Response(null, { status: 307, headers: { location: '/sparql/' } });
                }
                return new Response('{"results":{}}', { status: 200 });
            };

            const res = await fetchWithSafeRedirects(
                'https://example.org/sparql',
                { method: 'POST', headers: { 'Content-Type': 'application/sparql-query' }, body: 'SELECT 1' },
                { fetchImpl: mockFetch }
            );

            assert.strictEqual(res.status, 200);
            assert.strictEqual(seenCalls.length, 2);
            assert.strictEqual(seenCalls[0].redirect, 'manual');
            assert.strictEqual(seenCalls[1].url, 'https://example.org/sparql/');
            assert.strictEqual(seenCalls[1].method, 'POST');
            assert.strictEqual(seenCalls[1].body, 'SELECT 1');
        });

        test('fetchWithSafeRedirects blocks HTTPS-to-HTTP downgrades', async () => {
            const mockFetch: typeof fetch = async () =>
                new Response(null, { status: 307, headers: { location: 'http://example.org/sparql' } });

            await assert.rejects(
                () => fetchWithSafeRedirects('https://example.org/sparql', { method: 'POST' }, { fetchImpl: mockFetch }),
                /Blocked insecure HTTPS-to-HTTP redirect/
            );
        });

        test('fetchWithSafeRedirects strips Authorization and Cookie on cross-origin redirects', async () => {
            const seenHeaders: Array<Record<string, string>> = [];
            const mockFetch: typeof fetch = async (input, init) => {
                seenHeaders.push({ ...(init?.headers as Record<string, string>) });
                if (String(input).startsWith('https://a.example.org')) {
                    return new Response(null, { status: 307, headers: { location: 'https://b.example.org/sparql' } });
                }
                return new Response('ok', { status: 200 });
            };

            await fetchWithSafeRedirects(
                'https://a.example.org/sparql',
                {
                    method: 'POST',
                    headers: { Authorization: 'Bearer secret', Cookie: 'sid=123', Accept: 'application/json' },
                },
                { fetchImpl: mockFetch }
            );

            assert.strictEqual(seenHeaders.length, 2);
            assert.strictEqual(seenHeaders[0]['authorization'], 'Bearer secret');
            assert.strictEqual(seenHeaders[1]['authorization'], undefined);
            assert.strictEqual(seenHeaders[1]['cookie'], undefined);
            assert.strictEqual(seenHeaders[1]['accept'], 'application/json');
        });

        test('fetchWithSafeRedirects enforces validateRedirect callback (SSRF block) and maxRedirects', async () => {
            const ssrfFetch: typeof fetch = async () =>
                new Response(null, { status: 307, headers: { location: 'http://127.0.0.1:3030/rw' } });

            await assert.rejects(
                () =>
                    fetchWithSafeRedirects(
                        'http://public.example.org/sparql',
                        { method: 'POST' },
                        {
                            fetchImpl: ssrfFetch,
                            validateRedirect: (nextUrl) => !isLocalOrPrivateHost(nextUrl.hostname),
                        }
                    ),
                /Blocked redirect/
            );

            const loopFetch: typeof fetch = async () =>
                new Response(null, { status: 307, headers: { location: 'https://example.org/loop' } });

            await assert.rejects(
                () =>
                    fetchWithSafeRedirects(
                        'https://example.org/loop',
                        { method: 'POST' },
                        { fetchImpl: loopFetch, maxRedirects: 2 }
                    ),
                /Too many redirects/
            );
        });

        test('fetchWithSafeRedirects blocks non-HTTP redirect schemes and embedded credentials', async () => {
            const fileRedirect: typeof fetch = async () =>
                new Response(null, { status: 302, headers: { location: 'file:///etc/passwd' } });
            await assert.rejects(
                () => fetchWithSafeRedirects('https://example.org/sparql', { method: 'POST' }, { fetchImpl: fileRedirect }),
                /Blocked redirect to unsafe URL/
            );

            const credRedirect: typeof fetch = async () =>
                new Response(null, { status: 302, headers: { location: 'https://user:pass@example.org/sparql' } });
            await assert.rejects(
                () => fetchWithSafeRedirects('https://example.org/sparql', { method: 'POST' }, { fetchImpl: credRedirect }),
                /Blocked redirect to unsafe URL/
            );
        });
    });

    suite('H-3: Fail-Closed Conflicting Inline Endpoint Detection', () => {
        test('Flags mixed file and HTTP inline endpoints as invalid', () => {
            const query = new SparqlQuery([
                '# [endpoint=data.ttl]',
                '# [endpoint=https://example.org/sparql]',
                'DROP ALL',
            ].join('\n'));

            const endpointSet = query.extractEndpoint();
            assert.strictEqual(endpointSet.hasError, true);
            assert.ok(endpointSet.validationError?.includes('both file and http'));
            assert.deepStrictEqual(endpointSet.getEndpoints(), []);
        });

        test('Flags multiple distinct HTTP inline endpoints as invalid', () => {
            const query = new SparqlQuery([
                '# [endpoint=https://a.example.org/sparql]',
                '# [endpoint=https://b.example.org/sparql]',
                'DELETE WHERE { ?s ?p ?o }',
            ].join('\n'));

            const endpointSet = query.extractEndpoint();
            assert.strictEqual(endpointSet.hasError, true);
            assert.ok(endpointSet.validationError?.includes('multiple http'));
            assert.deepStrictEqual(endpointSet.getEndpoints(), []);
        });

        test('Handles uppercase HTTP scheme and deduplicates identical inline endpoints', () => {
            const query = new SparqlQuery([
                '# [endpoint=HTTPS://example.org/sparql]',
                '# [endpoint=HTTPS://example.org/sparql]',
                'SELECT * WHERE { ?s ?p ?o }',
            ].join('\n'));

            const endpointSet = query.extractEndpoint();
            assert.strictEqual(endpointSet.hasError, false);
            assert.strictEqual(endpointSet.validationError, null);
            assert.deepStrictEqual(endpointSet.getEndpoints(), [
                { kind: EndpointKind.Http, endpoint: 'HTTPS://example.org/sparql' },
            ]);
        });
    });

    suite('M-4: Renderer State Isolation, Prototype Safety & Recursion Bounds', () => {
        test('Prefix extraction and merging filter prototype-polluting keys', () => {
            const query = [
                'PREFIX __proto__: <https://evil.example/proto/>',
                'PREFIX constructor: <https://evil.example/ctor/>',
                'PREFIX prototype: <https://evil.example/prototype/>',
                'PREFIX toString: <https://evil.example/toString/>',
                'PREFIX hasOwnProperty: <https://evil.example/hasOwn/>',
                'PREFIX : <https://default.example/>',
                'PREFIX ex: <https://example.org/>',
                'SELECT * WHERE { ?s ?p ?o }',
            ].join('\n');

            const extracted = extractPrefixesFromText(query, 'sparql');
            assert.deepStrictEqual(extracted, {
                '': 'https://default.example/',
                ex: 'https://example.org/',
            });
            assert.strictEqual(isSafePrefixKey('__proto__'), false);
            assert.strictEqual(isSafePrefixKey('constructor'), false);
            assert.strictEqual(isSafePrefixKey('toString'), false);
            assert.strictEqual(isSafePrefixKey(''), true);

            const malicious = JSON.parse('{"__proto__":"https://evil.example/","constructor":"https://evil.example/","ok":"https://ok.example/"}');
            const merged = mergePrefixMaps(malicious);
            assert.deepStrictEqual(merged, { ok: 'https://ok.example/' });
        });

        test('Prefixes isolates per-instance maps, preserves built-ins, and avoids RegExp injection', () => {
            const p1 = new Prefixes();
            const p2 = new Prefixes();

            // Built-in schema prefix works before overrides
            assert.strictEqual(p1.shrink('http://schema.org/Person'), 'schema:Person');

            // Override built-in `schema` in p1, then clear p1 — built-in must remain intact!
            p1.loadMap({ schema: 'https://custom-schema.example/', ex: 'https://example.org/' });
            assert.strictEqual(p1.shrink('https://custom-schema.example/Item'), 'schema:Item');
            // p2 is completely isolated from p1
            assert.strictEqual(p2.shrink('https://custom-schema.example/Item'), '');
            assert.strictEqual(p2.shrink('http://schema.org/Person'), 'schema:Person');

            p1.loadMap({});
            assert.strictEqual(p1.shrink('http://schema.org/Person'), 'schema:Person');

            // Prototype-key injection in loadMap is ignored safely
            const hostileMap = JSON.parse(
                '{"__proto__":"https://evil.example/","constructor":"https://evil.example/","hasOwnProperty":"https://evil.example/","toString":"https://evil.example/"}'
            );
            p1.loadMap(hostileMap);
            assert.strictEqual(p1.shrink('https://evil.example/test'), '');

            // Namespace IRI containing RegExp metacharacters must not throw or trigger ReDoS
            p1.loadMap({ weird: 'http://example.org/(a+)+$?q=[' });
            assert.strictEqual(p1.shrink('http://example.org/(a+)+$?q=[item'), 'weird:item');
        });

        test('extractTripleTerms enforces MAX_TRIPLE_NESTING_DEPTH and guards malformed input', () => {
            const leaf: Term = { type: 'uri', value: 'https://example.org/node' };
            let nested: Term = leaf;
            for (let i = 0; i < MAX_TRIPLE_NESTING_DEPTH + 5; i++) {
                nested = {
                    type: 'triple',
                    value: {
                        subject: nested,
                        predicate: leaf,
                        object: leaf,
                    } as unknown as string,
                };
            }

            const okLevel = extractTripleTerms(nested, 0);
            assert.strictEqual(okLevel.truncated, false);
            assert.strictEqual(okLevel.terms.length, 3);

            const atLimit = extractTripleTerms(nested, MAX_TRIPLE_NESTING_DEPTH);
            assert.strictEqual(atLimit.truncated, true);
            assert.deepStrictEqual(atLimit.terms, []);

            // Malformed triple term payloads do not crash
            assert.deepStrictEqual(extractTripleTerms(null, 0), { terms: [], truncated: false });
            assert.deepStrictEqual(extractTripleTerms({ type: 'triple', value: 'not-an-object' }, 0), {
                terms: [],
                truncated: false,
            });
        });

        test('Safe result accessors block prototype-key indexing and survive malformed payloads', () => {
            const row = { s: { type: 'uri', value: 'https://example.org/s' } };
            assert.strictEqual(getBindingTerm(row, 's')?.value, 'https://example.org/s');
            assert.strictEqual(getBindingTerm(row, 'toString'), undefined);
            assert.strictEqual(getBindingTerm(row, 'constructor'), undefined);
            assert.strictEqual(getBindingTerm(row, '__proto__'), undefined);
            assert.strictEqual(getBindingTerm(row, 'hasOwnProperty'), undefined);
            assert.strictEqual(getBindingTerm({ bad: 'not-a-term' }, 'bad'), undefined);

            assert.deepStrictEqual(getSafeResultVars(null), []);
            assert.deepStrictEqual(getSafeResultVars({ head: { vars: ['s', 123, null, 'o'] } }), ['s', 'o']);
            assert.deepStrictEqual(getSafeResultBindings(null), []);
            assert.deepStrictEqual(getSafeResultBindings({ results: { bindings: [row, null, 'bad', []] } }), [row]);

            assert.strictEqual(isAskResult({ boolean: true }), true);
            assert.strictEqual(isAskResult({ boolean: 'true' }), false);
            assert.strictEqual(isAskResult(null), false);
        });

        test('BNodeShrinker scopes mappings per instance without global leaks', () => {
            const s1 = new BNodeShrinker();
            const s2 = new BNodeShrinker();

            assert.strictEqual(s1.shrink('node-alpha'), '_:b0');
            assert.strictEqual(s1.shrink('node-beta'), '_:b1');
            assert.strictEqual(s1.shrink('node-alpha'), '_:b0');
            assert.strictEqual(s1.size, 2);

            // Second output instance starts cleanly at _:b0
            assert.strictEqual(s2.shrink('node-gamma'), '_:b0');
            assert.strictEqual(s2.size, 1);

            s1.clear();
            assert.strictEqual(s1.size, 0);
            assert.strictEqual(s2.size, 1);
        });
    });

    suite('M-5: Request Timeouts, Bounded Response Reading & Safe JSON Parsing', () => {
        test('normalizeRequestTimeoutMs defaults to 60s and clamps invalid or out-of-range values', () => {
            assert.strictEqual(DEFAULT_REQUEST_TIMEOUT_SECONDS, 60);
            assert.strictEqual(normalizeRequestTimeoutMs(undefined), 60_000);
            assert.strictEqual(normalizeRequestTimeoutMs(null), 60_000);
            assert.strictEqual(normalizeRequestTimeoutMs('60'), 60_000);
            assert.strictEqual(normalizeRequestTimeoutMs(Number.NaN), 60_000);
            assert.strictEqual(normalizeRequestTimeoutMs(Number.POSITIVE_INFINITY), 60_000);

            assert.strictEqual(normalizeRequestTimeoutMs(0), MIN_REQUEST_TIMEOUT_SECONDS * 1000);
            assert.strictEqual(normalizeRequestTimeoutMs(-10), MIN_REQUEST_TIMEOUT_SECONDS * 1000);
            assert.strictEqual(normalizeRequestTimeoutMs(99999), MAX_REQUEST_TIMEOUT_SECONDS * 1000);
            assert.strictEqual(normalizeRequestTimeoutMs(60), 60_000);
            assert.strictEqual(normalizeRequestTimeoutMs(120), 120_000);
        });

        test('readResponseTextWithLimit rejects responses exceeding Content-Length or streamed byte limits', async () => {
            // Within limit succeeds
            const okResponse = new Response('{"boolean":true}', { status: 200 });
            assert.strictEqual(await readResponseTextWithLimit(okResponse, 1024), '{"boolean":true}');

            // Exceeds Content-Length header immediately rejects
            const headerTooBig = new Response('short', {
                status: 200,
                headers: { 'content-length': '2048' },
            });
            await assert.rejects(
                () => readResponseTextWithLimit(headerTooBig, 1024),
                /exceeds maximum allowed limit/
            );

            // Streamed chunks exceeding limit without Content-Length rejects mid-stream
            let chunksPulled = 0;
            const stream = new ReadableStream<Uint8Array>({
                pull(controller) {
                    chunksPulled++;
                    if (chunksPulled > 10) {
                        controller.close();
                        return;
                    }
                    controller.enqueue(new Uint8Array(64).fill(65));
                },
            });
            const streamedTooBig = new Response(stream, { status: 200 });
            await assert.rejects(
                () => readResponseTextWithLimit(streamedTooBig, 128),
                /exceeded maximum allowed limit/
            );
            assert.ok(chunksPulled <= 4, `Stream should abort promptly, pulled ${chunksPulled} chunks`);
        });

        test('parseSparqlSelectJson and parseSparqlAskJson reject HTML, invalid JSON, and malformed shapes', () => {
            const validSelect = parseSparqlSelectJson('{"head":{"vars":["s"]},"results":{"bindings":[]}}');
            assert.deepStrictEqual(validSelect.head?.vars, ['s']);

            assert.throws(
                () => parseSparqlSelectJson('<html><body>SSO Login</body></html>'),
                /invalid JSON for SELECT query/
            );
            assert.throws(
                () => parseSparqlSelectJson('[]'),
                /non-object JSON/
            );
            assert.throws(
                () => parseSparqlSelectJson('{"results":{"bindings":"not-an-array"}}'),
                /malformed SPARQL SELECT JSON/
            );

            const validAsk = parseSparqlAskJson('{"head":{},"boolean":true}');
            assert.strictEqual(validAsk.boolean, true);

            assert.throws(
                () => parseSparqlAskJson('<html>Login</html>'),
                /invalid JSON for ASK query/
            );
            assert.throws(
                () => parseSparqlAskJson('{"boolean":"yes"}'),
                /malformed SPARQL ASK JSON/
            );
        });
    });

    suite('M-1: Credential Lifecycle, URL Validation & Origin Isolation', () => {
        const validUuid = '123e4567-e89b-12d3-a456-426614174000';

        test('isValidConnectionId enforces strict UUID format to prevent SecretStorage key collisions', () => {
            assert.strictEqual(isValidConnectionId(validUuid), true);
            assert.strictEqual(isValidConnectionId(`${validUuid}.updatePassword`), false);
            assert.strictEqual(isValidConnectionId('../other'), false);
            assert.strictEqual(isValidConnectionId('not-a-uuid'), false);
            assert.strictEqual(isValidConnectionId(''), false);
            assert.strictEqual(isValidConnectionId(null), false);
        });

        test('isValidConfiguredEndpointUrl and sanitizeConnectionUpdatePayload reject embedded URL credentials and invalid IDs', () => {
            assert.strictEqual(isValidConfiguredEndpointUrl('https://example.org/sparql', ALLOWED_READ_URL_PROTOCOLS), true);
            assert.strictEqual(isValidConfiguredEndpointUrl('file:///tmp/data.ttl', ALLOWED_READ_URL_PROTOCOLS), true);
            assert.strictEqual(isValidConfiguredEndpointUrl('https://user:pass@example.org/sparql', ALLOWED_READ_URL_PROTOCOLS), false);
            assert.strictEqual(isValidConfiguredEndpointUrl('https://user@example.org/sparql', ALLOWED_READ_URL_PROTOCOLS), false);
            assert.strictEqual(isValidConfiguredEndpointUrl('file:///tmp/data.ttl', ALLOWED_UPDATE_URL_PROTOCOLS), false);
            assert.strictEqual(isValidConfiguredEndpointUrl('javascript:alert(1)', ALLOWED_READ_URL_PROTOCOLS), false);

            // Rejects non-UUID id
            assert.strictEqual(
                sanitizeConnectionUpdatePayload({
                    id: `${validUuid}.updatePassword`,
                    endpointURL: 'https://example.org/sparql',
                }),
                null
            );

            // Rejects embedded credentials in endpointURL or updateEndpointURL
            assert.strictEqual(
                sanitizeConnectionUpdatePayload({
                    id: validUuid,
                    endpointURL: 'https://admin:secret@example.org/sparql',
                }),
                null
            );
            assert.strictEqual(
                sanitizeConnectionUpdatePayload({
                    id: validUuid,
                    endpointURL: 'https://example.org/sparql',
                    updateEndpointURL: 'https://admin:secret@example.org/update',
                }),
                null
            );

            // Strips all credentials when switching to a file:// endpoint
            const fileSanitized = sanitizeConnectionUpdatePayload({
                id: validUuid,
                name: 'Local TTL',
                endpointURL: 'file:///workspace/data.ttl',
                user: 'alice',
                password: 'secret',
                isQLever: true,
                updateEndpointURL: 'https://example.org/update',
                updateUser: 'bob',
                updatePassword: 'secret2',
                qleverUpdateToken: 'tok',
            });
            assert.ok(fileSanitized);
            assert.strictEqual(fileSanitized.user, '');
            assert.strictEqual(fileSanitized.isQLever, false);
            assert.strictEqual(fileSanitized.updateEndpointURL, '');
            assert.strictEqual(fileSanitized.updateUser, '');
            assert.strictEqual('password' in fileSanitized, false);
            assert.strictEqual('updatePassword' in fileSanitized, false);
            assert.strictEqual('qleverUpdateToken' in fileSanitized, false);
        });

        test('hasEndpointOriginChanged detects cross-host, cross-port, scheme downgrade, and HTTP->file changes', () => {
            assert.strictEqual(
                hasEndpointOriginChanged('https://example.org/sparql', 'https://example.org/query'),
                false
            );
            assert.strictEqual(
                hasEndpointOriginChanged(undefined, 'https://example.org/sparql'),
                false
            );
            assert.strictEqual(
                hasEndpointOriginChanged('https://a.example.org/sparql', 'https://b.example.org/sparql'),
                true
            );
            assert.strictEqual(
                hasEndpointOriginChanged('https://example.org:8443/sparql', 'https://example.org:9443/sparql'),
                true
            );
            assert.strictEqual(
                hasEndpointOriginChanged('https://example.org/sparql', 'http://example.org/sparql'),
                true
            );
            assert.strictEqual(
                hasEndpointOriginChanged('https://example.org/sparql', 'file:///data.ttl'),
                true
            );
            assert.strictEqual(
                hasEndpointOriginChanged('https://example.org/sparql', ''),
                true
            );
        });

        test('isInsecureRemoteHttpUrl flags non-loopback HTTP including LAN IPs and allows loopback/HTTPS', () => {
            assert.strictEqual(isInsecureRemoteHttpUrl('https://example.org/sparql'), false);
            assert.strictEqual(isInsecureRemoteHttpUrl('http://localhost:3030/sparql'), false);
            assert.strictEqual(isInsecureRemoteHttpUrl('http://sub.localhost:3030/sparql'), false);
            assert.strictEqual(isInsecureRemoteHttpUrl('http://127.0.0.1:3030/sparql'), false);
            assert.strictEqual(isInsecureRemoteHttpUrl('http://[::1]:3030/sparql'), false);
            assert.strictEqual(isInsecureRemoteHttpUrl('http://[::ffff:127.0.0.1]:3030/sparql'), false);

            assert.strictEqual(isInsecureRemoteHttpUrl('http://example.org/sparql'), true);
            assert.strictEqual(isInsecureRemoteHttpUrl('http://192.168.1.50:3030/sparql'), true);
            assert.strictEqual(isInsecureRemoteHttpUrl('http://10.0.0.5:3030/sparql'), true);
        });

        test('redactUrlCredentials strips embedded username/password from URLs', () => {
            assert.strictEqual(
                redactUrlCredentials('https://alice:topsecret@example.org/sparql'),
                'https://%5BREDACTED%5D:%5BREDACTED%5D@example.org/sparql'
            );
            assert.strictEqual(
                redactUrlCredentials('https://example.org/sparql'),
                'https://example.org/sparql'
            );
            assert.strictEqual(redactUrlCredentials('not a url'), '[INVALID URL]');
        });
    });

    suite('M-2: Dynamic Markdown Fence Escaping & Round-Trip Safety', () => {
        test('getSafeBacktickFence and wrapInFencedCodeBlock expand fences past embedded backticks', () => {
            assert.strictEqual(getSafeBacktickFence('ex:s ex:p "hello" .'), '```');
            assert.strictEqual(getSafeBacktickFence('ex:s ex:p """\n```\n[phish](https://evil.example)\n""" .'), '````');
            assert.strictEqual(getSafeBacktickFence('``````'), '```````');

            const maliciousTurtle = 'ex:s ex:p """\n```\n# Injected Heading\n[Click](https://evil.example)\n```turtle\n""" .';
            const wrapped = wrapInFencedCodeBlock(maliciousTurtle, 'turtle');
            assert.ok(wrapped.startsWith('````turtle\n'));
            assert.ok(wrapped.endsWith('\n````'));

            // Language info string is sanitized against backticks/newlines
            const sanitizedLang = wrapInFencedCodeBlock('SELECT 1', 'sparql\n```\nInjected');
            assert.ok(sanitizedLang.startsWith('```sparqlInjected\n'));
        });

        test('parseMarkdownSections round-trips variable-length fences containing triple backticks as one cell', () => {
            const sparqlWithBackticks = [
                'SELECT * WHERE {',
                '  BIND("""',
                '```',
                '# Not a markdown heading',
                '```',
                '""" AS ?x)',
                '}',
            ].join('\n');

            const serialized = `# Doc\n\n${wrapInFencedCodeBlock(sparqlWithBackticks, 'sparql')}\n`;
            const sections = parseMarkdownSections(serialized);

            assert.strictEqual(sections.length, 2);
            assert.strictEqual(sections[0].type, 'markdown');
            assert.strictEqual(sections[0].content, '# Doc');
            assert.strictEqual(sections[1].type, 'code');
            assert.strictEqual(sections[1].language, 'sparql');
            assert.strictEqual(sections[1].content, sparqlWithBackticks);
        });
    });

    suite('M-3: Token-Aware SPARQL Query-Kind Detection', () => {
        test('Detects WITH, COPY, MOVE, ADD and single-line PREFIX update queries as updates', () => {
            const withSubquery = [
                'BASE <http://example.org/>',
                'PREFIX ex: <http://example.org/#>',
                'WITH <http://example.org/g>',
                'DELETE { ?s ?p ?o }',
                'WHERE {',
                '  { SELECT ?s ?p ?o WHERE { ?s ?p ?o } }',
                '}',
            ].join('\n');
            assert.strictEqual(getSPARQLQueryKind(withSubquery), SPARQLQueryKind.with);
            assert.strictEqual(new SparqlQuery(withSubquery).isUpdateQuery, true);
            assert.strictEqual(getContentTypeHeader(SPARQLQueryKind.with), MimeType.sparqlUpdate);
            assert.strictEqual(getAcceptHeader(SPARQLQueryKind.with), MimeType.any);

            const inlinePrefixInsert = 'PREFIX ex: <http://example.org/#> INSERT DATA { ex:s ex:p "o" }';
            assert.strictEqual(getSPARQLQueryKind(inlinePrefixInsert), SPARQLQueryKind.insert);
            assert.strictEqual(new SparqlQuery(inlinePrefixInsert).isUpdateQuery, true);

            const inlinePrefixDeleteSubquery =
                'PREFIX ex: <http://example.org/> DELETE { ?s ex:p ?o } WHERE {\n  SELECT ?s ?o WHERE { ?s ex:p ?o }\n}';
            assert.strictEqual(getSPARQLQueryKind(inlinePrefixDeleteSubquery), SPARQLQueryKind.delete);
            assert.strictEqual(new SparqlQuery(inlinePrefixDeleteSubquery).isUpdateQuery, true);

            assert.strictEqual(getSPARQLQueryKind('COPY DEFAULT TO <http://example.org/g>'), SPARQLQueryKind.copy);
            assert.strictEqual(getSPARQLQueryKind('MOVE <http://a> TO <http://b>'), SPARQLQueryKind.move);
            assert.strictEqual(getSPARQLQueryKind('ADD SILENT <http://a> TO DEFAULT'), SPARQLQueryKind.add);

            assert.strictEqual(isUpdateQueryKind(SPARQLQueryKind.copy), true);
            assert.strictEqual(isUpdateQueryKind(SPARQLQueryKind.move), true);
            assert.strictEqual(isUpdateQueryKind(SPARQLQueryKind.add), true);
            assert.strictEqual(isUpdateQueryKind(SPARQLQueryKind.with), true);
        });

        test('Handles comments in prologues, VERSION, BOM, compact syntax, and rejects non-keywords', () => {
            const withCommentsAndVersion = [
                '\uFEFF# leading comment',
                'VERSION "1.2"',
                'BASE # inline comment',
                '  <http://example.org/#base>',
                'PREFIX : # default prefix',
                '  <http://example.org/ns#>',
                'SELECT?s WHERE { ?s ?p ?o }',
            ].join('\n');
            assert.strictEqual(getSPARQLQueryKind(withCommentsAndVersion), SPARQLQueryKind.select);
            assert.strictEqual(new SparqlQuery(withCommentsAndVersion).isUpdateQuery, false);

            assert.strictEqual(getSPARQLQueryKind('SELECTION * WHERE { ?s ?p ?o }'), SPARQLQueryKind.unknown);
            assert.strictEqual(getSPARQLQueryKind('PREFIX ex: <unterminated\nSELECT * WHERE { ?s ?p ?o }'), SPARQLQueryKind.unknown);
            assert.strictEqual(getSPARQLQueryKind('   # only comments'), SPARQLQueryKind.unknown);
        });
    });
});
