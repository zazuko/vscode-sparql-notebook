import * as assert from 'assert';
import { isSafeUri } from '../renderer/uri-utils';

suite('URI Validation Test Suite', () => {
    test('Allows safe URI schemes', () => {
        assert.strictEqual(isSafeUri('https://example.org/resource'), true);
        assert.strictEqual(isSafeUri('http://schema.org/Person'), true);
        assert.strictEqual(isSafeUri('urn:isbn:0451450523'), true);
        assert.strictEqual(isSafeUri('mailto:user@example.org'), true);
    });

    test('Blocks unsafe or invalid URI schemes', () => {
        assert.strictEqual(isSafeUri('javascript:alert(1)'), false);
        assert.strictEqual(isSafeUri('JAVASCRIPT:alert(1)'), false);
        assert.strictEqual(isSafeUri('data:text/html,<script>alert(1)</script>'), false);
        assert.strictEqual(isSafeUri('command:workbench.action.terminal.new'), false);
        assert.strictEqual(isSafeUri('vscode:file/etc/passwd'), false);
        assert.strictEqual(isSafeUri('not-a-uri'), false);
    });
});
