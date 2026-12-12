import { tr } from '../../../shared/i18n';
import type { OfficeStore } from '../net/store';
import { emptyOffice, type ConnectionNotice, startupPhase } from './office-availability';
import { emptyOfficeHint } from './provider';

type OfficeReading = Pick<OfficeStore, 'connection' | 'replaying' | 'snapshot' | 'mock'>;

export function emptyOverlayReading(reading: OfficeReading) {
  if (!reading.snapshot || !emptyOffice(reading)) return null;
  if (reading.mock) return { hint: tr('There are no simulated agents. Restart the demo to try a decision.'), linkToDemo: false };
  const { accounts, meta } = reading.snapshot;
  const sources = meta?.sources ?? [];
  const hint = sources.length && !sources.some(source => source.ok)
    ? tr('Connected, but no session folder is readable. Check the engine profile and host connection.')
    : !accounts.length ? tr('Connected. Start a chat in a project folder with an installed engine, or check your engine profile.')
    : emptyOfficeHint(accounts);
  return { hint, linkToDemo: true };
}

export function splashReading(reading: Pick<OfficeReading, 'connection' | 'snapshot'>, elapsed: number) {
  const phase = startupPhase(Boolean(reading.snapshot), reading.connection, elapsed);
  switch (phase) {
    case 'ready': return { finished: true, warning: false, text: tr("Connected") };
    case 'connecting': return { finished: false, warning: false, text: tr("Connecting to the office…") };
    case 'retrying': return { finished: false, warning: true, text: tr("Couldn't connect to the BitBuddies server. Retrying…") };
    case 'unreachable': return {
      finished: false, warning: true,
      text: tr("The BitBuddies server isn't responding. Check that it's running (npm run dev or npm start); we'll keep trying."),
    };
  }
}

export function offlineCopy({ cachedOffice, retryIn }: Extract<ConnectionNotice, { kind: 'warning' }>) {
  const explanation = cachedOffice
    ? tr("BitBuddies has been disconnected for a while. The office shows the last known state.")
    : tr("The BitBuddies server isn't responding. Check that it's running (npm run dev or npm start).");
  return { explanation, action: retryIn === null ? tr(" Trying to reconnect…") : tr(" Retrying in {0} s.", [retryIn]) };
}
