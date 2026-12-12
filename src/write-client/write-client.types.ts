import type { DevicePublicKeys, ShareIdentity } from '../friend-grant/index.js';
import type { HabitKind } from '../habit-payload/index.js';
import type {
  WriteAckStatus,
  WriteOperation,
  WriteRejectReason,
  WriteRequest,
  WriteState,
} from '../write-request/index.js';

/** One shared habit of a friend, as seen by the device that writes to it. */
export type WriteTarget = {
  serverBaseUrl: string;
  /** The `it_...` token of `ShareSyncService.signIn` for `identity`. */
  sessionToken: string;
  /** The own device identity. */
  identity: ShareIdentity;
  /** The friendship with the owner. */
  friendshipId: string;
  /** The pinned root of the owner. */
  ownerRoot: DevicePublicKeys;
  shareId: string;
  /** The current share key the caller holds. */
  shareKey: Buffer;
};

export type SubmitWriteInput = WriteTarget & {
  /** The revision of `shareKey`. */
  keyRevision: number;
  /** `HabitMetadata.kind`; a habit of unknown kind cannot be written. */
  kind: HabitKind;
  /** UUID v4, drawn once per intended write and reused for every retry. */
  requestId: string;
  /** `YYYY-MM-DD`, a calendar day of the owner. */
  date: string;
  op: WriteOperation;
  state: WriteState;
  value?: number | undefined;
  timeOfDay?: number | undefined;
};

export type ListWritesInput = WriteTarget & {
  /**
   * The `requestId`s ever reported as `undone`. `undone` is final, but the server could present
   * the earlier `applied` again, so keep them and pass them in.
   */
  undoneRequestIds?: Iterable<string> | undefined;
};

export type SubmittedWriteStatus = 'pending' | WriteAckStatus;

export type SubmittedWrite = {
  requestId: string;
  writeRequestId: string;
  /** Server time. */
  createdAt: string;
  /** Anything but `pending` was signed by a device of the pinned owner. */
  status: SubmittedWriteStatus;
  /** Only with `rejected`. */
  reason?: WriteRejectReason | undefined;
  /** Only with `applied` of a `VALUE` request. */
  appliedValue?: number | undefined;
  /** Server time of the answer. */
  answeredAt?: string | undefined;
  /**
   * The server has an answer that could not be verified or opened (for example after a key
   * rotation), so it does not count: `status` stays `pending`.
   */
  unverifiedAnswer: boolean;
  /** What was submitted; `undefined` if it does not open with `shareKey`. */
  request: WriteRequest | undefined;
};
