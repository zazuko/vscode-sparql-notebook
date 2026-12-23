const ALLOWED_URI_SCHEMES = new Set(['http:', 'https:', 'urn:', 'mailto:']);

/**
 * Validates that a URI string uses an allowlisted safe scheme before
 * rendering it as an interactive hyperlink.
 */
export function isSafeUri(value: string): boolean {
  try {
    const parsed = new URL(value);
    return ALLOWED_URI_SCHEMES.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}
