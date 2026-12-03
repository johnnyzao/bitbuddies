import { tr } from '../../../shared/i18n';

const ENDPOINT = '/api/dictation';
const READ_EVERY_MS = 600;
const RESULT_WINDOW_MS = 150_000;
const PROBE_WINDOW_MS = 30_000;

export interface DictationText {
  text: string;
  lang?: string;
}

type Reply =
  | { status: 'queued' | 'sent'; id: string }
  | { status: 'done'; text?: string; lang?: string }
  | { status: 'failed'; error?: string };

function base64(bytes: Uint8Array): string {
  // Avoid spreading a whole recording onto the call stack.
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  return btoa(chunks.join(''));
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Transport for a recording already handed over by its composer. No microphone or draft access. */
export class DictationTransport {
  private probe?: { expires: number; response: Promise<boolean> };

  constructor(private readonly request: typeof fetch = (...args) => fetch(...args)) {}

  available(now: number): Promise<boolean> {
    if (this.probe && now < this.probe.expires) return this.probe.response;
    const response = this.json<{ available: boolean }>(ENDPOINT).then(
      data => data.available === true,
      () => false,
    );
    this.probe = { expires: now + PROBE_WINDOW_MS, response };
    return response;
  }

  async submit(recording: Blob): Promise<DictationText> {
    let data: string;
    try {
      data = base64(new Uint8Array(await recording.arrayBuffer()));
    } catch {
      throw new Error(tr("couldn't read the recording"));
    }
    let state = await this.json<Reply>(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: recording.type.split(';', 1)[0], data }),
    });
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), RESULT_WINDOW_MS);
    try {
      while (state.status === 'queued' || state.status === 'sent') {
        const path = ENDPOINT + '/' + encodeURIComponent(state.id);
        await wait(READ_EVERY_MS, deadline.signal);
        state = await this.json<Reply>(path, { signal: deadline.signal });
      }
      if (state.status === 'done') return { text: state.text ?? '', lang: state.lang };
      if (state.status === 'failed' && state.error) throw new Error(state.error);
    } catch (error) {
      if (!deadline.signal.aborted) throw error;
    } finally {
      clearTimeout(timer);
    }
    throw new Error(tr("the computer didn't respond in time"));
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    let result: Response;
    try {
      result = await this.request(path, { credentials: 'same-origin', cache: 'no-store', ...init });
    } catch {
      throw new Error(tr("BitBuddies didn't respond"));
    }
    const data = await result.json().catch(() => ({}));
    if (!result.ok) throw new Error(data.error ?? tr("error {0}", [result.status]));
    return data as T;
  }
}
