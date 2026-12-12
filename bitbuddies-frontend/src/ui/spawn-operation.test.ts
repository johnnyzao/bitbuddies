import { describe, expect, it, vi } from 'vitest';
import { SpawnOperation, type HostLaunchReply } from './spawn-operation';

const draft = { folder: '/project', prompt: 'Prepare notes', files: [] as File[] };
const sample = (name: string) => new File(['notes'], name, { type: 'text/plain' });
const accepted: HostLaunchReply = { id: 'opaque', status: 'opened', how: 'cli' };

function setup() {
  let now = 0;
  const channel = {
    clock: () => now,
    pause: vi.fn(async ms => { now += ms; }),
    canStart: vi.fn(() => true),
    upload: vi.fn(async (file: File) => 'ref-' + file.name),
    open: vi.fn<() => Promise<HostLaunchReply>>().mockResolvedValue({ id: 'opaque', status: 'queued' }),
    status: vi.fn<() => Promise<HostLaunchReply>>().mockResolvedValue(accepted),
  };
  return { channel, op: new SpawnOperation(channel) };
}

describe('host launch workflow', () => {
  it('uploads in draft order, submits only known attachment IDs and observes the host once per tick', async () => {
    const { channel, op } = setup();
    const progress = vi.fn();
    channel.status.mockResolvedValueOnce({ id: 'opaque', status: 'sent' });
    channel.status.mockResolvedValueOnce({ id: 'opaque', status: 'uncertain' });
    const files = [sample('a.txt'), sample('b.txt')];
    const request = op.begin({ ...draft, files }, progress);
    expect(op.busy).toBe(true);
    expect(op.begin(draft, progress)).toBeUndefined();
    expect(await request).toEqual(accepted);
    expect(channel.upload.mock.calls.flat()).toEqual(files);
    expect(channel.open).toHaveBeenCalledExactlyOnceWith('/project', 'Prepare notes', ['ref-a.txt', 'ref-b.txt']);
    expect(channel.status.mock.calls).toEqual([['opaque'], ['opaque'], ['opaque']]);
    expect(channel.pause.mock.calls).toEqual([[700], [700], [700]]);
    expect(progress.mock.calls.flat()).toEqual([{phase:'upload',done:1,total:2},{phase:'upload',done:2,total:2},{phase:'start'}]);
    expect(op.busy).toBe(false);
  });

  it('does not open a session when an attachment upload fails or authorization is revoked', async () => {
    const { channel, op } = setup();
    channel.upload.mockRejectedValueOnce(new Error('not available'));
    const files = [sample('a.txt'), sample('b.txt')];
    await expect(op.begin({ ...draft, files }, () => {})).rejects.toThrow('not available');
    expect(channel.open).not.toHaveBeenCalled();
    channel.upload.mockImplementationOnce(async () => {
      channel.canStart.mockReturnValue(false);
      return 'last upload';
    });
    await expect(op.begin({ ...draft, files }, () => {})).rejects.toThrow('Starting new agents is disabled.');
    expect(channel.upload).toHaveBeenCalledTimes(2);
    expect(channel.open).not.toHaveBeenCalled();
    expect(op.begin(draft, vi.fn())).toBeUndefined();
  });

  it('returns a pending response when the observation window closes without claiming success', async () => {
    const { channel, op } = setup();
    channel.status.mockResolvedValue({ id: 'opaque', status: 'sent' });
    expect(await op.begin(draft, vi.fn())).toEqual({ id: 'opaque', status: 'sent' });
    expect(channel.status).toHaveBeenCalledTimes(129);
    expect(op.busy).toBe(false);
  });
});
