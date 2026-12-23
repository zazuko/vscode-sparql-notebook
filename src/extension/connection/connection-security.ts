import { isLocalOrPrivateHost } from '../notebook/endpoint-url-security';
import { EndpointConfigurationV1WithPassword } from '../model/endpoint-configuration-v1';

export const ALLOWED_READ_URL_PROTOCOLS = new Set(['http:', 'https:', 'file:']);
export const ALLOWED_UPDATE_URL_PROTOCOLS = new Set(['http:', 'https:']);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates that a connection configuration ID is a strict UUID, preventing
 * SecretStorage key collisions (e.g. `<otherId>.updatePassword`).
 */
export function isValidConnectionId(id: unknown): id is string {
    return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

/**
 * Validates an endpoint URL from user configuration / webview input:
 * - Empty string is allowed (optional fields like `updateEndpointURL`)
 * - Protocol must be in `allowedProtocols`
 * - Rejects embedded URL credentials (`username:password@host`) so secrets are
 *   never stored in plaintext in `globalState` or leaked in logs/toasts
 * - `file:` URLs must specify a non-root file path
 */
export function isValidConfiguredEndpointUrl(
    value: string,
    allowedProtocols: Set<string>
): boolean {
    const trimmed = value.trim();
    if (!trimmed) {
        return true;
    }
    try {
        const parsed = new URL(trimmed);
        if (!allowedProtocols.has(parsed.protocol)) {
            return false;
        }
        if (parsed.username || parsed.password) {
            return false;
        }
        if (parsed.protocol === 'file:') {
            return Boolean(parsed.pathname && parsed.pathname !== '/');
        }
        return true;
    } catch {
        return false;
    }
}

export function isFileEndpointUrlString(value: string | undefined): boolean {
    if (!value) {
        return false;
    }
    try {
        return new URL(value.trim()).protocol === 'file:';
    } catch {
        return false;
    }
}

/**
 * Returns true if `previousUrl` was an HTTP(S) endpoint and `nextUrl` points to
 * a different origin (different scheme, host, or port) or is no longer an HTTP(S) URL.
 * Used to avoid silently forwarding old server credentials to a new host.
 */
export function hasEndpointOriginChanged(
    previousUrl: string | undefined,
    nextUrl: string | undefined
): boolean {
    if (!previousUrl || !previousUrl.trim()) {
        return false;
    }

    let prevParsed: URL;
    try {
        prevParsed = new URL(previousUrl.trim());
    } catch {
        return false;
    }

    if (prevParsed.protocol !== 'http:' && prevParsed.protocol !== 'https:') {
        return false;
    }

    if (!nextUrl || !nextUrl.trim()) {
        return true;
    }

    try {
        const nextParsed = new URL(nextUrl.trim());
        if (nextParsed.protocol !== 'http:' && nextParsed.protocol !== 'https:') {
            return true;
        }
        return prevParsed.origin !== nextParsed.origin;
    } catch {
        return true;
    }
}

function isLoopbackHost(hostname: string): boolean {
    const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!host) {
        return false;
    }
    if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0:0:0:0:0:0:0:1') {
        return true;
    }
    if (/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(host)) {
        return isLocalOrPrivateHost(host);
    }
    // IPv6-mapped IPv4 loopback (e.g. ::ffff:127.0.0.1 -> ::ffff:7f00:1)
    if (host.startsWith('::ffff:')) {
        const suffix = host.slice('::ffff:'.length);
        if (suffix.startsWith('127.')) {
            return isLocalOrPrivateHost(host);
        }
        const hexMatch = suffix.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
        if (hexMatch) {
            const hi = parseInt(hexMatch[1], 16);
            return ((hi >> 8) & 0xff) === 127;
        }
    }
    return false;
}

/**
 * Returns true if `urlStr` uses cleartext `http:` to a non-loopback host
 * (including remote servers and LAN/RFC1918 hosts where network traffic can be sniffed).
 */
export function isInsecureRemoteHttpUrl(urlStr: string | undefined): boolean {
    if (!urlStr || !urlStr.trim()) {
        return false;
    }
    try {
        const parsed = new URL(urlStr.trim());
        if (parsed.protocol !== 'http:') {
            return false;
        }
        return !isLoopbackHost(parsed.hostname);
    } catch {
        return false;
    }
}

/**
 * Strips any embedded `username`/`password` from a URL before logging or displaying
 * in notifications/errors.
 */
export function redactUrlCredentials(urlStr: string | undefined): string {
    if (!urlStr) {
        return '';
    }
    try {
        const parsed = new URL(urlStr.trim());
        if (parsed.username || parsed.password) {
            parsed.username = '[REDACTED]';
            parsed.password = '[REDACTED]';
        }
        return parsed.href;
    } catch {
        return '[INVALID URL]';
    }
}

/**
 * Validates and sanitizes an `update-connection` payload received from the Endpoint Editor webview.
 */
export function sanitizeConnectionUpdatePayload(
    data: unknown
): Partial<EndpointConfigurationV1WithPassword> | null {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return null;
    }
    const raw = data as Record<string, unknown>;
    if (!isValidConnectionId(raw['id'])) {
        return null;
    }

    const sanitized: Partial<EndpointConfigurationV1WithPassword> = {
        id: raw['id'].trim(),
    };

    if (typeof raw['configVersion'] === 'number' && Number.isFinite(raw['configVersion'])) {
        sanitized.configVersion = raw['configVersion'];
    }
    if (typeof raw['name'] === 'string') {
        sanitized.name = raw['name'];
    }
    if (typeof raw['endpointURL'] === 'string') {
        const trimmedUrl = raw['endpointURL'].trim();
        if (!isValidConfiguredEndpointUrl(trimmedUrl, ALLOWED_READ_URL_PROTOCOLS)) {
            return null;
        }
        sanitized.endpointURL = trimmedUrl;
    }
    if (typeof raw['user'] === 'string') {
        sanitized.user = raw['user'];
    }
    if (typeof raw['updateEndpointURL'] === 'string') {
        const trimmedUpdateUrl = raw['updateEndpointURL'].trim();
        if (!isValidConfiguredEndpointUrl(trimmedUpdateUrl, ALLOWED_UPDATE_URL_PROTOCOLS)) {
            return null;
        }
        sanitized.updateEndpointURL = trimmedUpdateUrl;
    }
    if (typeof raw['updateUser'] === 'string') {
        sanitized.updateUser = raw['updateUser'];
    }
    if (typeof raw['isQLever'] === 'boolean') {
        sanitized.isQLever = raw['isQLever'];
    }
    if (typeof raw['password'] === 'string') {
        sanitized.password = raw['password'];
    }
    if (typeof raw['updatePassword'] === 'string') {
        sanitized.updatePassword = raw['updatePassword'];
    }
    if (typeof raw['qleverUpdateToken'] === 'string') {
        sanitized.qleverUpdateToken = raw['qleverUpdateToken'];
    }

    // File endpoints are strictly read-only and carry no credentials
    if (isFileEndpointUrlString(sanitized.endpointURL)) {
        sanitized.user = '';
        sanitized.isQLever = false;
        sanitized.updateEndpointURL = '';
        sanitized.updateUser = '';
        delete sanitized.password;
        delete sanitized.updatePassword;
        delete sanitized.qleverUpdateToken;
    }

    return sanitized;
}
