import type { JointDayResult } from '../habit-payload/index.js';
import type { DatedHabitEntry } from '../share-reader/index.js';
import type { HabitSummary } from './habit-summary.types.js';

const WINDOW_DAYS = 30;

function isSuccessful(entry: DatedHabitEntry): boolean {
  return (
    entry.state === 'YES' ||
    (entry.state === 'VALUE' && entry.value !== undefined && entry.value > 0)
  );
}

function previousDate(date: string): string {
  const day = new Date(`${date}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Derives a quick, human-readable summary from decrypted entries. Not a
 * recreation of the app's full scoring algorithm (frequency, pauses, etc.) —
 * callers that need that should use `historyStart` and the raw entries.
 */
export class HabitSummaryService {
  public static createInstance(): HabitSummaryService {
    return new HabitSummaryService();
  }

  /**
   * The group's result of the unit that contains `date` (`YYYY-MM-DD`): the entry of that day, or
   * a week, month or year unit with `from <= date <= to`; of several the one with the latest entry
   * date. `undefined` means there is no result, not that the group missed it.
   */
  public findJointResult(entries: DatedHabitEntry[], date: string): JointDayResult | undefined {
    let found: DatedHabitEntry | undefined;
    for (const entry of entries) {
      if (entry.joint === undefined) continue;
      const { from = entry.date, to = entry.date } = entry.joint;
      if (from > date || to < date) continue;
      if (found === undefined || entry.date > found.date) found = entry;
    }
    return found?.joint;
  }

  public findJointResultOrFail(entries: DatedHabitEntry[], date: string): JointDayResult {
    const result = this.findJointResult(entries, date);
    if (result === undefined) throw new Error(`No joint result for ${date}`);
    return result;
  }

  public summarize(entries: DatedHabitEntry[], referenceDate: string = today()): HabitSummary {
    const byDate = new Map(entries.map((entry) => [entry.date, entry]));
    const lastCheckInDate = [...byDate.keys()]
      .sort()
      .reverse()
      .find((date) => byDate.get(date)?.state !== 'UNKNOWN');
    const currentStatus =
      lastCheckInDate !== undefined ? (byDate.get(lastCheckInDate)?.state ?? 'NONE') : 'NONE';

    let currentStreakDays = 0;
    // A day without an entry yet does not end the streak: it is not over.
    const open = (byDate.get(referenceDate)?.state ?? 'UNKNOWN') === 'UNKNOWN';
    let streakCursor = open ? previousDate(referenceDate) : referenceDate;
    for (
      let entry = byDate.get(streakCursor);
      entry !== undefined;
      entry = byDate.get(streakCursor)
    ) {
      if (isSuccessful(entry)) {
        currentStreakDays += 1;
      } else if (entry.state !== 'SKIP') {
        break;
      }
      streakCursor = previousDate(streakCursor);
    }

    let successfulDays = 0;
    let windowCursor = referenceDate;
    for (let day = 0; day < WINDOW_DAYS; day += 1) {
      const entry = byDate.get(windowCursor);
      if (entry !== undefined && isSuccessful(entry)) {
        successfulDays += 1;
      }
      windowCursor = previousDate(windowCursor);
    }

    return {
      currentStatus,
      lastCheckInDate,
      currentStreakDays,
      completionRateLast30Days: successfulDays / WINDOW_DAYS,
    };
  }
}
