export type CircuitAccount =
  | { state: 'signed_in'; name?: string; appearance?: unknown; wardrobe?: unknown }
  | { state: 'signed_out' | 'test_credential' };

function parseSignedIn(data: { profile?: { name?: unknown; appearance?: unknown; wardrobe?: unknown } }): Extract<CircuitAccount, { state: 'signed_in' }> {
  const name = typeof data.profile?.name === 'string' ? data.profile.name.trim() : '';
  const account: Extract<CircuitAccount, { state: 'signed_in' }> = { state: 'signed_in' };
  if (name) account.name = name;
  if (data.profile && Object.prototype.hasOwnProperty.call(data.profile, 'appearance')) {
    account.appearance = data.profile.appearance;
  }
  if (data.profile && Object.prototype.hasOwnProperty.call(data.profile, 'wardrobe')) {
    account.wardrobe = data.profile.wardrobe;
  }
  return account;
}

export async function requestCircuitAccount(action: 'status' | 'logout', request: typeof fetch = fetch): Promise<CircuitAccount | undefined> {
  try {
    const response = await request('/api/circuit/account', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }), cache: 'no-store', signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return;
    const data = await response.json();
    if (data?.state === 'signed_out') return { state: 'signed_out' };
    if (action === 'status' && data?.state === 'test_credential') return { state: 'test_credential' };
    if (data?.state === 'signed_in') return parseSignedIn(data);
  } catch { /* Keep the last known state if the service is unreachable. */ }
}

export async function saveCircuitAccountAppearance(
  payload: { appearance?: unknown; wardrobe?: unknown },
  request: typeof fetch = fetch,
): Promise<CircuitAccount | undefined> {
  try {
    const response = await request('/api/circuit/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save_appearance', ...payload }),
      cache: 'no-store',
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return;
    const data = await response.json();
    if (data?.state === 'signed_out') return { state: 'signed_out' };
    if (data?.state === 'test_credential') return { state: 'test_credential' };
    if (data?.state === 'signed_in') return parseSignedIn(data);
  } catch { /* Keep local state if the service is unreachable. */ }
}
