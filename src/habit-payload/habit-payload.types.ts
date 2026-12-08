export type HabitType = 'YES_NO' | 'NUMERICAL';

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
};

/** One day's manual entry, decrypted from an entry's `data` ciphertext. */
export type HabitEntry = {
  state: HabitEntryState;
  value: number | undefined;
};
