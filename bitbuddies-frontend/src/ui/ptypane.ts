// Interactive terminal screen loaded only when the user opens a server PTY.
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { h } from './dom';
import { postPty } from './ptyapi';
import { PtyChannel, type PtyTransport } from './pty-channel';
import { tr } from '../../../shared/i18n';

const transport: PtyTransport = {
  input: (id, data) => postPty(`/api/pty/${encodeURIComponent(id)}/input`, { data }),
  resize: (id, cols, rows) => postPty(`/api/pty/${encodeURIComponent(id)}/resize`, { cols, rows }),
};
type Wire = { output: EventSource; commands: PtyChannel };

export class PtyPane {
  readonly el = h('div', { class: 'ui-pty__screen' });
  private readonly term = new Terminal({ scrollback: 5_000, cursorBlink: true });
  private readonly fit = new FitAddon();
  private wire: Wire | null = null;
  private readonly channels = new Map<string, PtyChannel>();
  private readonly viewport = new ResizeObserver(() => this.refit());

  constructor(private onExit: () => void) {
    this.term.onData(data => this.wire?.commands.write(data));
    this.term.onResize(({ cols, rows }) => this.wire?.commands.fit(cols, rows));
  }

  private openViewport(): void {
    if (this.term.element) return;
    const paint = getComputedStyle(this.el);
    const ink = (token: string) => paint.getPropertyValue(token).trim();
    this.term.options.fontFamily = paint.fontFamily;
    this.term.options.fontSize = parseFloat(paint.fontSize);
    this.term.options.theme = {
      foreground: paint.color,
      background: paint.backgroundColor,
      cursor: ink('--pty-caret'),
      selectionBackground: ink('--pty-highlight'),
    };
    this.term.loadAddon(this.fit);
    this.term.open(this.el);
    this.viewport.observe(this.el);
  }

  get ptyId(): string | null {
    return this.wire?.commands.session ?? null;
  }

  /** Connects the screen to a server pty (other pty = new screen). */
  attach(id: string, provider?: 'antigravity'): void {
    if (this.ptyId === id) return;
    this.detach();
    this.openViewport();
    const output = new EventSource(`/api/pty/${encodeURIComponent(id)}/stream`);
    let commands = this.channels.get(id);
    if (!commands?.reopen()) {
      commands = new PtyChannel(id, transport, released => {
        if (this.channels.get(id) === released) this.channels.delete(id);
      });
      this.channels.set(id, commands);
    }
    const wire: Wire = { output, commands };
    this.wire = wire;
    this.term.reset();
    output.addEventListener('reset', event => {
      if (this.wire !== wire) return;
      this.term.reset();
      this.term.write(parse(event));
      this.refit(true);
    });
    output.addEventListener('data', event => {
      if (this.wire === wire) this.term.write(parse(event));
    });
    output.addEventListener('exit', event => {
      if (this.wire !== wire) return;
      wire.commands.exit();
      let code = 0;
      try {
        code = (JSON.parse((event as MessageEvent<string>).data) as { code?: number }).code ?? 0;
      } catch {
        // no code
      }
      const message = provider === 'antigravity'
        ? code ? tr("Antigravity exited (code {0})", [code]) : tr("Antigravity exited")
        : code ? tr("Claude Code exited (code {0})", [code]) : tr("Claude Code exited");
      this.term.write(`\r\n\x1b[2m[${message}]\x1b[0m\r\n`);
      output.close();
      this.onExit();
    });
  }

  detach(): void {
    const old = this.wire;
    this.wire = null;
    old?.commands.leave();
    old?.output.close();
  }

  focus(): void {
    this.term.focus();
  }

  /** Fits the terminal columns and rows to the element (`force` resends to server even without change). */
  refit(force = false): void {
    if (!this.el.isConnected || this.el.clientWidth < 40 || this.el.clientHeight < 40) return;
    const before = `${this.term.cols}x${this.term.rows}`;
    try {
      this.fit.fit();
    } catch {
      return;
    }
    if (force && before === `${this.term.cols}x${this.term.rows}`) this.wire?.commands.fit(this.term.cols, this.term.rows);
  }
}

function parse(e: Event): string {
  try {
    const v = JSON.parse((e as MessageEvent<string>).data) as unknown;
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}
