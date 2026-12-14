import { describe, expect, it, vi } from 'vitest';
import { DecryptionFailedError } from '../crypto/index.js';
import { ShareAccessError, ShareNotFoundError } from '../share-sync/index.js';
import { mockHabitJoint } from '../habit-payload/habit-payload.mocks.js';
import type { HabitSummary, HabitSummaryService } from '../habit-summary/index.js';
import type { ShareCredentials, SharedHabit, ShareReaderService } from '../share-reader/index.js';
import { InvalidDateRangeError } from './habit-overview.errors.js';
import { HabitOverviewService } from './habit-overview.service.js';
import type { ShareConfig } from './habit-overview.types.js';

const share: ShareConfig = {
  shareId: 'share-1',
  label: 'Anna',
  serverBaseUrl: 'https://example.com',
  readerToken: 'rt_abc',
  key: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8',
};

const sharedHabit: SharedHabit = {
  status: 'active',
  revision: 3,
  metadata: {
    name: 'Running',
    description: '',
    category: '',
    color: 1,
    frequencyNumerator: 1,
    frequencyDenominator: 1,
    frequencyUnit: undefined,
    intervalMode: 0,
    type: 'YES_NO',
    kind: 'YES_NO',
    unit: '',
    target: undefined,
    targetType: undefined,
    targetUpper: undefined,
    historyStart: '2026-01-01',
    negativeSince: undefined,
    calendarPeriod: false,
    countDays: true,
    recordOnly: false,
    pauses: [],
  },
  entries: [
    {
      state: 'YES',
      value: undefined,
      date: '2026-12-01',
      updatedAt: '2026-12-01T00:00:00Z',
      deviceId: 'd1',
    },
  ],
};

const summary: HabitSummary = {
  currentStatus: 'YES',
  lastCheckInDate: '2026-12-01',
  currentStreakDays: 1,
  completionRateLast30Days: 1 / 30,
};

function makeReader(
  readShareOrFail: (c: ShareCredentials, s?: number) => Promise<SharedHabit>,
): ShareReaderService {
  return { readShareOrFail } as unknown as ShareReaderService;
}

function makeSummarizer(): HabitSummaryService {
  return { summarize: vi.fn().mockReturnValue(summary) } as unknown as HabitSummaryService;
}

describe('HabitOverviewService.listShares', () => {
  it('describes a share successfully read', async () => {
    const reader = makeReader(() => Promise.resolve(sharedHabit));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([share]);

    expect(habits).toEqual([
      {
        shareId: 'share-1',
        label: 'Anna',
        status: 'active',
        name: 'Running',
        type: 'YES_NO',
        kind: 'YES_NO',
        color: 1,
        unit: '',
        historyStart: '2026-01-01',
        currentStatus: 'YES',
        lastCheckInDate: '2026-12-01',
        currentStreakDays: 1,
        completionRateLast30Days: 1 / 30,
        error: undefined,
      },
    ]);
  });

  it('reports a failed share without failing the whole list', async () => {
    const reader = makeReader(() => Promise.reject(new Error('boom')));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([share]);

    expect(habits).toHaveLength(1);
    expect(habits[0]).toMatchObject({ shareId: 'share-1', status: 'error', error: 'boom' });
  });

  it('reports an unknown error message when a thrown value is not an Error', async () => {
    const reader = {
      readShareOrFail: () => Promise.reject('nope'),
    } as unknown as ShareReaderService;
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([share]);

    expect(habits[0]).toMatchObject({ status: 'error', error: 'Unknown error' });
  });

  it('describes a share with no metadata (ended share) as undefined fields', async () => {
    const ended: SharedHabit = { ...sharedHabit, status: 'ended', metadata: undefined };
    const reader = makeReader(() => Promise.resolve(ended));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([share]);

    expect(habits[0]).toMatchObject({ status: 'ended', name: undefined, type: undefined });
  });
});

describe('HabitOverviewService.listShares error reasons', () => {
  it.each([
    [new ShareAccessError('access-revoked', 401), 'access-revoked'],
    [new ShareAccessError('reader-expired', 401), 'reader-expired'],
    [new ShareAccessError('stale-key', 409), 'stale-key'],
    [new DecryptionFailedError('x'), 'stale-key'],
    [new ShareNotFoundError('s'), 'not-found'],
    [new Error('boom'), 'other'],
  ])('reports %s as %s and isolates it from the other shares', async (failure, reason) => {
    const other = { ...share, shareId: 'share-2' };
    const reader = makeReader((credentials) =>
      credentials.shareId === 'share-1' ? Promise.reject(failure) : Promise.resolve(sharedHabit),
    );
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([share, other]);

    expect(habits[0]).toMatchObject({ status: 'error', errorReason: reason });
    expect(habits[1]).toMatchObject({ status: 'active', errorReason: undefined });
  });
});

describe('HabitOverviewService.getEntries', () => {
  it('returns undefined for an unknown share', async () => {
    const reader = makeReader(() => Promise.resolve(sharedHabit));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    await expect(service.getEntries([share], 'no-such-share')).resolves.toBeUndefined();
  });

  it('finds a share by label as well as by id', async () => {
    const reader = makeReader(() => Promise.resolve(sharedHabit));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const result = await service.getEntries([share], 'Anna');

    expect(result).toMatchObject({ shareId: 'share-1', label: 'Anna', revision: 3 });
    expect(result?.entries).toEqual([{ date: '2026-12-01', state: 'YES', value: undefined }]);
    expect(result?.kind).toBe('YES_NO');
  });

  it('propagates a read failure', async () => {
    const reader = makeReader(() => Promise.reject(new Error('network down')));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    await expect(service.getEntries([share], 'share-1')).rejects.toThrow('network down');
  });

  it('forwards the "since" revision to the reader', async () => {
    const readShareOrFail = vi.fn().mockResolvedValue(sharedHabit);
    const reader = { readShareOrFail } as unknown as ShareReaderService;
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    await service.getEntries([share], 'share-1', 5);

    expect(readShareOrFail).toHaveBeenCalledWith(
      expect.objectContaining({ shareId: 'share-1' }),
      5,
    );
  });
});

describe('HabitOverviewService sharer name', () => {
  const named: ShareConfig = { ...share, sharedBy: 'Anna Example' };

  it('carries the name into the list item of a readable share', async () => {
    const reader = makeReader(() => Promise.resolve(sharedHabit));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([named]);

    expect(habits[0]?.sharedBy).toBe('Anna Example');
  });

  it('keeps the name on a share that could not be read', async () => {
    const reader = makeReader(() => Promise.reject(new Error('boom')));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([named]);

    expect(habits[0]?.sharedBy).toBe('Anna Example');
  });

  it('carries the name into the entries result', async () => {
    const reader = makeReader(() => Promise.resolve(sharedHabit));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const result = await service.getEntries([named], 'share-1');

    expect(result?.sharedBy).toBe('Anna Example');
  });

  it('leaves the name undefined for a share without one', async () => {
    const reader = makeReader(() => Promise.resolve(sharedHabit));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const habits = await service.listShares([share]);
    const result = await service.getEntries([share], 'share-1');

    expect(habits[0]?.sharedBy).toBeUndefined();
    expect(result?.sharedBy).toBeUndefined();
  });
});

describe('HabitOverviewService.getEntries date range', () => {
  const dates = ['2026-10-31', '2026-11-01', '2026-11-30', '2026-12-01'];
  const habit: SharedHabit = {
    ...sharedHabit,
    entries: dates.map((date) => ({
      state: 'YES',
      value: undefined,
      date,
      updatedAt: `${date}T00:00:00Z`,
      deviceId: 'd1',
    })),
  };

  it.each([
    [{ from: '2026-11-01', to: '2026-11-30' }, ['2026-11-01', '2026-11-30']],
    [{ from: '2026-11-30' }, ['2026-11-30', '2026-12-01']],
    [{ to: '2026-11-01' }, ['2026-10-31', '2026-11-01']],
    [{ from: '2026-11-01', to: '2026-11-01' }, ['2026-11-01']],
    [{ from: '2027-01-01' }, []],
    [{}, dates],
  ])('limits the entries to %o, bounds inclusive', async (range, expected) => {
    const reader = makeReader(() => Promise.resolve(habit));
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    const result = await service.getEntries([share], 'share-1', undefined, range);

    expect(result?.entries.map((entry) => entry.date)).toEqual(expected);
  });

  it('summarizes every entry, not only those in the range', async () => {
    const reader = makeReader(() => Promise.resolve(habit));
    const summarizer = makeSummarizer();
    const service = HabitOverviewService.createInstance(reader, summarizer);

    await service.getEntries([share], 'share-1', undefined, { from: '2027-01-01' });

    expect(summarizer.summarize).toHaveBeenCalledWith(habit.entries, undefined);
  });

  it('does not pass the range on to the reader', async () => {
    const readShareOrFail = vi.fn().mockResolvedValue(habit);
    const reader = { readShareOrFail } as unknown as ShareReaderService;
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    await service.getEntries([share], 'share-1', 5, { from: '2026-11-01' });

    expect(readShareOrFail.mock.calls).toEqual([
      [expect.objectContaining({ shareId: 'share-1' }), 5],
    ]);
  });

  it.each([
    { from: 'November' },
    { to: '2026-11-31' },
    { from: '2026-13-01' },
    { to: '2026-11-1' },
    { from: '' },
    { from: '2026-12-01', to: '2026-11-01' },
  ])('rejects the range %o before reading the share', async (range) => {
    const readShareOrFail = vi.fn();
    const reader = { readShareOrFail } as unknown as ShareReaderService;
    const service = HabitOverviewService.createInstance(reader, makeSummarizer());

    await expect(service.getEntries([share], 'share-1', undefined, range)).rejects.toThrow(
      InvalidDateRangeError,
    );
    expect(readShareOrFail).not.toHaveBeenCalled();
  });
});

describe('reference date', () => {
  const reader = (): ShareReaderService => makeReader(() => Promise.resolve(sharedHabit));

  it('is passed to the summary by listShares and getEntries', async () => {
    const summarizer = makeSummarizer();
    const service = HabitOverviewService.createInstance(reader(), summarizer);

    await service.listShares([share], '2026-12-02');
    await service.getEntries([share], 'share-1', undefined, {}, '2026-12-03');

    expect(summarizer.summarize).toHaveBeenNthCalledWith(1, sharedHabit.entries, '2026-12-02');
    expect(summarizer.summarize).toHaveBeenNthCalledWith(2, sharedHabit.entries, '2026-12-03');
  });
});

describe('HabitOverviewService with a joint habit', () => {
  const jointHabit: SharedHabit = {
    ...sharedHabit,
    metadata: sharedHabit.metadata && { ...sharedHabit.metadata, joint: mockHabitJoint },
    entries: [
      {
        state: 'UNKNOWN',
        value: undefined,
        joint: { done: false, doneCount: 1, memberCount: 3 },
        date: '2027-01-04',
        updatedAt: '2027-01-04T00:00:00Z',
        deviceId: 'd1',
      },
    ],
  };
  const service = HabitOverviewService.createInstance(
    makeReader(() => Promise.resolve(jointHabit)),
  );

  it('lists the group result of today', async () => {
    const [habit] = await service.listShares([share], '2027-01-04');

    expect(habit?.joint).toEqual({
      id: mockHabitJoint.id,
      doneToday: false,
      doneCount: 1,
      memberCount: 3,
    });
  });

  it('leaves the result open on a day without one', async () => {
    const result = await service.getEntries([share], 'share-1', undefined, {}, '2027-01-05');

    expect(result?.joint).toEqual({
      id: mockHabitJoint.id,
      doneToday: undefined,
      doneCount: undefined,
      memberCount: undefined,
    });
    expect(result?.entries[0]?.joint).toEqual({ done: false, doneCount: 1, memberCount: 3 });
  });

  it('uses the current day without a reference date', async () => {
    const [habit] = await service.listShares([share]);

    expect(habit?.joint?.id).toBe(mockHabitJoint.id);
  });
});
