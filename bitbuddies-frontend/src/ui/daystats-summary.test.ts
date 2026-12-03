import { describe, expect, it } from 'vitest';
import { metricSequence } from './daystats-summary';

describe('day report highlights', () => {
  it('keeps independent session, request, token and cost measures in their visible order', () => {
    const metrics = metricSequence({
      waiting:'2 min', waitingMs:120_000, longest:'', wall:'', waits:'1 wait', working:'3 min',
      sessions:'5', subagents:'2 subagents', tokens:'16 k', tokensDetail:'12 k in · 4 k out',
      cost:'—', costHint:"Codex doesn't record cost, only tokens", prompts:'7', activity:'4 tools',
    });
    expect(metrics.map(metric=>[metric.key,metric.amount])).toEqual([
      ['working','3 min'],['sessions','5'],['requests','7'],['tokens','16 k'],['cost','—'],
    ]);
    expect(metrics.find(metric=>metric.key==='working')?.marker).toBe('working');
    expect(metrics.find(metric=>metric.key==='cost')?.tooltip).toBe("Codex doesn't record cost, only tokens");
  });
});
