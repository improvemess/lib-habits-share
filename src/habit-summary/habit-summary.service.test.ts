import { describe, expect, test } from 'vitest';
import type { DatedHabitEntry } from '../share-reader/index.js';
import { HabitSummaryService } from './habit-summary.service.js';

function entry(date: string, state: DatedHabitEntry['state'], value?: number): DatedHabitEntry {
  return { date, state, value, updatedAt: `${date}T10:00:00.000Z`, deviceId: 'device-1' };
}

describe('HabitSummaryService', () => {
  test('reports NONE with no entries', () => {
    const service = HabitSummaryService.createInstance();

    const summary = service.summarize([], '2026-12-08');

    expect(summary).toEqual({
      currentStatus: 'NONE',
      lastCheckInDate: undefined,
      currentStreakDays: 0,
      completionRateLast30Days: 0,
    });
  });

  test('counts a consecutive streak of YES days up to the reference date', () => {
    const service = HabitSummaryService.createInstance();
    const entries = [
      entry('2026-12-06', 'YES'),
      entry('2026-12-07', 'YES'),
      entry('2026-12-08', 'YES'),
    ];

    const summary = service.summarize(entries, '2026-12-08');

    expect(summary.currentStatus).toBe('YES');
    expect(summary.lastCheckInDate).toBe('2026-12-08');
    expect(summary.currentStreakDays).toBe(3);
  });

  test('a reference date without an entry does not end the streak', () => {
    const service = HabitSummaryService.createInstance();
    const entries = [entry('2026-12-06', 'YES'), entry('2026-12-07', 'YES')];

    expect(service.summarize(entries, '2026-12-08').currentStreakDays).toBe(2);
    expect(service.summarize(entries, '2026-12-09').currentStreakDays).toBe(0);
  });

  test('stops the streak at a missing day', () => {
    const service = HabitSummaryService.createInstance();
    const entries = [entry('2026-12-08', 'YES'), entry('2026-12-07', 'YES')];
    // 2026-12-05 intentionally missing.
    entries.push(entry('2026-12-04', 'YES'));

    const summary = service.summarize(entries, '2026-12-08');

    expect(summary.currentStreakDays).toBe(2);
  });

  test('stops the streak at a NO day but passes over a SKIP day', () => {
    const service = HabitSummaryService.createInstance();
    const entries = [
      entry('2026-12-08', 'YES'),
      entry('2026-12-07', 'SKIP'),
      entry('2026-12-06', 'YES'),
      entry('2026-12-05', 'NO'),
      entry('2026-12-04', 'YES'),
    ];

    const summary = service.summarize(entries, '2026-12-08');

    expect(summary.currentStreakDays).toBe(2);
  });

  test('a VALUE entry only counts as successful when its value is positive', () => {
    const service = HabitSummaryService.createInstance();
    const entries = [entry('2026-12-08', 'VALUE', 5), entry('2026-12-07', 'VALUE', 0)];

    const summary = service.summarize(entries, '2026-12-08');

    expect(summary.currentStreakDays).toBe(1);
  });

  test('an UNKNOWN day at the reference date is still open and does not break the streak', () => {
    const service = HabitSummaryService.createInstance();
    const entries = [entry('2026-12-08', 'UNKNOWN'), entry('2026-12-07', 'YES')];

    const summary = service.summarize(entries, '2026-12-08');

    expect(summary.currentStreakDays).toBe(1);
    expect(summary.currentStatus).toBe('YES');
    expect(summary.lastCheckInDate).toBe('2026-12-07');
  });

  test('defaults the reference date to today when omitted', () => {
    const service = HabitSummaryService.createInstance();

    const summary = service.summarize([]);

    expect(summary.currentStatus).toBe('NONE');
  });

  test('computes the completion rate over the last 30 days', () => {
    const service = HabitSummaryService.createInstance();
    const entries = [
      entry('2026-12-08', 'YES'),
      entry('2026-12-07', 'YES'),
      entry('2026-11-09', 'YES'),
    ];

    const summary = service.summarize(entries, '2026-12-08');

    expect(summary.completionRateLast30Days).toBeCloseTo(3 / 30);
  });
});

function jointEntry(
  date: string,
  doneCount: number,
  range: { from?: string; to?: string } = {},
): DatedHabitEntry {
  return {
    ...entry(date, 'UNKNOWN'),
    joint: { done: doneCount === 2, doneCount, memberCount: 2, ...range },
  };
}

describe('HabitSummaryService.findJointResult', () => {
  const service = HabitSummaryService.createInstance();

  test('takes the entry of the day for the unit of one day', () => {
    const entries = [jointEntry('2027-01-04', 1), jointEntry('2027-01-05', 2)];

    expect(service.findJointResult(entries, '2027-01-04')?.doneCount).toBe(1);
  });

  test('takes a longer unit for every day of its range', () => {
    const entries = [jointEntry('2027-01-04', 2, { from: '2027-01-04', to: '2027-01-10' })];

    expect(service.findJointResult(entries, '2027-01-10')?.done).toBe(true);
    expect(service.findJointResult(entries, '2027-01-11')).toBeUndefined();
  });

  test('takes the latest entry date of several rolling windows', () => {
    const entries = [
      jointEntry('2027-01-13', 2, { from: '2027-01-07', to: '2027-01-13' }),
      jointEntry('2027-01-12', 1, { from: '2027-01-06', to: '2027-01-12' }),
    ];

    expect(service.findJointResult(entries, '2027-01-10')?.doneCount).toBe(2);
  });

  test('has no result for a day without one', () => {
    const entries = [entry('2027-01-04', 'YES')];

    expect(service.findJointResult(entries, '2027-01-04')).toBeUndefined();
    expect(() => service.findJointResultOrFail(entries, '2027-01-04')).toThrow(/2027-01-04/);
  });

  test('returns the result in the strict variant', () => {
    const entries = [jointEntry('2027-01-04', 2)];

    expect(service.findJointResultOrFail(entries, '2027-01-04').done).toBe(true);
  });

  test('does not count an UNKNOWN entry with a result as a check-in', () => {
    const summary = service.summarize(
      [entry('2027-01-03', 'YES'), jointEntry('2027-01-04', 1)],
      '2027-01-04',
    );

    expect(summary).toEqual(
      expect.objectContaining({ lastCheckInDate: '2027-01-03', currentStreakDays: 1 }),
    );
  });
});
