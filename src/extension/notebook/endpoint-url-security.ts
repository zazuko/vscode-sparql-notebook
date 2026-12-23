import * as dns from 'dns';

const ALLOWED_INLINE_PROTOCOLS = new Set(['http:', 'https:']);
const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_MAX_REDIRECTS = 5;
const DNS_LOOKUP_TIMEOUT_MS = 1500;

export const DEFAULT_REQUEST_TIMEOUT_SECONDS = 60;
export const MIN_REQUEST_TIMEOUT_SECONDS = 1;
export const MAX_REQUEST_TIMEOUT_SECONDS = 3600;
export const DEFAULT_MAX_RESPONSE_BYTES = 50 * 1024 * 1024; // 50 MiB

/**
 * Normalizes a user-configured request timeout (in seconds) to milliseconds,
 * falling back to `DEFAULT_REQUEST_TIMEOUT_SECONDS` (60s) on invalid input and
 * clamping to `[MIN_REQUEST_TIMEOUT_SECONDS, MAX_REQUEST_TIMEOUT_SECONDS]`.
 */
export function normalizeRequestTimeoutMs(timeoutSeconds: unknown): number {
    if (typeof timeoutSeconds !== 'number' || !Number.isFinite(timeoutSeconds)) {
        return DEFAULT_REQUEST_TIMEOUT_SECONDS * 1000;
    }
    const clampedSeconds = Math.min(
        MAX_REQUEST_TIMEOUT_SECONDS,
        Math.max(MIN_REQUEST_TIMEOUT_SECONDS, timeoutSeconds)
    );
    return Math.round(clampedSeconds * 1000);
}

/**
 * Streams a Fetch `Response` body as UTF-8 text while enforcing a maximum byte
 * ceiling to prevent unbounded memory buffering / OOM DoS.
 */
export async function readResponseTextWithLimit(
    response: Response,
    maxBytes: number = DEFAULT_MAX_RESPONSE_BYTES
): Promise<string> {
    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
        const declaredLength = Number(contentLengthHeader);
        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
            await response.body?.cancel().catch(() => undefined);
            throw new Error(`Response size (${declaredLength} bytes) exceeds maximum allowed limit of ${maxBytes} bytes.`);
        }
    }

    if (!response.body) {
        const text = await response.text();
        const byteLength = Buffer.byteLength(text, 'utf8');
        if (byteLength > maxBytes) {
            throw new Error(`Response size (${byteLength} bytes) exceeds maximum allowed limit of ${maxBytes} bytes.`);
        }
        return text;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let totalBytes = 0;
    let result = '';

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            if (value) {
                totalBytes += value.byteLength;
                if (totalBytes > maxBytes) {
                    await reader.cancel().catch(() => undefined);
                    throw new Error(`Response exceeded maximum allowed limit of ${maxBytes} bytes.`);
                }
                result += decoder.decode(value, { stream: true });
            }
        }
        result += decoder.decode();
        return result;
    } finally {
        reader.releaseLock();
    }
}

export type DnsLookupFn = (
    hostname: string,
    options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

export interface SafeRedirectOptions {
    maxRedirects?: number;
    allowHttpsDowngrade?: boolean;
    validateRedirect?: (nextUrl: URL, previousUrl: URL) => Promise<boolean> | boolean;
    fetchImpl?: typeof fetch;
}

/**
 * Parses and validates an HTTP/HTTPS URL, rejecting non-HTTP(S) schemes
 * and embedded credentials (`user:pass@host`).
 */
export function parseAndValidateInlineHttpUrl(rawUrl: string): URL | null {
    if (!rawUrl || typeof rawUrl !== 'string') {
        return null;
    }
    try {
        const parsed = new URL(rawUrl.trim());
        if (!ALLOWED_INLINE_PROTOCOLS.has(parsed.protocol)) {
            return null;
        }
        if (parsed.username || parsed.password) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
    const match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!match) {
        return null;
    }
    const octets = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
        return null;
    }
    return [octets[0], octets[1], octets[2], octets[3]];
}

function isPrivateIpv4Octets(a: number, b: number, c: number, _d: number): boolean {
    return (
        a === 0 || // 0.0.0.0/8 ("this network")
        a === 10 || // 10.0.0.0/8 (RFC 1918)
        (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 (RFC 6598 CGNAT / overlay)
        a === 127 || // 127.0.0.0/8 (loopback)
        (a === 169 && b === 254) || // 169.254.0.0/16 (link-local / cloud metadata)
        (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 (RFC 1918)
        (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 (IETF protocol assignments)
        (a === 192 && b === 168) || // 192.168.0.0/16 (RFC 1918)
        (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 (benchmarking)
        a >= 224 // multicast & reserved
    );
}

function parseIpv6Groups(raw: string): number[] | null {
    // Strip optional zone ID (e.g. fe80::1%en0)
    const zoneIndex = raw.indexOf('%');
    let addr = zoneIndex >= 0 ? raw.slice(0, zoneIndex) : raw;

    // Convert trailing embedded IPv4 (e.g. ::ffff:127.0.0.1) into two hex groups
    const lastColon = addr.lastIndexOf(':');
    if (lastColon >= 0 && addr.slice(lastColon + 1).includes('.')) {
        const ipv4 = parseIpv4Octets(addr.slice(lastColon + 1));
        if (!ipv4) {
            return null;
        }
        const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
        const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
        addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
    }

    const halves = addr.split('::');
    if (halves.length > 2) {
        return null;
    }

    const parsePart = (part: string): number[] | null => {
        if (!part) {
            return [];
        }
        const segments = part.split(':');
        const nums: number[] = [];
        for (const seg of segments) {
            if (!/^[0-9a-f]{1,4}$/i.test(seg)) {
                return null;
            }
            nums.push(parseInt(seg, 16));
        }
        return nums;
    };

    const left = parsePart(halves[0]);
    if (!left) {
        return null;
    }

    if (halves.length === 1) {
        return left.length === 8 ? left : null;
    }

    const right = parsePart(halves[1]);
    if (!right) {
        return null;
    }

    const missing = 8 - (left.length + right.length);
    if (missing < 1) {
        return null;
    }

    return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isPrivateIpv6Groups(groups: number[]): boolean {
    const isZero = (start: number, endExclusive: number): boolean => {
        for (let i = start; i < endExclusive; i++) {
            if (groups[i] !== 0) {
                return false;
            }
        }
        return true;
    };

    const embeddedIpv4FromGroups = (hi: number, lo: number): [number, number, number, number] => [
        (hi >> 8) & 0xff,
        hi & 0xff,
        (lo >> 8) & 0xff,
        lo & 0xff,
    ];

    // Unspecified ::
    if (isZero(0, 8)) {
        return true;
    }
    // Loopback ::1
    if (isZero(0, 7) && groups[7] === 1) {
        return true;
    }
    // Link-local fe80::/10 and deprecated site-local fec0::/10
    if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0) {
        return true;
    }
    // Unique local fc00::/7
    if ((groups[0] & 0xfe00) === 0xfc00) {
        return true;
    }
    // Multicast ff00::/8
    if ((groups[0] & 0xff00) === 0xff00) {
        return true;
    }
    // Documentation 2001:db8::/32
    if (groups[0] === 0x2001 && groups[1] === 0x0db8) {
        return true;
    }
    // IPv4-mapped ::ffff:0:0/96
    if (isZero(0, 5) && groups[5] === 0xffff) {
        const [a, b, c, d] = embeddedIpv4FromGroups(groups[6], groups[7]);
        return isPrivateIpv4Octets(a, b, c, d);
    }
    // IPv4-translated ::ffff:0:0:0/96
    if (isZero(0, 4) && groups[4] === 0xffff && groups[5] === 0) {
        const [a, b, c, d] = embeddedIpv4FromGroups(groups[6], groups[7]);
        return isPrivateIpv4Octets(a, b, c, d);
    }
    // Deprecated IPv4-compatible ::/96
    if (isZero(0, 6)) {
        const [a, b, c, d] = embeddedIpv4FromGroups(groups[6], groups[7]);
        return isPrivateIpv4Octets(a, b, c, d);
    }
    // NAT64 well-known prefix 64:ff9b::/96
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && isZero(2, 6)) {
        const [a, b, c, d] = embeddedIpv4FromGroups(groups[6], groups[7]);
        return isPrivateIpv4Octets(a, b, c, d);
    }
    // NAT64 local-use prefix 64:ff9b:1::/48
    if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001) {
        return true;
    }
    // 6to4 2002::/16 (embedded IPv4 in groups[1] and groups[2])
    if (groups[0] === 0x2002) {
        const [a, b, c, d] = embeddedIpv4FromGroups(groups[1], groups[2]);
        return isPrivateIpv4Octets(a, b, c, d);
    }

    return false;
}

/**
 * Checks whether a hostname or IP literal targets a loopback, link-local,
 * private, or local-only network address.
 */
export function isLocalOrPrivateHost(hostname: string): boolean {
    if (!hostname || typeof hostname !== 'string') {
        return true;
    }

    const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!host) {
        return true;
    }

    if (
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal')
    ) {
        return true;
    }

    if (host.includes(':')) {
        const groups = parseIpv6Groups(host);
        // Fail closed on unparseable IPv6 literals
        return groups ? isPrivateIpv6Groups(groups) : true;
    }

    const directIpv4 = parseIpv4Octets(host);
    if (directIpv4) {
        return isPrivateIpv4Octets(directIpv4[0], directIpv4[1], directIpv4[2], directIpv4[3]);
    }

    // Canonicalize alternative IPv4 encodings (e.g. 0x7f000001, 2130706433, 0177.0.0.1) via WHATWG URL
    if (/^[0-9a-fx.]+$/i.test(host)) {
        try {
            const canonical = new URL(`http://${host}`).hostname;
            const canonicalIpv4 = parseIpv4Octets(canonical);
            if (canonicalIpv4) {
                return isPrivateIpv4Octets(
                    canonicalIpv4[0],
                    canonicalIpv4[1],
                    canonicalIpv4[2],
                    canonicalIpv4[3]
                );
            }
        } catch {
            // Fall through
        }
    }

    return false;
}

/**
 * Checks whether `hostname` is syntactically local/private OR resolves via DNS
 * to any loopback, link-local, or private IP address.
 */
export async function resolvesToLocalOrPrivateHost(
    hostname: string,
    lookupFn: DnsLookupFn = dns.promises.lookup
): Promise<boolean> {
    if (isLocalOrPrivateHost(hostname)) {
        return true;
    }

    const cleanHost = hostname.trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!cleanHost) {
        return true;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const lookupPromise = lookupFn(cleanHost, { all: true });
        const timeoutPromise = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), DNS_LOOKUP_TIMEOUT_MS);
        });
        const addresses = await Promise.race([lookupPromise, timeoutPromise]);
        if (!addresses || addresses.length === 0) {
            return false;
        }
        return addresses.some((entry) => isLocalOrPrivateHost(entry.address));
    } catch {
        return false;
    } finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}

function cloneHeaders(headersInit?: RequestInit['headers']): Record<string, string> {
    const out: Record<string, string> = {};
    if (!headersInit) {
        return out;
    }
    const headers = new Headers(headersInit);
    headers.forEach((value, key) => {
        out[key] = value;
    });
    return out;
}

function deleteHeaderCaseInsensitive(headers: Record<string, string>, targetName: string): void {
    const lower = targetName.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === lower) {
            delete headers[key];
        }
    }
}

/**
 * Executes `fetch` with `redirect: 'manual'` and validates every redirect hop:
 * - Restricts redirect targets to `http:`/`https:` with no embedded credentials
 * - Blocks HTTPS-to-HTTP protocol downgrades by default
 * - Strips `Authorization` and `Cookie` headers on cross-origin redirects
 * - Invokes optional `validateRedirect` callback (e.g. SSRF / user confirmation)
 * - Caps total redirect hops
 */
export async function fetchWithSafeRedirects(
    initialUrl: string,
    init: RequestInit,
    options: SafeRedirectOptions = {}
): Promise<Response> {
    const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
    const allowHttpsDowngrade = options.allowHttpsDowngrade ?? false;
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;

    let currentUrl = new URL(initialUrl);
    let currentMethod = (init.method ?? 'GET').toUpperCase();
    let currentBody = init.body;
    const currentHeaders = cloneHeaders(init.headers);

    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount++) {
        const response = await fetchImpl(currentUrl.href, {
            ...init,
            method: currentMethod,
            headers: currentHeaders,
            body: currentBody,
            redirect: 'manual',
        });

        if (!REDIRECT_STATUS_CODES.has(response.status)) {
            return response;
        }

        const location = response.headers.get('location');
        if (!location) {
            return response;
        }

        // Release underlying body stream before following or rejecting the redirect
        await response.body?.cancel().catch(() => undefined);

        if (redirectCount >= maxRedirects) {
            throw new Error(`Too many redirects (exceeded maximum of ${maxRedirects}).`);
        }

        let resolvedTarget: URL;
        try {
            resolvedTarget = new URL(location, currentUrl);
        } catch {
            throw new Error(`Blocked redirect to invalid URL: ${location}`);
        }

        const validatedTarget = parseAndValidateInlineHttpUrl(resolvedTarget.href);
        if (!validatedTarget) {
            throw new Error(`Blocked redirect to unsafe URL: ${resolvedTarget.href}`);
        }

        if (!allowHttpsDowngrade && currentUrl.protocol === 'https:' && validatedTarget.protocol === 'http:') {
            throw new Error(`Blocked insecure HTTPS-to-HTTP redirect to ${validatedTarget.href}`);
        }

        if (validatedTarget.origin !== currentUrl.origin) {
            deleteHeaderCaseInsensitive(currentHeaders, 'authorization');
            deleteHeaderCaseInsensitive(currentHeaders, 'cookie');
        }

        if (options.validateRedirect) {
            const allowed = await options.validateRedirect(validatedTarget, currentUrl);
            if (!allowed) {
                throw new Error(`Blocked redirect to ${validatedTarget.href}`);
            }
        }

        // Standard Fetch redirect method semantics: 301/302/303 convert POST to GET without body
        if (
            (response.status === 301 || response.status === 302 || response.status === 303) &&
            currentMethod === 'POST'
        ) {
            currentMethod = 'GET';
            currentBody = undefined;
            deleteHeaderCaseInsensitive(currentHeaders, 'content-type');
        }

        currentUrl = validatedTarget;
    }

    throw new Error(`Too many redirects (exceeded maximum of ${maxRedirects}).`);
}
