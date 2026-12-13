/**
 * Validates that a scanned QR payload is a same-origin Lyga `/pair` URL
 * containing both a `code` query parameter and a `#wmk=` fragment key.
 * Returns the relative path+query+hash to navigate to, or `null` if invalid.
 */
export function parseAllowedPairQrUrl(rawText: string, currentOrigin: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed || !currentOrigin) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin !== currentOrigin) return null;
    if (parsed.pathname !== '/pair') return null;

    const code = parsed.searchParams.get('code')?.trim() ?? '';
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const wmk = hashParams.get('wmk')?.trim() ?? '';
    if (!code || !wmk) return null;

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

/**
 * Replaces the `code` query parameter in an existing `/pair` URL while preserving
 * its origin, path, and `#wmk=` fragment key.
 */
export function replacePairUrlCode(pairUrl: string, nextPairCode: string): string {
  const nextCode = nextPairCode.trim();
  if (!pairUrl || !nextCode) return pairUrl;
  try {
    const parsed = new URL(pairUrl);
    parsed.searchParams.set('code', nextCode);
    return parsed.toString();
  } catch {
    return pairUrl;
  }
}
