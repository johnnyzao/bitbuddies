import { tr } from '../../../shared/i18n';
import type { Appearance } from '../art/api';
import {
  getCircuitPlayerAppearance,
  hydrateCircuitAccountAppearance,
  subscribeCircuitPlayerAppearance,
} from '../art/character/circuit-player';
import { drawProfilePortraitFrame, PROFILE_PORTRAIT_SEQUENCE } from '../art/office-portraits';
import { access, remoteLogout } from '../net/access';
import { requestCircuitAccount, type CircuitAccount } from './circuit-account';
import { h, iconButton, setText } from './dom';
import { ICONS } from './icons';

const PORTRAIT_SIZE = 32;

function profilePortrait(animate: boolean, initialAppearance: Appearance) {
  const view = h('span', { class: 'on-call-profile__portrait', attrs: { 'aria-hidden': 'true' } });
  const track = h('span', { class: 'on-call-profile__frames' });
  const count = animate ? PROFILE_PORTRAIT_SEQUENCE.length : 1;
  const canvases: HTMLCanvasElement[] = [];
  for (let index = 0; index < count; index++) {
    const canvas = document.createElement('canvas');
    canvas.className = 'on-call-profile__frame';
    canvas.width = PORTRAIT_SIZE;
    canvas.height = PORTRAIT_SIZE;
    canvases.push(canvas);
    track.append(canvas);
  }
  view.append(track);

  function render(appearance: Appearance): void {
    for (let index = 0; index < canvases.length; index++) {
      drawProfilePortraitFrame(canvases[index], appearance, index);
    }
  }
  render(initialAppearance);

  // The track follows the portrait's 4-frame idle/glance/blink/smile timings at crisp 2x integer pixel scale.
  let movement: Animation | undefined;
  if (animate && typeof track.animate === 'function') {
    const duration = PROFILE_PORTRAIT_SEQUENCE.reduce((total, step) => total + step.duration, 0);
    let elapsed = 0;
    const keys = PROFILE_PORTRAIT_SEQUENCE.map((step, index) => {
      const frame = { offset: elapsed / duration, transform: `translateX(${-100 * index / count}%)`, easing: 'steps(1, end)' };
      elapsed += step.duration;
      return frame;
    });
    keys.push({ ...keys[keys.length - 1], offset: 1 });
    movement = track.animate(keys, { duration, iterations: Infinity });
    movement.pause();
  }
  return {
    view,
    render,
    dispose: () => movement?.cancel(),
    setPlaying(next: boolean) {
      if (!movement) return;
      if (next) { movement.currentTime = 0; movement.play(); }
      else movement.pause();
    },
  };
}

export function mountCircuitProfile(trigger: HTMLButtonElement, panel: HTMLElement, group: HTMLElement, entry: HTMLButtonElement, backButton: HTMLButtonElement, arrivedFromStreet: () => boolean, announce: (message: string) => void) {
  const profileLabel = tr("Profile menu");
  const toolsLabel = tr("More tools");
  const signOutLabel = () => access().remote ? tr("Sign out of this device") : tr("Sign out of the Circuit");
  const accountLabel = tr("Circuit account");
  const more = h('span', { class: 'on-call-profile__ellipsis', text: '···', attrs: { 'aria-hidden': 'true' } });
  const initialAppearance = getCircuitPlayerAppearance();
  const picture = profilePortrait(true, initialAppearance);
  picture.view.hidden = true;
  trigger.replaceChildren(more, picture.view);
  const name = h('strong', { class: 'on-call-profile__name' });
  const headerPortrait = profilePortrait(false, initialAppearance);
  const heading = h('div', { class: 'on-call-profile__account', hidden: true }, headerPortrait.view,
    h('div', { class: 'on-call-profile__identity' }, name, h('small', { text: accountLabel })));
  panel.prepend(heading);
  const unsubscribeAppearance = subscribeCircuitPlayerAppearance((appearance) => {
    picture.render(appearance);
    headerPortrait.render(appearance);
  });
  let signedIn = false;
  let returning = false;
  let pending: Promise<void> | undefined;
  const opening = () => entry.hasAttribute('aria-busy') || backButton.hasAttribute('aria-busy');
  const signOut = iconButton(ICONS.circuitReturn, signOutLabel(), async () => {
    if (signOut.disabled || !signedIn || opening()) return;
    signOut.disabled = backButton.disabled = true;
    await pending;
    const remote = access().remote;
    if (remote ? await remoteLogout() : (await requestCircuitAccount('logout'))?.state === 'signed_out') {
      try { sessionStorage.removeItem('bitbuddies:circuit:own-office'); } catch { /* Storage is optional. */ }
      // Reload the local office without an arrival flag or a parked Circuit avatar.
      if (!remote) location.replace('/');
      return;
    }
    signOut.disabled = backButton.disabled = false;
    announce(tr("Could not sign out of the Circuit. Try again."));
    if (trigger.getAttribute('aria-expanded') === 'true') signOut.focus({ preventScroll: true });
  }, 'on-call-tool on-call-profile__sign-out');
  signOut.hidden = true;
  signOut.dataset.manualControlFeedback = '';
  const signOutText = h('span', { class: 'on-call-tool__label', text: signOutLabel(), attrs: { 'aria-hidden': 'true' } });
  signOut.append(signOutText);
  group.append(signOut);

  function apply(account: CircuitAccount): void {
    const label = signOutLabel();
    signOut.setAttribute('aria-label', label);
    signOut.title = label;
    setText(signOutText, label);
    const next = account.state === 'signed_in';
    if (account.state === 'signed_in') {
      hydrateCircuitAccountAppearance(account);
    }
    const playerName = account.state === 'signed_in' ? account.name : undefined;
    setText(name, playerName ?? '');
    name.hidden = !playerName;
    if (next !== signedIn) {
      if (!next && document.activeElement === signOut) trigger.focus({ preventScroll: true });
      signedIn = next;
      trigger.classList.toggle('on-call-menu__trigger--profile', next);
      trigger.setAttribute('aria-label', next ? profileLabel : toolsLabel);
      more.hidden = next;
      picture.view.hidden = !next;
      picture.setPlaying(next);
      heading.hidden = signOut.hidden = !next;
    }
    const back = next || (account.state === 'test_credential' && arrivedFromStreet());
    if (back === returning) return;
    returning = back;
    if ((back && document.activeElement === entry) || (!back && document.activeElement === backButton)) {
      trigger.focus({ preventScroll: true });
    }
    entry.hidden = back;
    backButton.hidden = !back;
  }

  function refresh(): void {
    if (pending || signOut.disabled || opening()) return;
    pending = requestCircuitAccount('status').then(account => { if (account) apply(account); })
      .finally(() => { pending = undefined; });
  }

  return { refresh, dispose: unsubscribeAppearance, get pending() { return pending; }, get returning() { return returning; } };
}

/** Render the visitor's own Circuit identity without loading any office account data. */
export function mountVisitorProfile(trigger: HTMLButtonElement, panel: HTMLElement, visitorName: () => string, signal?: AbortSignal) {
  const appearance = getCircuitPlayerAppearance();
  const picture = profilePortrait(true, appearance);
  const header = profilePortrait(false, appearance);
  const name = h('strong', { class: 'on-call-profile__name' });
  trigger.classList.add('on-call-menu__trigger--profile');
  trigger.setAttribute('aria-label', tr("Profile menu"));
  trigger.replaceChildren(picture.view);
  picture.setPlaying(true);
  panel.prepend(h('div', { class: 'on-call-profile__account' }, header.view,
    h('div', { class: 'on-call-profile__identity' }, name, h('small', { text: tr("Circuit account") }))));
  const unsubscribe = subscribeCircuitPlayerAppearance(next => { picture.render(next); header.render(next); });
  signal?.addEventListener('abort', () => { unsubscribe(); picture.dispose(); }, { once: true });
  return () => setText(name, visitorName() || tr("Visitor"));
}
