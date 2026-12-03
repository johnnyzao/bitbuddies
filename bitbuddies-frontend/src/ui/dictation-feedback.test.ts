import { afterEach, describe, expect, it, vi } from 'vitest';
import { DictationNotice, writeDictation } from './dictation';

afterEach(() => vi.useRealTimers());

describe('dictation feedback', () => {
  it('applies the field limit before returning the restored caret', () => {
    const field = { value: 'Plan after', selectionStart: 5, selectionEnd: 10 };
    expect(writeDictation(field, 'a long draft', 9)).toBe(9);
    expect(field.value).toBe('Plan a lo');
  });

  it('expires only final feedback and does not hide a newer recording or error', () => {
    vi.useFakeTimers();
    const classes = new Set<string>();
    const area = { textContent: '', hidden: true, classList: {
      toggle(name: string, on: boolean) { if (on) classes.add(name); else classes.delete(name); },
    } };
    const notice = new DictationNotice(area as unknown as HTMLElement);
    notice.show('Done');
    vi.advanceTimersByTime(4_000);
    notice.show('Recording…');
    vi.advanceTimersByTime(12_000);
    expect(area.hidden).toBe(false);
    notice.show('Device disconnected', true);
    vi.advanceTimersByTime(12_000);
    expect(area.hidden).toBe(false);
    expect(classes.has('is-error')).toBe(true);
    notice.show('Text ready');
    vi.advanceTimersByTime(5_999);
    expect(area.hidden).toBe(false);
    vi.advanceTimersByTime(1);
    expect(area.hidden).toBe(true);
    expect(classes.has('is-error')).toBe(false);
  });
});
