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
