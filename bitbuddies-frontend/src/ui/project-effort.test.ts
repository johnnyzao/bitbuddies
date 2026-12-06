import { describe, expect, it } from 'vitest';
import { supportedEfforts } from './project-effort';

describe('Project Center reasoning levels', () => {
  it('orders only the supported stops without conflating Max and Ultra', () => {
    expect(supportedEfforts({ model: 'Example', levels: ['ultra', 'medium', 'xhigh', 'medium'], default: 'medium' }))
      .toEqual(['medium', 'xhigh', 'ultra']);
    expect(supportedEfforts({ model: 'Example', levels: ['max'], default: 'max' })).toEqual(['max']);
  });
});
