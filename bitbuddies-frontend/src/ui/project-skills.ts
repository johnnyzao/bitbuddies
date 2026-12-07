import { tr } from '../../../shared/i18n';
import { h, setHidden } from './dom';

export interface ProjectSkill {
  id: string;
  name: string;
  description: string;
  scope: string;
  pluginId: string | null;
}

export interface SkillSelection {
  id: string;
  name: string;
  start: number;
}

interface Mention {
  start: number;
  end: number;
  query: string;
}

export type SkillTrigger = '$' | '/';
const nameChar = /[\p{L}\p{N}_:-]/u;

export function skillMention(text: string, caret: number, trigger: SkillTrigger = '$'): Mention | undefined {
  const pattern = trigger === '$' ? /(?:^|[\s([{])\$([\p{L}\p{N}_:-]*)$/u : /^\s*\/([\p{L}\p{N}_:.-]*)$/u;
  const left = pattern.exec(text.slice(0, caret));
  if (!left) return;
  const query = left[1];
  const start = caret - query.length - 1;
  const tail = (trigger === '$' ? /^[\p{L}\p{N}_:-]*/u : /^[\p{L}\p{N}_:.-]*/u).exec(text.slice(caret))![0];
  return { start, end: caret + tail.length, query };
}

export function updateSkillSelections(previous: string, text: string, skills: SkillSelection[]): SkillSelection[] {
  if (!skills.length || previous === text) return skills;
  let start = 0;
  const common = Math.min(previous.length, text.length);
  while (start < common && previous[start] === text[start]) start++;
  let oldEnd = previous.length;
  let newEnd = text.length;
  while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === text[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  return skills.flatMap(skill => {
    const end = skill.start + 1 + skill.name.length;
    if (skill.start < oldEnd && end > start) return [];
    const offset = skill.start >= oldEnd ? newEnd - oldEnd : 0;
    const position = skill.start + offset;
    return text.slice(position, position + 1 + skill.name.length) === `$${skill.name}`
      && !nameChar.test(text[position + 1 + skill.name.length] ?? '')
      && (position === 0 || /[\s([{]/u.test(text[position - 1]))
      ? [{ ...skill, start: position }] : [];
  });
}

function matchScore(name: string, query: string): number {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (name.includes(query)) return 2;
  let at = 0;
  for (const char of query) {
    at = name.indexOf(char, at);
    if (at === -1) return Infinity;
    at++;
  }
  return 3;
}

function source(skill: ProjectSkill): string {
  if (skill.pluginId) return skill.pluginId.split('@')[0];
  switch (skill.scope) {
    case 'repo': return tr("Project");
    case 'user': return tr("Personal skill");
    case 'system': return tr("System skill");
    case 'admin': return tr("Organization skill");
    default: return '';
  }
}

export class ProjectSkillPicker {
  private list = h('ul', {
    role: 'listbox', hidden: true,
    attrs: { 'aria-label': tr("Codex skills") },
  });
  private status = h('p', { role: 'status', hidden: true });
  readonly el = h('div', { class: 'cp-skill-picker', hidden: true }, this.status, this.list);
  private project?: string;
  private trigger: SkillTrigger = '$';
  private installed?: ProjectSkill[];
  private loading?: Promise<ProjectSkill[]>;
  private loadedAt = 0;
  private mention?: Mention;
  private dismissed = -1;
  private matches: ProjectSkill[] = [];
  private active = 0;

  constructor(
    private input: HTMLTextAreaElement,
    private load: (project: string) => Promise<ProjectSkill[]>,
    private select: (skill: ProjectSkill, mention: Mention) => void,
  ) {
    this.list.id = `${input.id}-skills`;
    for (const event of ['click', 'keyup', 'select', 'focus']) input.addEventListener(event, () => this.update());
    input.addEventListener('blur', () => this.hide());
    this.list.addEventListener('mousedown', event => event.preventDefault());
  }

  setProject(project: string | undefined, trigger: SkillTrigger = '$'): void {
    if (this.project === project && this.trigger === trigger) return;
    this.project = project;
    this.trigger = trigger;
    this.list.setAttribute('aria-label', trigger === '$' ? tr('Codex skills') : tr('Skills'));
    this.installed = undefined;
    this.loading = undefined;
    this.dismissed = -1;
    this.hide();
    if (project) {
      this.input.setAttribute('aria-controls', this.list.id);
      this.input.setAttribute('aria-autocomplete', 'list');
    } else {
      this.input.removeAttribute('aria-controls');
      this.input.removeAttribute('aria-autocomplete');
    }
  }

  update(): void {
    const project = this.project;
    const input = this.input;
    const next = project && !input.disabled && document.activeElement === input
      && input.selectionStart === input.selectionEnd ? skillMention(input.value, input.selectionStart, this.trigger) : undefined;
    if (!project || !next) {
      this.dismissed = -1;
      this.hide();
      return;
    }
    if (this.dismissed === next.start) return;
    this.dismissed = -1;
    const previous = this.mention;
    if (previous?.start === next.start && previous.end === next.end && previous.query === next.query) return;
    this.mention = next;
    this.active = 0;
    if (!previous && Date.now() - this.loadedAt > 30_000) this.installed = undefined;
    if (this.installed) return this.render();
    this.showStatus(this.trigger === '$' ? tr('Loading Codex skills…') : tr('Loading skills…'));
    if (this.loading) return;
    const pending = this.load(project);
    this.loading = pending;
    void pending.then(skills => {
      if (this.loading !== pending) return;
      this.loading = undefined;
      this.installed = skills;
      this.loadedAt = Date.now();
      if (this.mention) this.render();
    }, () => {
      if (this.loading !== pending) return;
      this.loading = undefined;
      if (this.mention) this.showStatus(this.trigger === '$' ? tr('Could not load Codex skills.') : tr('Could not load skills.'));
    });
  }

  dismiss(): boolean {
    if (!this.mention) return false;
    this.dismissed = this.mention.start;
    this.hide();
    return true;
  }

  keydown(event: KeyboardEvent): boolean {
    if (!this.mention || !this.matches.length || event.isComposing
        || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
    const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (direction) {
      this.active = (this.active + direction + this.matches.length) % this.matches.length;
      this.highlight();
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      this.choose(this.matches[this.active]);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }

  private choose(skill: ProjectSkill): void {
    const mention = this.mention;
    if (!mention) return;
    this.hide();
    this.select(skill, mention);
  }

  private hide(): void {
    this.mention = undefined;
    this.input.removeAttribute('aria-activedescendant');
    setHidden(this.el, true);
  }

  private showStatus(message: string): void {
    this.matches = [];
    this.input.removeAttribute('aria-activedescendant');
    this.status.textContent = message;
    setHidden(this.status, false);
    setHidden(this.list, true);
    setHidden(this.el, false);
  }

  private render(): void {
    const query = this.mention?.query.toLowerCase() ?? '';
    this.matches = (this.installed ?? [])
      .map(skill => ({ skill, score: matchScore(skill.name.toLowerCase(), query) }))
      .filter(({ score }) => Number.isFinite(score))
      .sort((a, b) => a.score - b.score || a.skill.name.localeCompare(b.skill.name))
      .map(({ skill }) => skill);
    if (!this.matches.length) return this.showStatus(tr("No skills found."));
    this.list.replaceChildren(...this.matches.map((skill, index) => h('li', {
      role: 'option', attrs: { id: `${this.list.id}-${index}` },
      on: { click: () => this.choose(skill) },
    },
    h('div', { class: 'cp-skill-title' },
      h('strong', { text: `${this.trigger}${skill.name}` }),
      h('span', { text: source(skill) }),
    ),
    skill.description ? h('div', { class: 'cp-skill-description', text: skill.description }) : null,
    )));
    this.list.scrollTop = 0;
    setHidden(this.status, true);
    setHidden(this.list, false);
    setHidden(this.el, false);
    this.highlight();
  }

  private highlight(): void {
    const selected = this.list.children[this.active];
    for (const option of this.list.children) option.setAttribute('aria-selected', String(option === selected));
    this.input.setAttribute('aria-activedescendant', selected.id);
    selected.scrollIntoView({ block: 'nearest' });
  }
}
