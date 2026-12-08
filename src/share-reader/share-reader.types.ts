import type { HabitEntry, HabitMetadata } from '../habit-payload/index.js';
import type { ShareStatus } from '../share-sync/index.js';

export type ShareCredentials = {
  shareId: string;
  serverBaseUrl: string;
  readerToken: string;
  key: Buffer;
};

export type DatedHabitEntry = HabitEntry & {
  date: string;
  updatedAt: string;
  deviceId: string;
};

export type SharedHabit = {
  status: ShareStatus;
  revision: number;
  /** `undefined` once the share has ended (its `meta` is cleared server-side). */
  metadata: HabitMetadata | undefined;
  entries: DatedHabitEntry[];
};
