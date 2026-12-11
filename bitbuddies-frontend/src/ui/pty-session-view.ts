import { tr } from '../../../shared/i18n';
import type { AgentInfo, PtyInfo } from '../../../shared/types';
import { h, setHidden, setText } from './dom';
import { ICONS } from './icons';
import type { UiContext } from './context';
import { createAccountMark, updateAccountMark } from './widgets';

type Feed =
  | { kind: 'interactive'; pty: PtyInfo; agent?: AgentInfo; antigravityAvailable: boolean }
  | { kind: 'external'; agent?: AgentInfo; project?: string };

export function ptySessionView(feed: Feed) {
  const { agent } = feed;
  if (feed.kind === 'external') {
    return {
      label: agent?.name ?? tr('Agent'),
      room: feed.project ?? '',
      account: agent?.account,
      phase: agent ? tr('in another terminal') : tr('left the office'),
      away: { title: agent?.title ?? '' },
      actions: { agent: agent ?? null, antigravity: null, takeover: true },
      tab: agent?.id ?? null,
    };
  }
  const { pty, antigravityAvailable } = feed;
  const hostTerminal = pty.provider === 'antigravity';
  const unavailable = pty.exitedAt !== undefined || ((hostTerminal || pty.provider === 'claude') && !antigravityAvailable);
  let phase = '';
  if (unavailable) phase = tr('ended');
  else if (pty.provider === 'claude') phase = tr('attached');
  else if (!agent && !hostTerminal) phase = pty.resumed ? tr('resuming…') : tr('starting…');
  return {
    label: agent?.name ?? (hostTerminal ? 'Antigravity' : 'Claude Code'),
    room: agent?.title ?? pty.cwd,
    account: pty.account,
    phase,
    away: null,
    actions: {
      agent: unavailable ? null : agent ?? null,
      antigravity: !unavailable && hostTerminal ? pty.id : null,
      takeover: false,
    },
    tab: agent?.id ?? null,
  };
}

export function mountPtySessionSurface() {
  const icon = h('span', { class: 'ui-term__icon', attrs: { 'aria-hidden': 'true' } });
  icon.innerHTML = ICONS.terminal;
  const badge = createAccountMark('sm');
  const person = h('strong', { class: 'ui-term__name' });
  const project = h('span', { class: 'ui-term__room' });
  const phase = h('span', { class: 'ui-pty__state', role: 'status' });
  const heading = h('div', { class: 'ui-term__who' }, badge, person, project);
  const title = h('p', { class: 'ui-pty__away-title' });
  const away = h('div', { class: 'ui-pty__away', hidden: true },
    h('strong', { class: 'ui-pty__away-heading', text: tr('This session is open in another terminal') }), title,
    h('p', { class: 'ui-muted ui-pty__away-message', text: tr("Use Take over here in the toolbar to stop the other terminal and resume this conversation with input enabled.") }));
  const screen = h('div', { class: 'ui-pty__body' });

  return {
    tray: [
      icon,
      h('span', { class: 'ui-term__kind', text: tr('terminal') }),
      heading,
      phase,
      h('span', { class: 'ui-pty__live', text: tr('interactive') }),
    ],
    screen, away,
    update(root: HTMLElement, view: ReturnType<typeof ptySessionView>, lookupAccount: UiContext['account']) {
      setText(person, view.label);
      setText(project, view.room);
      setText(phase, view.phase);
      if (view.account !== undefined) updateAccountMark(badge, lookupAccount(view.account), view.account);
      if (view.away) {
        setText(title, view.away.title);
        setHidden(title, !view.away.title);
      }
      const external = view.away !== null;
      root.classList.toggle('is-away', external);
      setHidden(screen, external);
      setHidden(away, !external);
    },
  };
}
