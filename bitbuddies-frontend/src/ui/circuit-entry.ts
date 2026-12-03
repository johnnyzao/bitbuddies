/** Use the local Circuit bridge by default. Local pilots can run it on a separate port. */
export function circuitEntry(configured: string | undefined, fromCircuit: boolean): string {
  const suffix = fromCircuit ? '?from=office' : '';
  if (configured) {
    try {
      const url = new URL(configured);
      if (['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
        && !url.username && !url.password && url.pathname === '/circuit/' && !url.search && !url.hash) {
        return url.href + suffix;
      }
    } catch { /* An invalid build setting must not change the default destination. */ }
  }
  return '/circuit/' + suffix;
}

/** Enter in place unless this office explicitly uses a separate local Circuit backend. */
export function separateCircuitEntry(configured: string | undefined, officeOrigin: string): string | undefined {
  const entry = circuitEntry(configured, false);
  return new URL(entry, officeOrigin).origin === officeOrigin ? undefined : entry;
}

/** A working Circuit on this office takes precedence over an old pilot URL. */
export async function circuitFallback(
  configured: string | undefined,
  officeOrigin: string,
  probe: () => Promise<{ status: number }>,
): Promise<string | undefined> {
  const separate = separateCircuitEntry(configured, officeOrigin);
  if (!separate) return undefined;
  try {
    const { status } = await probe();
    return status === 403 || status === 404 ? separate : undefined;
  } catch {
    // Let the in-office scene offer a retry instead of switching on a transient failure.
    return undefined;
  }
}
