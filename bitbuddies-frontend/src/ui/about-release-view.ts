import { tr } from '../../../shared/i18n';
import { h, setAttr, setHidden, setText, setVariant } from './dom';
import { safeGithubUrl, updateStatusLine, type versionInfo } from './release-state';

type VersionReading = ReturnType<typeof versionInfo>;
type ProbeStatus = 'idle' | 'checking' | 'failed';

export class ReleaseProbe {
  private status: ProbeStatus = 'idle';

  constructor(
    private readonly send: () => Promise<boolean>,
    private readonly refresh: () => void,
  ) {}

  canCheck(reading: VersionReading, connected: boolean): boolean {
    const report = reading?.updates;
    return this.status !== 'checking' && connected && !!report && report.state !== 'off';
  }

  async check(reading: VersionReading, connected: boolean): Promise<boolean> {
    if (!this.canCheck(reading, connected)) return false;
    this.status = 'checking';
    this.refresh();
    try { this.status = await this.send() ? 'idle' : 'failed'; }
    catch { this.status = 'failed'; }
    this.refresh();
    return true;
  }

  read(reading: NonNullable<VersionReading>, connected: boolean, now: number) {
    const { updates, version } = reading;
    const latest = updates?.available ? updates.latest : undefined;
    let status = updateStatusLine(version, updates, now);
    if (this.status === 'checking') status = { tone: 'pending', text: tr('Checking GitHub…') };
    if (this.status === 'failed') status = { tone: 'warn', text: tr("Couldn't reach the BitBuddies server.") };
    return {
      installed: 'v' + version,
      latest: latest || null,
      status,
      check: { shown: !!updates && updates.state !== 'off', enabled: this.canCheck(reading, connected) },
      notes: latest ? safeGithubUrl(updates?.url) : undefined,
      repo: updates?.repo ? safeGithubUrl('https://github.com/' + updates.repo) : undefined,
    };
  }
}

function command(text: string): HTMLElement {
  return h('code', { class: 'ui-usage-setup__cmd', text });
}

function githubLink(label = '') {
  const anchor = h('a', { class: 'ui-link-btn', text: label, attrs: { target: '_blank', rel: 'noopener noreferrer' } });
  return {
    anchor,
    set(url: string | undefined) {
      setAttr(anchor, 'href', url);
      setHidden(anchor, !url);
    },
  };
}

export function mountAboutReleaseView(checkNow: () => void) {
  const version = h('strong', { class: 'ui-about__version' });
  const state = h('p', { class: 'ui-about__status', role: 'status' });
  const check = h('button', { type: 'button', class: 'ui-btn ui-btn--sm', text: tr('Check now') });
  check.onclick = checkNow;
  const notes = githubLink(), repo = githubLink(tr('Code on GitHub'));
  const upgrade = h('p', { class: 'ui-set__hint' },
    tr('To update, in the BitBuddies folder: '), command('git pull'), tr(' and then '),
    command('npm run docker:up'), tr(' (without Docker: '), command('npm run build && npm start'), ').');
  const newer = h('div', { class: 'ui-about__new', hidden: true }, notes.anchor, upgrade);
  const branding = h('span', { class: 'ui-about__name' }, 'BitBuddies ', version);
  const element = h('div', { class: 'ui-set-group ui-about', attrs: { id: 'ui-about' } },
    h('h3', { text: tr('About'), tabIndex: -1 }),
    h('div', { class: 'ui-about__head' }, branding, check),
    h('p', { class: 'ui-set__hint', text: tr('From bits to buddies.') }), state, newer, repo.anchor);

  return {
    element,
    show(model: ReturnType<ReleaseProbe['read']> | null) {
      setHidden(element, !model);
      if (!model) return;
      setText(version, model.installed);
      setText(state, model.status.text);
      setVariant(state, 'is-', model.status.tone);
      setHidden(check, !model.check.shown);
      check.disabled = !model.check.enabled;
      setHidden(newer, model.latest === null);
      if (model.latest !== null) {
        setText(notes.anchor, tr('See what changed in v{0}', [model.latest]));
        notes.set(model.notes);
      }
      repo.set(model.repo);
    },
  };
}
