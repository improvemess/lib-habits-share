import { describe, expect, test } from 'vitest';
import { ShareSnapshotMapper } from './share-sync.mapper.js';
import { ShareSyncError } from './share-sync.errors.js';
import { mockShareSnapshot } from './share-sync.mocks.js';

describe('ShareSnapshotMapper', () => {
  test('maps a valid response', () => {
    expect(ShareSnapshotMapper.fromApiResponse(mockShareSnapshot)).toEqual(mockShareSnapshot);
  });

  test('maps a null meta to undefined (ended share)', () => {
    const ended = { status: 'ended', revision: 9, meta: null, entries: [] };

    expect(ShareSnapshotMapper.fromApiResponse(ended)).toEqual({
      status: 'ended',
      revision: 9,
      meta: undefined,
      entries: [],
    });
  });

  test.each([null, 'not-an-object', 42])('rejects a non-object response (%s)', (raw) => {
    expect(() => ShareSnapshotMapper.fromApiResponse(raw)).toThrow(ShareSyncError);
  });

  test('rejects an unknown status', () => {
    const raw = { ...mockShareSnapshot, status: 'archived' };

    expect(() => ShareSnapshotMapper.fromApiResponse(raw)).toThrow(/status/);
  });

  test('rejects a missing revision', () => {
    const raw = { status: 'active', meta: null, entries: [] };

    expect(() => ShareSnapshotMapper.fromApiResponse(raw)).toThrow(/revision/);
  });

  test('rejects a non-string, non-null meta', () => {
    const raw = { status: 'active', revision: 1, meta: 42, entries: [] };

    expect(() => ShareSnapshotMapper.fromApiResponse(raw)).toThrow(/meta/);
  });

  test('rejects a missing entries array', () => {
    const raw = { status: 'active', revision: 1, meta: null };

    expect(() => ShareSnapshotMapper.fromApiResponse(raw)).toThrow(/entries/);
  });

  test.each([null, 'not-an-object', { date: '2026-11-24' }])(
    'rejects an invalid entry (%s)',
    (entry) => {
      const raw = { status: 'active', revision: 1, meta: null, entries: [entry] };

      expect(() => ShareSnapshotMapper.fromApiResponse(raw)).toThrow(ShareSyncError);
    },
  );
});
