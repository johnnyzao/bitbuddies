import { tr } from '../../../shared/i18n';
import { access, onAccessChange, onHost } from '../net/access';
import { h, setHidden, setText } from './dom';

type Executor = { name: string; url: string; current: boolean; online: boolean };

function decode(data: unknown): Executor[] {
  const rows = (data as { executors?: unknown } | null)?.executors;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    if (typeof row?.name !== 'string' || typeof row.url !== 'string') return [];
    try {
      const url = new URL(row.url);
      if (url.origin !== row.url || url.protocol !== location.protocol || url.username || url.password) return [];
      return [{ name: row.name, url: url.origin, current: url.origin === location.origin, online: row.online === true }];
    } catch { return []; }
  });
}

export function chatExecutor(signal?: AbortSignal): HTMLElement {
  const current = h('span', { class: 'ui-chat__composer-location' });
  const choices = h('select', {
    class: 'ui-btn ui-btn--sm',
    attrs: { 'aria-label': tr('Execution computer') },
    hidden: true,
  });
  const root = h('span', {}, current, choices);
  let rows: Executor[] = [];
  let refreshing = false;
  let personal = false;
  const render = () => {
    const useList = rows.length > 1 && rows.some(row => row.current);
    setText(current, rows.find(row => row.current)?.name ?? access().executor ?? (onHost() ? tr('This computer') : tr('Office computer')));
    setHidden(current, useList);
    setHidden(choices, !useList);
    if (useList) choices.replaceChildren(...rows.map(row => {
      const option = h('option', { text: row.online ? row.name : tr('{0} (offline)', [row.name]), attrs: { value: row.url } });
      option.disabled = !row.current && !row.online;
      option.selected = row.current;
      return option;
    }));
  };
  const update = async () => {
    if (!access().remote || refreshing || signal?.aborted) return;
    refreshing = true;
    try {
      const result = await fetch('/api/office-executors', {
        cache: 'no-store', credentials: 'same-origin',
        signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(6000)]),
      });
      if (result.ok) {
        rows = decode(await result.json());
        personal = rows.some(row => row.current);
      } else {
        rows = rows.map(row => ({ ...row, online: false }));
      }
      render();
    } catch {
      rows = rows.map(row => ({ ...row, online: false }));
      render();
    } finally { refreshing = false; }
  };
  choices.addEventListener('change', () => {
    const target = rows.find(row => row.url === choices.value && row.online && !row.current);
    if (target) {
      const url = new URL(target.url);
      url.searchParams.set('view', 'chat');
      window.open(url.href, '_blank', 'noopener,noreferrer');
    }
    choices.value = location.origin;
  }, { signal });
  choices.addEventListener('focus', () => { if (personal) void update(); }, { signal });
  const unsubscribe = onAccessChange(() => { render(); void update(); });
  signal?.addEventListener('abort', unsubscribe, { once: true });
  render();
  void update();
  return root;
}
