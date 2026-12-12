import { tr } from '../../../shared/i18n';
import type { IntelligenceRun } from '../../../shared/intelligence';
import type { TerminalEntry } from '../../../shared/types';

/** Public messages belong to the table across all its leader sessions. */
export function intelligenceTranscript(run: IntelligenceRun): TerminalEntry[] {
  return run.events.filter(event => event.kind !== 'team' && (event.to === null || event.from === null)).map(event => {
    const id = run.id + ':' + event.id;
    const at = event.at;
    if (event.kind === 'error') {
      return { kind: 'system', id, at, level: 'error', text: tr('The engine could not confirm the session or message.') };
    }
    return { kind: event.from === null ? 'user' : 'assistant', id, at, text: event.text || tr('Image attachment') };
  });
}
