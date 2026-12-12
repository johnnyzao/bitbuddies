// Secure-context dictation button and the BitBuddies transcription job protocol.
import { tr } from '../../../shared/i18n';
import { DictationCapture, type CaptureFault } from './dictation-session';
import { dictationFace, type DictationPhase } from './dictation-face';
import { DictationTransport, type DictationText } from './dictation-transport';
import { h, setHidden, setText } from './dom';
import { ICONS } from './icons';

export { MAX_RECORD_MS } from './dictation-session';
export type { DictationText } from './dictation-transport';
const transport = new DictationTransport();
// Safari uses AAC in MP4. Other browsers can negotiate an Opus container.
const MIME_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

/** Ready dictation warning, with the language recognized (one whole sentence per language, to translate). */
export function dictationDone(lang: string | undefined): string {
  if (lang === 'pt') return tr("Review the Portuguese transcription before sending.");
  if (lang === 'en') return tr("Review the English transcription before sending.");
  if (lang === 'es') return tr("Review the Spanish transcription before sending.");
  return tr("Dictation ready: check the text.");
}

/** Replace the selection without joining the dictated words to either neighbour. */
export function insertDictation(value: string, start: number, end: number, text: string): { value: string; caret: number } {
  const words = text.trim();
  if (!words) return { value, caret: end };
  const prefix = value.slice(0, start);
  const after = value.slice(end);
  const left = prefix && /\S$/.test(prefix) ? prefix + ' ' + words : prefix + words;
  const right = /^\S/.test(after) ? ' ' + after : after;
  return { value: left + right, caret: left.length };
}

/** Replace the active part of a draft, applying its limit before restoring the caret. */
export function writeDictation(field: Pick<HTMLTextAreaElement, 'value' | 'selectionStart' | 'selectionEnd'>,
  text: string, limit: number): number {
  const { value, selectionStart, selectionEnd } = field;
  const insertion = insertDictation(value, selectionStart ?? value.length, selectionEnd ?? value.length, text);
  field.value = insertion.value.slice(0, limit);
  return Math.min(insertion.caret, field.value.length);
}

/** Recording and errors stay visible. A completed notice expires only if still current. */
export class DictationNotice {
  private expiry?: ReturnType<typeof setTimeout>;

  constructor(private readonly area: HTMLElement) {}

  show(text: string, error = false): void {
    clearTimeout(this.expiry);
    this.expiry = undefined;
    setText(this.area, text);
    setHidden(this.area, text === '');
    this.area.classList.toggle('is-error', error);
    if (text && !error && !/…$/.test(text)) {
      this.expiry = setTimeout(() => {
        this.expiry = undefined;
        setHidden(this.area, true);
      }, 6_000);
    }
  }
}

export function pickMimeType(isSupported: (t: string) => boolean): string | undefined {
  return MIME_TYPES.find((t) => {
    try {
      return isSupported(t);
    } catch {
      return false;
    }
  });
}

export function canRecord(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

export function dictationAvailable(now = Date.now()): Promise<boolean> {
  return !import.meta.env.BASE_URL.endsWith('/demo/') && canRecord() ? transport.available(now) : Promise.resolve(false);
}

export interface DictationButtonOptions {
  /** Only the icon (message box); recording, shows the time. */
  compact?: boolean;
  /** Snapshot the draft identity when the capture starts. */
  draftKey?: () => string | undefined;
}

export class DictationButton {
  readonly el: HTMLButtonElement;
  private readonly label: HTMLElement;
  private readonly icon: HTMLElement;
  private readonly capture: DictationCapture;
  private captureKey: string | undefined;
  private phase: DictationPhase = 'idle';
  private iconId = '';

  constructor(
    private readonly onText: (t: DictationText, key: string | undefined) => void,
    private readonly say: (text: string, error?: boolean) => void,
    private readonly opts: DictationButtonOptions = {},
  ) {
    this.label = h('span', { class: 'ui-dictate__label' });
    this.el = h('button', {
      class: `ui-btn ui-dictate${opts.compact ? ' ui-dictate--compact' : ''}`,
      type: 'button',
      title: tr("Dictation detects Portuguese or English from your speech."),
      on: { click: () => this.click() },
    });
    this.icon = h('span', { class: 'ui-dictate__icon', attrs: { 'aria-hidden': 'true' } });
    this.el.append(this.icon, this.label);
    this.set('idle');
    this.capture = new DictationCapture({
      request: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }),
      recorder: stream => {
        const mimeType = pickMimeType(type => MediaRecorder.isTypeSupported(type));
        return new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      },
      now: () => Date.now(),
      state: next => {
        if (next === 'idle') this.captureKey = undefined;
        this.set(next);
      },
      started: () => {
        this.captureKey = opts.draftKey?.();
        this.say(this.opts.compact ? tr("Recording. Select the microphone again when you want to stop.") : tr("Recording. Speak Portuguese or English, then press Stop when you're done."));
      },
      tick: ms => this.clock(Math.floor(ms / 1000)),
      audio: blob => {
        const key = this.captureKey;
        this.captureKey = undefined;
        void this.transcribe(blob, key);
      },
      fault: fault => this.captureError(fault),
    });
  }

  get busy(): boolean {
    return this.phase !== 'idle';
  }

  /** Discard capture, not a transcription that already belongs to a saved draft. */
  cancel(): void {
    this.capture.cancel();
  }

  private click(): void {
    if (this.el.disabled) return;
    if (this.phase === 'idle' && !canRecord()) {
      this.say(tr("The browser needs a secure connection before it can record from this microphone."), true);
      return;
    }
    void this.capture.click();
  }

  private captureError(fault: CaptureFault): void {
    const text = fault === 'permission' ? tr("The browser did not grant microphone access. Open this site's permissions, allow the microphone and retry.")
      : fault === 'microphone' ? tr("Couldn't open the microphone.") : tr("This browser can't record audio.");
    this.say(text, true);
  }

  private clock(seconds: number): void {
    if (this.phase !== 'recording') return;
    const display = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    setText(this.label, dictationFace('recording', !!this.opts.compact, display).text);
  }

  private async transcribe(blob: Blob, key: string | undefined): Promise<void> {
    if (blob.size < 512) {
      this.set('idle');
      return this.say(tr("The recording was silent. Check the microphone and speak closer to it."), true);
    }
    this.set('working');
    this.say(tr("Transcribing on the computer…"));
    try {
      const r = await transport.submit(blob);
      if (!r.text?.trim()) this.say(tr("There was no clear speech in the recording. Speak again and retry."), true);
      else {
        this.onText(r, key);
        this.say(dictationDone(r.lang));
      }
    } catch (err) {
      this.say(tr("Dictation failed: {0}", [(err as Error).message]), true);
    } finally {
      this.set('idle');
    }
  }

  private set(phase: DictationPhase): void {
    this.phase = phase;
    const reading = dictationFace(phase, !!this.opts.compact);
    this.el.dataset.capture = phase;
    this.el.disabled = reading.control === 'busy';
    this.el.setAttribute('aria-pressed', reading.control === 'stop' ? 'true' : 'false');
    this.el.setAttribute('aria-label', reading.label);
    setText(this.label, reading.text);
    const iconId = reading.control === 'stop' ? 'stopRec' : 'mic';
    if (iconId === this.iconId) return;
    this.iconId = iconId;
    this.icon.innerHTML = ICONS[iconId];
  }
}
