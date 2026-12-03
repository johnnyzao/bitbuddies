export type CaptureFault = 'permission' | 'microphone' | 'recorder';
type Capture = {
  stream: MediaStream;
  recorder: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  timer?: ReturnType<typeof setInterval>;
  discard: boolean;
  stopping: boolean;
};

interface CaptureIO {
  request(): Promise<MediaStream>;
  recorder(stream: MediaStream): MediaRecorder;
  now(): number;
  state(next: 'idle' | 'opening' | 'recording'): void;
  started(): void;
  tick(ms: number): void;
  audio(blob: Blob): void;
  fault(fault: CaptureFault): void;
}

export const MAX_RECORD_MS = 180_000;

/** Only the currently owned stream may collect bytes or hand them to the upload operation. */
export class DictationCapture {
  private attempt: object | null = null;
  private capture: Capture | null = null;

  constructor(private readonly io: CaptureIO) {}

  async click(): Promise<void> {
    if (this.capture) {
      this.stop(this.capture);
      return;
    }
    if (this.attempt) return;
    const attempt = this.attempt = {};
    this.io.state('opening');
    let stream: MediaStream;
    try {
      stream = await this.io.request();
    } catch (error) {
      if (this.attempt === attempt) {
        this.attempt = null;
        this.io.state('idle');
        this.io.fault((error as DOMException)?.name === 'NotAllowedError' ? 'permission' : 'microphone');
      }
      return;
    }
    if (this.attempt !== attempt) {
      this.release(stream);
      return;
    }
    this.attempt = null;
    try {
      const recorder = this.io.recorder(stream);
      const capture: Capture = { stream, recorder, chunks: [], startedAt: this.io.now(), discard: false, stopping: false };
      this.capture = capture;
      recorder.addEventListener('dataavailable', event => {
        if (this.capture === capture && !capture.discard && event.data.size) capture.chunks.push(event.data);
      });
      recorder.addEventListener('stop', () => this.complete(capture), { once: true });
      recorder.addEventListener('error', () => this.fail(capture), { once: true });
      recorder.start(1000);
      this.io.state('recording');
      capture.timer = setInterval(() => {
        const elapsed = this.io.now() - capture.startedAt;
        this.io.tick(elapsed);
        if (elapsed >= MAX_RECORD_MS) this.stop(capture);
      }, 250);
      this.io.started();
    } catch {
      if (this.capture?.stream === stream) this.clean(this.capture);
      else this.release(stream);
      this.io.state('idle');
      this.io.fault('recorder');
    }
  }

  cancel(): void {
    if (this.attempt) {
      this.attempt = null;
      this.io.state('idle');
    }
    if (this.capture) {
      this.capture.discard = true;
      this.capture.chunks.length = 0;
      this.stop(this.capture);
    }
  }

  private stop(capture: Capture): void {
    if (capture.stopping) return;
    capture.stopping = true;
    clearInterval(capture.timer);
    if (capture.recorder.state !== 'inactive') {
      try {
        capture.recorder.stop();
      } catch {
        this.fail(capture);
      }
    }
  }

  private complete(capture: Capture): void {
    if (this.capture !== capture) return;
    this.clean(capture);
    if (capture.discard) {
      this.io.state('idle');
      return;
    }
    const type = capture.recorder.mimeType || capture.chunks[0]?.type || 'audio/mp4';
    this.io.audio(new Blob(capture.chunks, { type }));
  }

  private fail(capture: Capture): void {
    if (this.capture !== capture) return;
    this.clean(capture);
    this.io.state('idle');
    if (!capture.discard) this.io.fault('recorder');
  }

  private clean(capture: Capture): void {
    this.capture = null;
    clearInterval(capture.timer);
    this.release(capture.stream);
  }

  private release(stream: MediaStream): void {
    for (const track of stream.getTracks()) track.stop();
  }
}
