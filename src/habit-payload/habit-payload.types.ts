import type { HabitJoint, JointDayResult } from './habit-joint.types.js';

export type HabitType = 'YES_NO' | 'NUMERICAL';

/** What one entry of a habit records, finer than `HabitType` (times of day and durations are `NUMERICAL` too). */
export type HabitKind = 'YES_NO' | 'MEASURABLE' | 'DURATION' | 'TIME_OF_DAY' | 'RECORD_ONLY';

export type HabitTargetType = 'AT_LEAST' | 'AT_MOST' | 'BETWEEN';

export type HabitEntryState = 'YES' | 'NO' | 'SKIP' | 'UNKNOWN' | 'VALUE';

export type HabitPause = {
  start: string;
  end: string;
};

/** A shared habit's master data, decrypted from its `meta` ciphertext. */
export type HabitMetadata = {
  name: string;
  description: string;
  category: string;
  color: number;
  frequencyNumerator: number;
  frequencyDenominator: number;
  frequencyUnit: number | undefined;
  intervalMode: number;
  type: HabitType;
  /**
   * Derived from `type` and `recordOnly` if the payload has none, so never `DURATION` or `TIME_OF_DAY` then.
   * `undefined` for a kind this version does not know: offer no write controls.
   */
  kind: HabitKind | undefined;
  unit: string;
  target: number | undefined;
  targetType: HabitTargetType | undefined;
  targetUpper: number | undefined;
  historyStart: string;
  negativeSince: string | undefined;
  calendarPeriod: boolean;
  countDays: boolean;
  recordOnly: boolean;
  pauses: HabitPause[];
  /** Set for habits that are done together. */
  joint?: HabitJoint | undefined;
};

/** One day's manual entry, decrypted from an entry's `data` ciphertext. */
export type HabitEntry = {
  state: HabitEntryState;
  value: number | undefined;
  /** What the group of a joint habit did; absent means there is no result, not that it was missed. */
  joint?: JointDayResult | undefined;
};
