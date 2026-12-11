import assert from 'node:assert/strict';
import test from 'node:test';
import { dotCoauthorTrailer } from './dot-coauthor.mjs';

const request = {
  requestId: 'dot_1234567890abcdef12345678',
  sessionId: 'thread-123',
  project: 'bitbuddies',
  dot: 'Salazar',
};

test('emits a stable local coauthor for a recorded thread', () => {
  const result = dotCoauthorTrailer([request], 'thread-123');
  assert.match(result, /^Co-authored-by: Salazar <dot-[0-9a-f]{16}@bitbuddies\.invalid>$/);
  assert.equal(dotCoauthorTrailer([request], 'thread-123'), result);
  assert.notEqual(dotCoauthorTrailer([{ ...request, dot: 'Outra Pessoa' }], 'thread-123'), result);
});

test('refuses missing, ambiguous or different sessions', () => {
  assert.equal(dotCoauthorTrailer([request], 'thread-456'), null);
  assert.equal(dotCoauthorTrailer([request, request], 'thread-123'), null);
  assert.equal(dotCoauthorTrailer([{ ...request, sessionId: null }], 'thread-123'), null);
  assert.equal(dotCoauthorTrailer([request], ''), null);
  assert.equal(dotCoauthorTrailer([{ ...request, requestId: 'unverified' }], 'thread-123'), null);
});

test('rejects names that can escape the trailer', () => {
  for (const dot of ['Salazar\nSigned-off-by: No', 'Salazar <fake@example.org>', 'Dot\u2028Other']) {
    assert.equal(dotCoauthorTrailer([{ ...request, dot }], 'thread-123'), null);
  }
});
