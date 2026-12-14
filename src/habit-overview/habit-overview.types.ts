import type {
  HabitEntryState,
  HabitKind,
  HabitType,
  JointDayResult,
} from '../habit-payload/index.js';
import type { SharePermission } from '../share-sync/index.js';

/** The credentials of one share, as a server keeps them (the share key base64url-encoded). */
export type ShareConfig = {
  shareId: string;
  label: string;
  serverBaseUrl: string;
  readerToken: string;
  key: string;
  /** Display name of the friend who shared the habit, if the caller knows it. */
  sharedBy?: string | undefined;
};

/** Why a share could not be read, for a UI: `stale-key` also covers a key that no longer decrypts. */
export type ShareErrorReason =
  'access-revoked' | 'reader-expired' | 'stale-key' | 'not-found' | 'other';

type ShareListStatus = 'active' | 'inactive' | 'ended' | 'error';

/**
 * A habit done together. `doneToday`, `doneCount` and `memberCount` are the result of the unit
 * (day, week, month or year) containing the caller's today, as the sharer's phone last sent it;
 * all three are `undefined` if there is no result, which does not mean the group missed it.
 */
export type HabitJointStatus = {
  id: string;
  doneToday: boolean | undefined;
  doneCount: number | undefined;
  /** Counting members, without the excused ones. */
  memberCount: number | undefined;
};

export type HabitListItem = {
  shareId: string;
  label: string;
  sharedBy?: string | undefined;
  status: ShareListStatus;
  name: string | undefined;
  type: HabitType | undefined;
  kind: HabitKind | undefined;
  /** Contains `write` if the friend allows write requests. */
  permissions?: SharePermission[] | undefined;
  color: number | undefined;
  unit: string | undefined;
  historyStart: string | undefined;
  currentStatus: HabitEntryState | 'NONE';
  lastCheckInDate: string | undefined;
  currentStreakDays: number;
  completionRateLast30Days: number;
  /** Only set for joint habits. */
  joint?: HabitJointStatus | undefined;
  error: string | undefined;
  errorReason: ShareErrorReason | undefined;
};

/** Days as `YYYY-MM-DD`, both bounds inclusive; an omitted bound is open. */
export type EntryDateRange = {
  from?: string | undefined;
  to?: string | undefined;
};

export type HabitEntryItem = {
  date: string;
  state: HabitEntryState;
  value: number | undefined;
  joint?: JointDayResult | undefined;
};

export type HabitEntriesResult = {
  shareId: string;
  label: string;
  sharedBy?: string | undefined;
  status: ShareListStatus;
  revision: number;
  kind: HabitKind | undefined;
  permissions?: SharePermission[] | undefined;
  entries: HabitEntryItem[];
  currentStatus: HabitEntryState | 'NONE';
  lastCheckInDate: string | undefined;
  currentStreakDays: number;
  completionRateLast30Days: number;
  /** Only set for joint habits. */
  joint?: HabitJointStatus | undefined;
};
