import type {
  HabitJoint,
  HabitJointDormancy,
  HabitJointMember,
  HabitJointPeriod,
  JointDayResult,
} from './habit-joint.types.js';

type Raw = Record<string, unknown>;

function asObject(raw: unknown): Raw {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Joint data is not an object');
  }
  return raw as Raw;
}

function text(raw: Raw, key: string): string {
  const value = raw[key];
  if (typeof value !== 'string') throw new Error(`Joint data is missing "${key}"`);
  return value;
}

function optionalText(raw: Raw, key: string): string | undefined {
  return raw[key] === undefined || raw[key] === null ? undefined : text(raw, key);
}

function integer(raw: Raw, key: string): number {
  const value = raw[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`Joint data has an invalid "${key}"`);
  }
  return value;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function dormancyFromRaw(value: unknown): HabitJointDormancy {
  const raw = asObject(value);
  return {
    since: text(raw, 'since'),
    until: optionalText(raw, 'until'),
    at: typeof raw.at === 'number' ? raw.at : 0,
    by: optionalText(raw, 'by') ?? '',
  };
}

function periodFromRaw(value: unknown): HabitJointPeriod {
  const raw = asObject(value);
  return { since: text(raw, 'since'), left: optionalText(raw, 'left') };
}

function memberFromRaw(value: unknown): HabitJointMember {
  const raw = asObject(value);
  return {
    fp: text(raw, 'fp'),
    server: text(raw, 'server'),
    since: optionalText(raw, 'since'),
    left: optionalText(raw, 'left'),
    dormant: list(raw.dormant).map(dormancyFromRaw),
    name: optionalText(raw, 'name'),
    earlier: list(raw.earlier).map(periodFromRaw),
  };
}

/**
 * Maps the `joint` data of joint habits. Both blocks are additive, so an invalid one is
 * dropped (`undefined`) instead of making the habit or the entry unreadable.
 */
export class HabitJointMapper {
  public static jointFromRaw(value: unknown): HabitJoint | undefined {
    try {
      const raw = asObject(value);
      return {
        id: text(raw, 'id'),
        since: text(raw, 'since'),
        createdBy: text(raw, 'createdBy'),
        rev: integer(raw, 'rev'),
        updatedAt: integer(raw, 'updatedAt'),
        by: text(raw, 'by'),
        cheatDays: text(raw, 'cheatDays'),
        dueDays: optionalText(raw, 'dueDays') ?? '',
        weeklyPlan: optionalText(raw, 'weeklyPlan') ?? '',
        streakUnit: raw.streakUnit === undefined ? -1 : integer(raw, 'streakUnit'),
        firstWeekday: integer(raw, 'firstWeekday'),
        members: list(raw.members).map(memberFromRaw),
        apart: list(raw.apart).filter((fp): fp is string => typeof fp === 'string'),
      };
    } catch {
      return undefined;
    }
  }

  public static dayResultFromRaw(value: unknown): JointDayResult | undefined {
    try {
      const raw = asObject(value);
      const { done } = raw;
      const doneCount = integer(raw, 'doneCount');
      const memberCount = integer(raw, 'memberCount');
      const from = optionalText(raw, 'from');
      const to = optionalText(raw, 'to');
      if (typeof done !== 'boolean' || doneCount < 0 || memberCount < 1) return undefined;
      if ((from === undefined) !== (to === undefined)) return undefined;
      return {
        done,
        doneCount,
        memberCount,
        ...(from === undefined ? {} : { from, to }),
      };
    } catch {
      return undefined;
    }
  }
}
