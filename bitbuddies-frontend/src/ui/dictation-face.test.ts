import { expect, it } from 'vitest';
import { dictationFace } from './dictation-face';

it('only enables stopping while recording, with a clock for compact controls', () => {
  expect(dictationFace('idle', true)).toEqual({ control: 'start', label: 'Dictate', text: '' });
  expect(dictationFace('opening', true).control).toBe('busy');
  expect(dictationFace('recording', true, '1:08')).toEqual({ control: 'stop', label: 'Stop dictation', text: '1:08' });
  expect(dictationFace('recording', false, '1:08').text).toBe('Stop 1:08');
  expect(dictationFace('working', false)).toEqual({ control: 'busy', label: 'Transcribing', text: 'Transcribing…' });
});
