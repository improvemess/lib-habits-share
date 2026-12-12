import type { HabitEntry, HabitMetadata } from '../habit-payload/index.js';
import type { SharePermission, ShareStatus } from '../share-sync/index.js';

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
  /** The key revision the server reports; `undefined` for servers without link-less sharing. */
  keyRevision?: number | undefined;
  /** Contains `write` if the owner accepts write requests; `undefined` for servers without them. */
  permissions?: SharePermission[] | undefined;
  /** `undefined` once the share has ended (its `meta` is cleared server-side). */
  metadata: HabitMetadata | undefined;
  entries: DatedHabitEntry[];
};
