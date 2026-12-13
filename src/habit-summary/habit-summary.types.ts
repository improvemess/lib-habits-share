import type { HabitEntryState } from '../habit-payload/index.js';

export type HabitSummary = {
  /** The most recent entry's state, ignoring UNKNOWN days; `'NONE'` if there are no entries at all. */
  currentStatus: HabitEntryState | 'NONE';
  lastCheckInDate: string | undefined;
  /** Consecutive successful days up to the reference date; a missing, NO or UNKNOWN day ends it, a SKIP day is passed over without counting. A reference date without an entry (or UNKNOWN) does not end it: counting then starts the day before. */
  currentStreakDays: number;
  /** Share of the last 30 calendar days (ending at the reference date) with a successful entry. */
  completionRateLast30Days: number;
};
