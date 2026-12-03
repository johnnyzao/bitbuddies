import { describe, expect, it } from 'vitest';
import { describeMessage, MESSAGE_TOOL } from './messages';

describe('office delivery receipts', () => {
  it('does not disclose credentials in a visible receipt', () => {
    const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    const delivered = describeMessage('Please use the token ' + secret + ' for the test.');
    expect(delivered).toMatchObject({ tool: MESSAGE_TOOL, text: 'Message via BitBuddies', kind: 'communicate' });
    expect(delivered.detail).not.toContain(secret);
  });

  it('limits the display without changing or implying the content was read', () => {
    const receipt = describeMessage('Reading notes! '.repeat(60));
    expect(receipt.detail?.length).toBe(300);
    expect(receipt.detail?.endsWith('…')).toBe(true);
    expect(describeMessage('   ')).not.toHaveProperty('detail');
  });
});
