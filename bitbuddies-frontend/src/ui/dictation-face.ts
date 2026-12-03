import { tr } from '../../../shared/i18n';

export type DictationPhase = 'idle' | 'opening' | 'recording' | 'working';

export function dictationFace(phase: DictationPhase, compact: boolean, clock = '0:00') {
  switch (phase) {
    case 'recording':
      return { label: tr("Stop dictation"), text: compact ? clock : tr("Stop {0}", [clock]), control: 'stop' } as const;
    case 'working':
      return { label: tr("Transcribing"), text: compact ? '…' : tr("Transcribing…"), control: 'busy' } as const;
    case 'opening':
      return { label: tr("Dictate"), text: compact ? '' : tr("Dictate"), control: 'busy' } as const;
    case 'idle':
      return { label: tr("Dictate"), text: compact ? '' : tr("Dictate"), control: 'start' } as const;
  }
}
