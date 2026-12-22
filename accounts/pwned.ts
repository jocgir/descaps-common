// Passwords known from data breaches, through Have I Been Pwned's range API (k-anonymity): only the first 5 hex
// characters of the password's SHA-1 leave the server; the service answers every suffix it knows with that prefix
// (padded with fake ones, so the answer's size says nothing), and the comparison is made here. The password itself,
// and its full hash, are never sent. If the service fails or is slow (2 seconds), the password is accepted and the
// failure logged: a breach list is a help, not a gate that can lock people out.
import { hex } from './crypto.ts';

export const PWNED_RANGE_URL = 'https://api.pwnedpasswords.com/range/';
export const PWNED_TIMEOUT_MS = 2000;

/** The password's SHA-1 in uppercase hex, split as the range API wants it: 5 characters sent, 35 kept. */
export async function pwnedPrefix(password: string): Promise<{ prefix: string; suffix: string }> {
  const h = hex(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password))).toUpperCase();
  return { prefix: h.slice(0, 5), suffix: h.slice(5) };
}

/**
 * How many times a password appears in known breaches (0: never), or null when the service could not tell (it failed,
 * or took longer than the timeout). fetcher: the global fetch, or a stand-in for tests.
 */
export async function pwnedCount(password: string, fetcher: typeof fetch = fetch, timeoutMs = PWNED_TIMEOUT_MS): Promise<number | null> {
  const { prefix, suffix } = await pwnedPrefix(password);
  try {
    const res = await fetcher(PWNED_RANGE_URL + prefix, {
      headers: { 'Add-Padding': 'true', 'user-agent': 'descaps-common (descaps.ca accounts)' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const line of (await res.text()).split('\n')) {
      const [s, n] = line.trim().split(':');
      // Padding lines have a count of 0.
      if (s === suffix) return Number(n) || 0;
    }
    return 0;
  } catch (e) {
    console.log('Breached-password check skipped:', (e as Error).message);
    return null;
  }
}
