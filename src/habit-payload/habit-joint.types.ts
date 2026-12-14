/**
 * What all members of a joint habit did in one unit, as sent with an entry of the publisher.
 * Members who are excused from the unit (skip or pause) are not counted. Week, month and year
 * units carry `from` and `to` (both inclusive); the unit of one day has neither and belongs to
 * the date of its entry.
 */
export type JointDayResult = {
  done: boolean;
  doneCount: number;
  memberCount: number;
  from?: string | undefined;
  to?: string | undefined;
};

export type HabitJointDormancy = {
  since: string;
  until: string | undefined;
  at: number;
  by: string;
};

export type HabitJointPeriod = {
  since: string;
  left: string | undefined;
};

export type HabitJointMember = {
  fp: string;
  server: string;
  /** First day the member counts; `undefined` while joining. */
  since: string | undefined;
  left: string | undefined;
  dormant: HabitJointDormancy[];
  name: string | undefined;
  earlier: HabitJointPeriod[];
};

/** The `joint` block of the metadata: the publisher's view of a habit that is done together. */
export type HabitJoint = {
  id: string;
  since: string;
  createdBy: string;
  rev: number;
  updatedAt: number;
  by: string;
  cheatDays: string;
  dueDays: string;
  weeklyPlan: string;
  streakUnit: number;
  firstWeekday: number;
  members: HabitJointMember[];
  apart: string[];
};
