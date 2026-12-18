import { describe, expect, test } from 'bun:test';
import { resolveInviteBatch, snapshotInvites } from '../src/services/inviteTracker.js';

const inv = (code, uses, inviterId = '111111111111111111') => ({ code, uses, inviterId, inviterTag: `user-${inviterId}`, channelId: '222222222222222222' });

describe('snapshotInvites', () => {
  test('mapuje kolekcję zaproszeń', () => {
    const map = new Map([['abc', { code: 'abc', uses: 3, inviter: { id: '111111111111111111', username: 'user-1' }, channelId: '222222222222222222' }]]);
    const snap = snapshotInvites(map);
    expect(snap.abc.uses).toBe(3);
    expect(snap.abc.inviterId).toBe('111111111111111111');
  });
});

describe('resolveInviteBatch', () => {
  test('jeden kod z przyrostem przypisuje wszystkich', () => {
    const res = resolveInviteBatch({
      before: { abc: inv('abc', 1) },
      after: { abc: inv('abc', 3) },
      joins: [{ userId: 'u1' }, { userId: 'u2' }],
    });
    expect(res.assignments).toHaveLength(2);
    expect(res.assignments.every((a) => a.inviteCode === 'abc' && a.inviterId === '111111111111111111' && a.source === 'invite')).toBe(true);
  });

  test('kilka kodów z przyrostem oznacza wszystkich jako nieznanych', () => {
    const res = resolveInviteBatch({
      before: { abc: inv('abc', 1), def: inv('def', 2, '333333333333333333') },
      after: { abc: inv('abc', 2), def: inv('def', 3, '333333333333333333') },
      joins: [{ userId: 'u1' }, { userId: 'u2' }],
    });
    expect(res.assignments.every((a) => a.source === 'unknown' && a.inviterId === null && a.isUnknown === 1)).toBe(true);
    expect(res.assignments[0].reason).toBe('multiple_invite_deltas');
  });

  test('przyrost tylko linku vanity daje źródło vanity bez zapraszającego', () => {
    const res = resolveInviteBatch({
      before: { abc: inv('abc', 1) },
      after: { abc: inv('abc', 1) },
      joins: [{ userId: 'u1' }],
      vanityBefore: 10,
      vanityAfter: 11,
      vanityCode: 'californiarecords',
    });
    expect(res.assignments[0].source).toBe('vanity');
    expect(res.assignments[0].inviterId).toBeNull();
    expect(res.assignments[0].inviteCode).toBe('californiarecords');
  });

  test('brak przyrostu lub za mały przyrost daje nieznane', () => {
    const none = resolveInviteBatch({ before: { abc: inv('abc', 1) }, after: { abc: inv('abc', 1) }, joins: [{ userId: 'u1' }] });
    expect(none.assignments[0].source).toBe('unknown');
    const small = resolveInviteBatch({ before: { abc: inv('abc', 1) }, after: { abc: inv('abc', 2) }, joins: [{ userId: 'u1' }, { userId: 'u2' }] });
    expect(small.assignments.every((a) => a.source === 'unknown')).toBe(true);
    expect(small.assignments[0].reason).toBe('delta_smaller_than_joins');
  });

  test('zaproszenie bez twórcy nie jest przypisywane do osoby', () => {
    const res = resolveInviteBatch({
      before: {},
      after: { xyz: { code: 'xyz', uses: 1, inviterId: null, inviterTag: '' } },
      joins: [{ userId: 'u1' }],
    });
    expect(res.assignments[0].source).toBe('unknown');
    expect(res.assignments[0].inviterId).toBeNull();
  });

  test('równoczesny przyrost zaproszenia i vanity jest niejednoznaczny', () => {
    const res = resolveInviteBatch({
      before: { abc: inv('abc', 1) },
      after: { abc: inv('abc', 2) },
      joins: [{ userId: 'u1' }],
      vanityBefore: 5,
      vanityAfter: 6,
      vanityCode: 'vanity',
    });
    expect(res.assignments[0].source).toBe('unknown');
    expect(res.assignments[0].reason).toBe('invite_and_vanity_delta');
  });
});
