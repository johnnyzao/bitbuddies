import { expect, it } from 'vitest';
import { prettyModel } from './format';

it.each([
  [undefined, '—'],
  ['', '—'],
  ['gpt-5.3-codex-mini', 'GPT-5.3 Codex Mini'],
  ['GPT-6A-TEST2', 'GPT-6A Test2'],
  ['gpt-5--codex', 'gpt-5--codex'],
  ['gpt-5.0.1', 'gpt-5.0.1'],
  ['claude-3-5-sonnet-20241022', 'Sonnet 3.5'],
  ['claude-sonnet-4-5-20250929', 'Sonnet 4.5'],
  ['vendor/claude-opus-4-20250514', 'Opus 4'],
  ['claude-haiku-20250514', 'Haiku'],
  ['claude-3-sonnet-5', 'Sonnet 3'],
  ['claude-123-x plus claude-OPUS-4-preview', 'Opus 4'],
  ['claude-opus-4a-9', 'Opus 4'],
  ['custom/internal-model', 'custom/internal-model'],
] as const)('presents the identifier %s without renaming unknown models', (id, label) => {
  expect(prettyModel(id)).toBe(label);
});
