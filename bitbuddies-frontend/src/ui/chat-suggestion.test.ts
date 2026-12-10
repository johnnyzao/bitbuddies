import { describe, expect, it, vi } from 'vitest';
import { nextMessage, suggestionKey, withSuggestionTurn } from './chat-suggestion';

describe('chat suggestions', () => {
  it('uses the goal and the latest response to pick a follow-up in the conversation language', () => {
    expect(nextMessage('Revê a versão desktop e a versão móvel.', 'Em desktop o campo ficou visível.'))
      .toBe('Podes fazer a mesma verificação na versão móvel?');
    expect(nextMessage('Can you find the filter bug?', 'The list only updates after reloading.'))
      .toBe('Can you check why the list only updates after reloading?');
    expect(nextMessage('Como manter as sessões sincronizadas?', 'Podemos usar polling ou uma ligação persistente.'))
      .toContain('quando a ligação cai');
  });

  it('has nothing to suggest after a resolved issue, a permission request or a quoted example', () => {
    const ask = 'Can you check the mobile and desktop versions?';
    expect(nextMessage(ask, 'I checked desktop and mobile. Both work.')).toBeUndefined();
    expect(nextMessage(ask, 'Desktop works, but I need your approval to continue.')).toBeUndefined();
    expect(nextMessage('Can you fix the list?', 'Fixed. The list only updates after reloading in the old build.')).toBeUndefined();
    expect(nextMessage('Can you check the list?', '> The list only updates after reloading.')).toBeUndefined();
    expect(nextMessage('Can you check the list?', '')).toBeUndefined();
  });

  it('reserves acceptance for unmodified Tab and preserves text entry and keyboard navigation', () => {
    const press = { key: 'Tab', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, keyCode: 0 };
    expect(suggestionKey(press)).toBe('accept');
    expect(suggestionKey({ ...press, key: 'Escape' })).toBe('ignore');
    for (const modifier of ['shiftKey', 'altKey', 'ctrlKey', 'metaKey', 'isComposing']) {
      expect(suggestionKey({ ...press, [modifier]: true })).toBeUndefined();
    }
    expect(suggestionKey({ ...press, key: ' ' })).toBeUndefined();
    expect(suggestionKey({ ...press, key: 'Enter' })).toBeUndefined();
  });

  it('rechecks draft eligibility before claiming a turn and generates it only once', async () => {
    let task: (() => void) | undefined;
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => void) => {
      await new Promise<void>(resolve => { task = () => { run(); resolve(); }; });
    } } });
    try {
      const generate = vi.fn();
      let eligible = true;
      const offer = () => withSuggestionTurn('front-end-test-turn', () => eligible, generate);
      const late = offer();
      eligible = false;
      task?.();
      await late;
      expect(generate).not.toHaveBeenCalled();
      eligible = true;
      for (let attempt = 0; attempt < 2; attempt++) {
        const pending = offer();
        task?.();
        await pending;
      }
      expect(generate).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });
});
