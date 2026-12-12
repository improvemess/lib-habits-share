import type { HabitEntry, HabitMetadata } from './habit-payload.types.js';

export const mockHabitMetadata: HabitMetadata = {
  name: 'Laufen',
  description: '',
  category: '',
  color: 3,
  frequencyNumerator: 3,
  frequencyDenominator: 7,
  frequencyUnit: undefined,
  intervalMode: 0,
  type: 'YES_NO',
  kind: 'YES_NO',
  unit: '',
  target: undefined,
  targetType: undefined,
  targetUpper: undefined,
  historyStart: '2026-11-24',
  negativeSince: undefined,
  calendarPeriod: false,
  countDays: false,
  recordOnly: false,
  pauses: [],
};

export const mockHabitEntry: HabitEntry = { state: 'YES', value: undefined };
