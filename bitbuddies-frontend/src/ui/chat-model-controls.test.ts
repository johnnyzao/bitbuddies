import { describe, expect, it } from 'vitest';
import { resolveChatOptions, type ChatModelCatalog } from './chat-model-controls';

const catalog: ChatModelCatalog = {
  model: 'Sol', default: 'high',
  models: [
    { id: 'sol', label: 'Sol', levels: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
    { id: 'sonnet', label: 'Sonnet', levels: ['high', 'adaptive'] },
    { id: 'orchestrator', label: 'Orchestrator', levels: [] },
  ],
};

describe('chat model and effort settings', () => {
  it('displays the inherited level without sending an override', () => {
    expect(resolveChatOptions(catalog, {})).toMatchObject({ fallback: 'high', settings: undefined });
    expect(resolveChatOptions(catalog, { effort: 'ultra' }).settings).toEqual({ model: 'sol', effort: 'ultra' });
  });

  it('keeps the engine’s advertised order and accepts new level IDs without inventing levels', () => {
    const result = resolveChatOptions(catalog, { model: 'sonnet', effort: 'adaptive' });
    expect(result.model?.levels).toEqual(['high', 'adaptive']);
    expect(result.settings).toEqual({ model: 'sonnet', effort: 'adaptive' });
    expect(resolveChatOptions(catalog, { model: 'sonnet', effort: 'max' }).settings).toEqual({ model: 'sonnet', effort: undefined });
    expect(resolveChatOptions(catalog, { model: 'orchestrator' }).model?.levels).toEqual([]);
  });

  it('prefers a known session model without assigning it another model’s default', () => {
    expect(resolveChatOptions(catalog, {}, 'sonnet')).toMatchObject({ model: { id: 'sonnet' }, fallback: undefined, settings: undefined });
    expect(resolveChatOptions({ models: catalog.models }, {}).model).toBeUndefined();
  });
});
