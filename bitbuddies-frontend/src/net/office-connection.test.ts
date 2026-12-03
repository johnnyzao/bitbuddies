import { describe, expect, it, vi } from 'vitest';
import { connectOffice, type OfficeConnection } from './office-connection';

const harness = (mock = false) => {
  let emit: Parameters<OfficeConnection['on']>[1] = vi.fn();
  const office: OfficeConnection = {
    mock, connect: vi.fn(), on: (_name, listener) => { emit = listener; return vi.fn(); },
  };
  return { office, emit: (state: Parameters<typeof emit>[0]) => emit(state) };
};

describe('office transport startup', () => {
  it('starts demo without touching a policy endpoint', async () => {
    const { office } = harness(true);
    const policy = vi.fn();
    await connectOffice(office, policy);
    expect(office.connect).toHaveBeenCalledOnce();
    expect(policy).not.toHaveBeenCalled();
  });

  it('opens after access loads and serializes later checks across a reconnect', async () => {
    const { office, emit } = harness();
    const replies: (() => void)[] = [];
    const policy = vi.fn(() => new Promise<void>(resolve => replies.push(resolve)));
    const start = connectOffice(office, policy);
    expect(office.connect).not.toHaveBeenCalled();
    replies[0]();
    await start;
    expect(office.connect).toHaveBeenCalledOnce();
    emit('closed');
    emit('open');
    expect(policy).toHaveBeenCalledOnce();
    emit('closed');
    emit('connecting');
    emit('open');
    expect(policy).toHaveBeenCalledTimes(2);
    replies[1]();
    await Promise.resolve();
    expect(policy).toHaveBeenCalledTimes(3);
    replies[2]();
  });

  it('can still start after a policy fetch fails', async () => {
    const { office } = harness();
    await connectOffice(office, vi.fn().mockRejectedValue(new Error('offline')));
    expect(office.connect).toHaveBeenCalledOnce();
  });
});
