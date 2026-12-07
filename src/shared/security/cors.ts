/**
 * Explicit origin allowlist helper (never allows wildcard '*' with credentials).
 */
export function normalizeOrigin(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isOriginAllowed(origin: string | null | undefined, allowlist: string[]): boolean {
  if (!origin) return false;
  const normalizedTarget = normalizeOrigin(origin);
  if (!normalizedTarget) return false;

  const normalizedAllowlist = new Set(
    allowlist
      .filter((entry) => entry.trim() !== '*')
      .map((entry) => normalizeOrigin(entry))
      .filter((entry): entry is string => entry !== null)
  );

  return normalizedAllowlist.has(normalizedTarget);
}
