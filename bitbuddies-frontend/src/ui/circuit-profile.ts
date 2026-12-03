import portrait from '../../../identity/icones/office-profile.json';
import { tr } from '../../../shared/i18n';
import { hydrateCircuitAccountAppearance } from '../art/character/circuit-player';
import { requestCircuitAccount, type CircuitAccount } from './circuit-account';
import { h, iconButton, setText } from './dom';
import { ICONS, pixelIcon } from './icons';

type ProfileSprite = {
  frames: readonly (readonly string[])[];
  durations: readonly number[];
  colorsDay: Record<string, string>;
  colorsNight: Record<string, string>;
};

function profilePortrait(animate: boolean, sprite: ProfileSprite = portrait) {
  const view = h('span', { class: 'on-call-profile__portrait', attrs: { 'aria-hidden': 'true' } });
  const track = h('span', { class: 'on-call-profile__frames' });
  const palette = Object.fromEntries(Object.keys(sprite.colorsDay).map(key => [key, `var(--portrait-${key}, var(--portrait-day-${key}))`]));
  for (const [mode, colors] of [['day', sprite.colorsDay], ['night', sprite.colorsNight]] as const) {
    for (const [key, color] of Object.entries(colors)) view.style.setProperty(`--portrait-${mode}-${key}`, color);
  }
  const frames = animate ? sprite.frames : [sprite.frames[0]];
  track.innerHTML = frames.map(frame => pixelIcon(frame, palette, 'on-call-profile__frame')).join('');
  view.append(track);
  // The track follows the sprite's timings and keeps the configured pixel size in every theme.
  let movement: Animation | undefined;
  if (animate) {
    const duration = sprite.durations.reduce((total, ms) => total + ms, 0);
    let elapsed = 0;
    const keys = sprite.durations.map((ms, index) => {
      const frame = { offset: elapsed / duration, transform: `translateX(${-100 * index / frames.length}%)`, easing: 'steps(1, end)' };
      elapsed += ms;
      return frame;
    });
    keys.push({ ...keys[keys.length - 1], offset: 1 });
    movement = track.animate(keys, { duration, iterations: Infinity });
    movement.pause();
  }
  return { view, setPlaying(next: boolean) {
    if (!movement) return;
    if (next) { movement.currentTime = 0; movement.play(); }
    else movement.pause();
  } };
}

export function mountCircuitProfile(trigger: HTMLButtonElement, panel: HTMLElement, group: HTMLElement, entry: HTMLButtonElement, backButton: HTMLButtonElement, arrivedFromStreet: () => boolean, announce: (message: string) => void) {
  const profileLabel = tr("Profile menu");
  const toolsLabel = tr("More tools");
  const signOutLabel = tr("Sign out of the Circuit");
  const accountLabel = tr("Circuit account");
  const more = h('span', { class: 'on-call-profile__ellipsis', text: '···', attrs: { 'aria-hidden': 'true' } });
  const picture = profilePortrait(true);
  picture.view.hidden = true;
  trigger.replaceChildren(more, picture.view);
  const name = h('strong', { class: 'on-call-profile__name' });
  const heading = h('div', { class: 'on-call-profile__account', hidden: true }, profilePortrait(false).view,
    h('div', { class: 'on-call-profile__identity' }, name, h('small', { text: accountLabel })));
  panel.prepend(heading);
  let signedIn = false;
  let returning = false;
  let pending: Promise<void> | undefined;
  const opening = () => entry.hasAttribute('aria-busy') || backButton.hasAttribute('aria-busy');
  const signOut = iconButton(ICONS.circuitReturn, signOutLabel, async () => {
    if (signOut.disabled || !signedIn || opening()) return;
    signOut.disabled = backButton.disabled = true;
    await pending;
    if ((await requestCircuitAccount('logout'))?.state === 'signed_out') {
      try { sessionStorage.removeItem('bitbuddies:circuit:own-office'); } catch { /* Storage is optional. */ }
      // Reload the local office without an arrival flag or a parked Circuit avatar.
      location.replace('/');
      return;
    }
    signOut.disabled = backButton.disabled = false;
    announce(tr("Could not sign out of the Circuit. Try again."));
    if (trigger.getAttribute('aria-expanded') === 'true') signOut.focus({ preventScroll: true });
  }, 'on-call-tool on-call-profile__sign-out');
  signOut.hidden = true;
  signOut.dataset.manualControlFeedback = '';
  signOut.append(h('span', { class: 'on-call-tool__label', text: signOutLabel, attrs: { 'aria-hidden': 'true' } }));
  group.append(signOut);

  function apply(account: CircuitAccount): void {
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

  return { refresh, get pending() { return pending; }, get returning() { return returning; } };
}
