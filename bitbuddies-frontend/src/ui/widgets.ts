// Visual parts reused by the panels: account chip (and the "Codex" seal), status point, paper seal, bar
// progress.
import type { AccountInfo, Activity, AgentInfo, AgentStatus, Provider } from '../../../shared/types';
import { h, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom';
import { shellDoneKind, shellLine, shellStage, statusLabel, type ShellWait } from './model';
import { accountChipLabel, accountProvider, fallbackShort, showsProviderTag } from './provider';
import { tr } from '../../../shared/i18n';
import { componentMotion, taskBarProgress } from './component-motion';
import { paintAgentPresence } from './agent-presence';
import { activityIcon, applyIcon, clearIcon, SHELL_WAIT_ICON, type IconRef } from './circuit-icons';
import { createDoneSeal, playDoneSeal } from './done-seal';

/**
 * Square chip with the short letter of the account ("C", "D") in the color of the account. Codex account: the
 * chip gets leaked (dark background, border and letter in the color of the account, corner in step):
 * `data-provider="codex"` .
 */
export function createAccountChip(size: 'sm' | 'md' = 'sm'): HTMLElement {
  return h('span', { class: `ui-acc-chip ui-acc-chip--${size}` });
}

/** `provider` = hint for when the account is not in the snapshot (e.g. the history session tells what tool it is). */
export function updateAccountChip(chip: HTMLElement, account: AccountInfo | undefined, fallbackId = '', provider?: Provider): void {
  const tool = accountProvider(account, fallbackId, provider);
  const description = accountChipLabel(account, fallbackId, tool);
  const attributes = { 'data-provider': tool === 'codex' ? tool : null, 'aria-label': description };
  for (const [name, value] of Object.entries(attributes)) setAttr(chip, name, value);
  setTitle(chip, description);
  setStyleVar(chip, '--acc', account?.color ?? '#8b98b3');
  setText(chip, account?.short ?? fallbackShort(fallbackId, tool));
}

/** Text stamp "Codex" next to the account name (where there is space: drawer, terminal, use card, tip). */
export function createProviderTag(extra = ''): HTMLElement {
  return h('span', { class: `ui-prov${extra ? ` ${extra}` : ''}`, text: 'Codex', hidden: true, title: tr("Codex agent (OpenAI)") });
}

/** Displays the Codex-only seal (and does not repeat when the account name already says "Codex"). */
export function updateProviderTag(tag: HTMLElement, provider: Provider, accountName = ''): void {
  setHidden(tag, !showsProviderTag(provider, accountName));
}

/** Status square (pixel) with a pulse when it needs you. */
export function createStatusDot(): HTMLElement {
  return h('span', { class: 'ui-status-dot', role: 'img' });
}

export function updateStatusDot(dot: HTMLElement, status: AgentStatus): void {
  paintAgentPresence(dot, status);
  const label = statusLabel(status);
  setAttr(dot, 'aria-label', label);
  setTitle(dot, label);
}

export function createRoleBadge(): HTMLElement {
  return h('span', { class: 'ui-role' });
}

export function updateRoleBadge(badge: HTMLElement, agent: Pick<AgentInfo, 'kind' | 'role' | 'background'>): void {
  setText(badge, agent.kind === 'main' ? tr("Main") : agent.role || tr("Subagent"));
  setVariant(badge, 'ui-role--', agent.kind);
  setTitle(badge, agent.kind === 'main' ? tr("Main agent") : tr("Subagent: {0}{1}", [agent.role, agent.background ? tr(" (in the background)") : '']));
}

/** Fine progress bar; `value` 0–1 . */
export function createProgress(label: string): HTMLElement {
  const bar = h('span', { class: 'ui-progress bb-r07-progress', role: 'progressbar', attrs: { 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 } });
  setStyleVar(bar, '--bb-r07-progress-time', `${componentMotion.progress}ms`);
  bar.append(h('span', { class: 'ui-progress__fill' }));
  return bar;
}

export function updateProgress(bar: HTMLElement, done: number, total: number, partial = 0): void {
  const progress = taskBarProgress(done, total, partial);
  setHidden(bar, progress.empty);
  setStyleVar(bar, '--p', `${progress.confirmed}%`);
  setStyleVar(bar, '--pp', `${progress.withInProgress}%`);
  setAttr(bar, 'aria-valuenow', String(progress.confirmed));
  setAttr(bar, 'aria-valuetext', tr("{0} of {1}", [progress.completed, progress.total]));
  bar.classList.toggle('is-complete', progress.complete);
}

/**
 * Line "icon + text" of activity, with reticence. It also has a stopwatch and a counter "×N" (hidden out of
 * waiting for shell), so that time is never cut by text reticence.
 */
const activityElements = new WeakMap<HTMLElement, {
  icon: HTMLElement; text: HTMLElement; time: HTMLElement; count: HTMLElement;
  seal?: HTMLCanvasElement; sealFor?: string;
}>();
/** A turn that finished this recently stamps its seal when the line shows it; older ones appear at rest. */
const DONE_STAMP_WINDOW_MS = 4000;

export function createActivityLine(): HTMLElement {
  const fields = {
    icon: h('span', { class: 'ui-activity__icon', attrs: { 'aria-hidden': 'true' } }),
    text: h('span', { class: 'ui-activity__text' }),
    time: h('span', { class: 'ui-activity__time', hidden: true }),
    count: h('span', { class: 'ui-activity__count', hidden: true }),
  };
  const node = h('span', { class: 'ui-activity' }, ...Object.values(fields));
  activityElements.set(node, fields);
  return node;
}

interface ActivityLineView {
  icon: string;
  /** Approved pixel icon; without one the recorded glyph stays as text. */
  art?: IconRef;
  text: string;
  title: string;
  error?: boolean;
  done?: { id: string; at: number };
  result?: 'ok' | 'fail' | null;
  shell?: { time: string; count: string };
}

function renderActivity(el: HTMLElement, view: ActivityLineView): void {
  const fields = activityElements.get(el)!;
  if (view.done) showDoneSeal(el, fields, view.done);
  else {
    if (fields.seal) { fields.seal.remove(); fields.seal = undefined; fields.sealFor = undefined; }
    el.classList.remove('is-done-stamp');
    if (view.art) {
      if (fields.icon.textContent) fields.icon.textContent = '';
      applyIcon(fields.icon, view.art);
    } else {
      clearIcon(fields.icon);
      setText(fields.icon, view.icon);
    }
  }
  setText(fields.text, view.text);
  setHidden(fields.time, !view.shell);
  setHidden(fields.count, !view.shell?.count);
  if (view.shell) {
    setText(fields.time, view.shell.time);
    setText(fields.count, view.shell.count);
  }
  el.classList.toggle('is-shell', Boolean(view.shell));
  el.classList.toggle('is-error', Boolean(view.error));
  el.classList.toggle('is-done', Boolean(view.done));
  el.classList.toggle('is-shell-ok', view.result === 'ok');
  el.classList.toggle('is-shell-fail', view.result === 'fail');
  setTitle(el, view.title);
}

function showDoneSeal(el: HTMLElement, fields: NonNullable<ReturnType<typeof activityElements.get>>, done: { id: string; at: number }): void {
  if (!fields.seal) {
    clearIcon(fields.icon);
    fields.icon.textContent = '';
    fields.seal = createDoneSeal();
    fields.icon.append(fields.seal);
  }
  if (fields.sealFor === done.id) return;
  fields.sealFor = done.id;
  if (Date.now() - done.at > DONE_STAMP_WINDOW_MS) return;
  const seal = fields.seal;
  el.classList.add('is-done-stamp');
  playDoneSeal(seal, () => { if (fields.seal === seal) el.classList.remove('is-done-stamp'); });
}

export function updateActivityLine(el: HTMLElement, activity: Activity | undefined, fallback = tr("No activity yet")): void {
  const text = activity?.text ?? fallback;
  // A finished turn stamps the approved seal, whatever glyph the source recorded; other glyphs map to the approved icons.
  const done = activity?.kind === 'done' && !activity.error ? { id: activity.id, at: activity.at } : undefined;
  renderActivity(el, {
    text, icon: activity?.icon ?? '·', art: activityIcon(activity?.icon ?? '·', activity?.kind), error: activity?.error, done,
    title: activity?.detail ? `${text}\n${activity.detail}` : text,
    result: shellDoneKind(activity),
  });
}

/** Same line for those waiting for a shell: "⏳ <label> · 12:31 × 2 ", with time running. */
export function updateShellActivityLine(el: HTMLElement, wait: ShellWait, now: number): void {
  const line = shellLine(wait, now);
  const { emoji, text } = shellStage(now - wait.since);
  const rows = [line.text];
  if (wait.main?.command && wait.main.command !== wait.main.label) rows.push(wait.main.command);
  rows.push(`${emoji} ${text}`);
  renderActivity(el, { icon: '⏳', art: SHELL_WAIT_ICON, text: line.label, title: rows.join('\n'), shell: line });
}

/** Product name as logo in pixels (text stays for screen readers). */
export function wordmark(cls = 'ui-brand__name'): HTMLElement {
  return h('span', { class: cls, text: 'BitBuddies' });
}
