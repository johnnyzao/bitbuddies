import { tr } from '../../../shared/i18n';
import type { Activity, ShellJob, TaskItem } from '../../../shared/types';
import { copyText, h, KeyedList, setAttr, setHidden, setText, setTitle, setVariant } from './dom';
import { formatClock, formatDateTime, formatDuration, formatElapsed, relativeTime } from './format';
import { ICONS } from './icons';
import { shellDoneKind, shellKindLabel } from './model';

/** Reconciliation owns the row instance and its expanded state, rather than looking up its children. */
function rows<Item>(host: HTMLElement, key: (value: Item) => string, build: () => { el: HTMLElement; apply(value: Item): void }) {
  const paint = new WeakMap<HTMLElement, (value: Item) => void>();
  return new KeyedList<Item>(host, { key, create: () => {
    const row = build();
    paint.set(row.el, row.apply);
    return row.el;
  }, update: (node, item) => paint.get(node)!(item) });
}

const taskStatus = {
  pending: { icon: '○', name: () => 'pendente' },
  in_progress: { icon: '◐', name: () => tr("in progress") },
  completed: { icon: '✓', name: () => tr("completed") },
} satisfies Record<TaskItem['status'], { icon: string; name(): string }>;

export function drawerTasks<Item>(host: HTMLElement, key: (value: Item) => string, describe: (value: Item) => { task: TaskItem; owner?: string }) {
  return rows(host, key, () => {
    const mark = h('span', { class: 'ui-task__mark', attrs: { 'aria-hidden': 'true' } });
    const name = h('span', { class: 'ui-task__text' });
    const person = h('span', { class: 'ui-task__owner' });
    const el = h('li', { class: 'ui-task' }, mark, name, person);
    return { el, apply(value) {
      const {task, owner = ''} = describe(value);
      const style = taskStatus[task.status];
      setVariant(el,'is-',task.status);
      setAttr(el,'aria-label', [task.title, style.name()].join(': '));
      setText(name, (task.status === 'in_progress' && task.activeForm) || task.title);
      setText(mark, style.icon);
      setHidden(person, !owner);
      setText(person, owner);
    } };
  });
}

export function drawerEvents<Item>(host: HTMLElement, key: (value: Item) => string, describe: (value: Item) => { entry: Activity; owner?: string }, now: () => number) {
  return rows(host, key, () => {
    const mark = h('span', { class: 'ui-tl__icon', attrs: { 'aria-hidden': 'true' } });
    const log = h('span', { class: 'ui-tl__text' });
    const time = h('time', { class: 'ui-tl__time' });
    const el = h('li', { class: 'ui-tl' }, mark, log, time);
    return { el, apply(value) {
      const {entry, owner} = describe(value);
      const mode = shellDoneKind(entry);
      el.classList.toggle('is-error', Boolean(entry.error));
      el.classList.toggle('is-shell-ok', mode === 'ok');
      el.classList.toggle('is-shell-fail', mode === 'fail');
      setText(mark, entry.icon);
      setText(log, owner ? `${owner}: ${entry.text}` : entry.text);
      setText(time, relativeTime(entry.at, now()));
      setAttr(time,'datetime',new Date(entry.at).toISOString());
      const primary = [formatClock(entry.at), entry.text].join(' · ');
      setTitle(el, entry.detail ? [primary, entry.detail].join('\n') : primary);
    } };
  });
}

export function drawerCopy(read: () => string, label: string): HTMLButtonElement {
  let generation = 0;
  const button = h('button', { type:'button', class: 'ui-icon-btn ui-icon-btn--sm', title:label, attrs: {'aria-label': label} });
  button.innerHTML = ICONS.copy;
  button.addEventListener('click', async () => {
    const press = ++generation;
    const ok = await copyText(read());
    if (press !== generation) return;
    button.classList.toggle('is-done', ok);
    button.innerHTML = ok ? ICONS.check : ICONS.copy;
    setTitle(button, ok ? tr("Copied!") : tr("Couldn't copy"));
    setTimeout(() => {
      if (press !== generation) return;
      button.classList.remove('is-done');
      button.innerHTML = ICONS.copy;
      setTitle(button,label);
    }, 1400);
  });
  return button;
}

export function drawerShells(host: HTMLElement, now: () => number) {
  return rows<ShellJob>(host, job => job.id, () => {
    let activeCommand = '';
    const kind = h('span',{class:'ui-shell__icon',attrs:{'aria-hidden':'true'}});
    const heading = h('span',{class:'ui-shell__label'});
    const age = h('time',{class:'ui-shell__time'});
    const badge = h('span',{class:'ui-shell__badge'});
    const origin = h('span',{class:'ui-shell__since'});
    const text = h('pre',{class:'ui-mono'});
    const disclosure = h('details',{class:'ui-shell__cmd'},
      h('summary',{text:tr("Command")}),
      h('div',{class:'ui-shell__cmd-body'},text,drawerCopy(()=>activeCommand,tr("Copy command"))));
    const el = h('li',{class:'ui-shell'},
      h('div',{class:'ui-shell__head'},kind,heading,age),
      h('div',{class:'ui-shell__meta'},badge,origin),
      disclosure);
    return { el, apply(job) {
      const band = job.kind === 'monitor' ? 'monitor' : job.background ? 'bg' : 'fg';
      const start = job.startedAt;
      const elapsed = Math.max(0, now() - start);
      const duration = formatDuration(elapsed);
      const label = shellKindLabel(job);
      activeCommand = job.command ?? '';
      setText(kind, band === 'monitor' ? '📡' : '💻');
      setText(heading, job.label);
      setTitle(heading, job.label);
      setAttr(age,'datetime',new Date(start).toISOString());
      setText(age,formatElapsed(elapsed));
      setTitle(age,tr("Running for {0} (since {1})",[duration,formatClock(start)]));
      setVariant(badge,'ui-shell__badge--',band);
      setText(badge,label);
      setText(origin,tr("since {0}",[formatClock(start,false)]));
      setTitle(origin,tr("Started {0} · id {1}",[formatDateTime(start),job.id]));
      setHidden(disclosure, !activeCommand);
      setText(text,activeCommand);
      setAttr(el,'aria-label',tr("{0}, {1}, running for {2}",[job.label,label,duration]));
    } };
  });
}

export function questionRevision(activity: Activity | undefined): string {
  const questions = activity?.questions;
  if (!questions?.length) return '';
  return JSON.stringify([activity!.id, ...questions.map(q => [q.header, q.question, q.multiSelect, ...q.options.map(option => [option.label, option.description])])]);
}

export class DrawerQuestions {
  private last = '';
  constructor(private readonly host: HTMLElement) {}

  update(activity: Activity | undefined): void {
    const revision = questionRevision(activity);
    setHidden(this.host, !revision);
    if (revision === this.last) return;
    this.last = revision;
    const contents = document.createDocumentFragment();
    for (const q of activity?.questions ?? []) {
      const options = h('ol',{class:'ui-ask__opts'});
      for (const option of q.options) {
        const row = h('li',{},h('strong',{text:option.label}));
        if (option.description) row.append(h('span',{class:'ui-ask__desc',text:option.description}));
        options.append(row);
      }
      const area = h('div',{class:'ui-ask__q'});
      if (q.header) area.append(h('span',{class:'ui-ask__tag',text:q.header}));
      area.append(h('p',{class:'ui-ask__question',text:q.question}));
      if (q.multiSelect) area.append(h('p',{class:'ui-ask__hint',text:tr("You can pick more than one")}));
      area.append(options);
      contents.append(area);
    }
    this.host.replaceChildren(contents);
  }
}
