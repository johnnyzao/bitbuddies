import replies from '../../../shared/chat-suggestion-copy.json';

/** A deliberately narrow local pilot. It never uses tools, services or unrelated turns. */
export function nextMessage(prompt: string, reply: string): string | undefined {
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const ask = normalize(prompt.slice(0, 3_000));
  const answer = normalize(reply.slice(0, 5_000)
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^\s*>.*$/gm, ' '));
  if (!ask.trim() || !answer.trim() ||
      /\b(?:permiss(?:ao|oes|ion|ions)|authori[sz](?:e|ation)|autori[sz](?:as?|e|acao)|aprova(?:s|r|cao)|approv(?:e|al)|credentials?|credenciais|password|palavra-passe|secret(?:s|os?)?)\b/.test(answer)) return;

  const portuguese = /\b(?:podes|podemos|porque|como|consegues|nao|para|estas|verifica|analisa|corrige|sess(?:ao|oes)|telemovel|ligacao|versao|rev[eê]|descobre)\b/.test(ask);
  const english = /\b(?:can|could|please|why|how|check|review|analyse|analyze|fix|find|what|compare)\b/.test(ask);
  if (!portuguese && !english) return;
  const copy = replies[portuguese ? 'pt-PT' : 'en'];

  const desktop = /\b(?:desktop|computador)\b/;
  const mobile = /\b(?:mobile|movel|telemovel|telefone|phone)\b/;
  if (desktop.test(ask) && mobile.test(ask) && desktop.test(answer) && !mobile.test(answer)) {
    return copy.mobile;
  }
  if (/(?:so|apenas) atualiza ao recarregar|(?:only|just) (?:refreshes|updates) (?:after|on|when you) reload/.test(answer)
      && /\b(?:lista|list)\b/.test(answer)
      && !/\b(?:corrigi|resolvi|fixed|resolved)\b/.test(answer)) {
    return copy.reload;
  }
  const sync = /\b(?:sincroniz\w*|sync\w*|polling|websockets?)\b/;
  const alternatives = /\b(?:ou|or|alternativas?|alternatives?|opcoes|options?)\b/;
  if (sync.test(ask) && alternatives.test(answer) && /\b(?:ligacao|connection|polling|websockets?)\b/.test(answer)
      && !/\b(?:escolhi|implementei|picked|implemented)\b/.test(answer)) {
    return copy.sync;
  }
}

export function suggestionKey(key: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'keyCode'>): 'accept' | 'ignore' | undefined {
  if (key.ctrlKey || key.metaKey || key.altKey || key.shiftKey || key.isComposing || key.keyCode === 229) return;
  if (key.key === 'Tab') return 'accept';
  if (key.key === 'Escape') return 'ignore';
}

const seen = new Map<string, number>();
const maxRecent = 64;
const lifetime = 60_000;
const claimKey = 'bitbuddies:chat-suggestion-turns';

function claimTurn(key: string) {
  const now = Date.now();
  const recent = (entries: [string, number][]) => entries
    .filter(([id, at]) => typeof id === 'string' && typeof at === 'number' && at > now - lifetime && at <= now)
    .slice(-maxRecent);
  let shared: [string, number][] = [];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(claimKey) ?? '[]');
    if (Array.isArray(saved)) shared = recent(saved.filter(entry => Array.isArray(entry) && entry.length === 2));
  } catch { /* The same page still deduplicates. */ }
  const known = recent([...seen]);
  if ([...known, ...shared].some(([id]) => id === key)) return false;
  seen.clear();
  recent([...known, [key, now]]).forEach(([id, at]) => seen.set(id, at));
  try { localStorage.setItem(claimKey, JSON.stringify(recent([...shared, [key, now]]))); }
  catch { /* Content is never stored, even when storage is available. */ }
  return true;
}

/** Serialize the short ownership claim across the two chat views. Only opaque turn identifiers are stored. */
export async function withSuggestionTurn(key: string, valid: () => boolean, generate: () => void): Promise<void> {
  const work = () => { if (valid() && claimTurn(key)) generate(); };
  if (!navigator.locks) { work(); return; }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try { await navigator.locks.request(claimKey, { signal: controller.signal }, work); }
  finally { clearTimeout(timeout); }
}
