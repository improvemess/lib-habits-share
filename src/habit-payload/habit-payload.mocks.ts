import type { HabitJoint } from './habit-joint.types.js';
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

export const mockHabitJoint: HabitJoint = {
  id: '4a1f6c1e-2d3b-4c5d-8e9f-0a1b2c3d4e5f',
  since: '2027-01-04',
  createdBy: 'fp-anna',
  rev: 3,
  updatedAt: 1798000000000,
  by: 'fp-anna',
  cheatDays: 'c',
  dueDays: '',
  weeklyPlan: '',
  streakUnit: 0,
  firstWeekday: 2,
  members: [
    {
      fp: 'fp-anna',
      server: 'https://habits.example.com',
      since: '2027-01-04',
      left: undefined,
      dormant: [{ since: '2027-02-01', until: undefined, at: 1801000000000, by: 'fp-anna' }],
      name: 'Anna',
      earlier: [{ since: '2026-11-01', left: '2026-12-01' }],
    },
  ],
  apart: [],
};
