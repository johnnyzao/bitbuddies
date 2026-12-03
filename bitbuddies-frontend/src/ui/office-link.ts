type Intent = { kind: 'delivery' | 'agent'; id: string };

export function officeLink(url: URL): { intent: Intent; remaining: string } | undefined {
  const delivery = url.searchParams.get('delivery');
  const agent = url.searchParams.get('agent');
  const intent: Intent | undefined = delivery ? { kind: 'delivery', id: delivery }
    : agent ? { kind: 'agent', id: agent } : undefined;
  if (!intent) return;
  const remaining = new URL(url);
  remaining.searchParams.delete('delivery');
  remaining.searchParams.delete('agent');
  return { intent, remaining: remaining.pathname + remaining.search + remaining.hash };
}

interface OfficeLinkOpen {
  ready(): boolean;
  awaitSnapshot(consume: () => void): () => void;
  defer(consume: () => void): void;
  navigate(intent: Intent): void;
}

export function openOfficeLink(intent: Intent, office: OfficeLinkOpen): void {
  const consume = () => office.navigate(intent);
  if (office.ready()) { consume(); return; }
  let consumed = false;
  let detach: (() => void) | undefined;
  detach = office.awaitSnapshot(() => {
    if (consumed) return;
    consumed = true;
    detach?.();
    office.defer(consume);
  });
  if (consumed) detach();
}
