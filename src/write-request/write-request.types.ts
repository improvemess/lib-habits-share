import type { DevicePublicKeys, PeerDevice, ShareIdentity } from '../friend-grant/index.js';
import type { HabitKind } from '../habit-payload/index.js';

export type WriteOperation = 'set' | 'add';

export type WriteState = 'YES' | 'NO' | 'UNKNOWN' | 'VALUE';

/** The plaintext of a write request (without the format version). */
export type WriteRequest = {
  /** Lowercase UUID v4, drawn once per intended write and reused for every retry. */
  requestId: string;
  shareId: string;
  keyRevision: number;
  /** `YYYY-MM-DD`, a calendar day of the owner. */
  date: string;
  op: WriteOperation;
  state: WriteState;
  /** Present exactly for `VALUE`. */
  value?: number | undefined;
  /** Minutes since midnight at which the habit was done, only with `YES` or `VALUE`. */
  timeOfDay?: number | undefined;
  createdAt: string;
  expiresAt: string;
};

export type WriteAckStatus =
  'applied' | 'rejected' | 'conflict' | 'superseded' | 'expired' | 'undone';

/** Codes a later version may add arrive as other strings; treat them as "other". */
export type WriteRejectReason =
  | 'key_rotated'
  | 'invalid'
  | 'not_allowed'
  | 'habit_archived'
  | 'date'
  | 'limit_reached'
  | (string & {});

/** The plaintext of an acknowledgement (without the format version). */
export type WriteAck = {
  requestId: string;
  status: WriteAckStatus;
  /** Present exactly for `rejected`. */
  reason?: WriteRejectReason | undefined;
  /** Only with `applied` of a `VALUE` request: the value of the day afterwards. */
  appliedValue?: number | undefined;
};

/** The body of `POST /api/v1/shares/{shareId}/write-requests`. */
export type SealedWriteRequest = {
  requestId: string;
  keyRevision: number;
  payload: string;
  signature: string;
};

export type SealWriteRequestInput = {
  serverBaseUrl: string;
  /** The share key of `request.keyRevision`. */
  shareKey: Buffer;
  /** The sending device's own identity. */
  sender: ShareIdentity;
  /** The pinned root of the owner. */
  ownerRoot: DevicePublicKeys;
  /** The kind of the shared habit (`HabitMetadata.kind`). */
  kind: HabitKind;
  request: WriteRequest;
};

/** An item of the owner's list `GET /api/v1/write-requests`. */
export type IncomingWriteRequest = SealedWriteRequest & {
  shareId: string;
  senderIdentityId: string;
};

export type VerifyWriteRequestInput = {
  serverBaseUrl: string;
  item: IncomingWriteRequest;
  /** The pinned root of the friend who sent the request. */
  senderRoot: DevicePublicKeys;
  /** The friend's device list as the server reports it; verified against `senderRoot` here. */
  senderDevices: PeerDevice[];
  /** The root of the owner's person. */
  ownerRoot: DevicePublicKeys;
};

export type OpenWriteRequestInput = VerifyWriteRequestInput & {
  /** The share key of `item.keyRevision`. */
  shareKey: Buffer;
  kind: HabitKind;
};

export type OpenOwnWriteRequestInput = {
  serverBaseUrl: string;
  /** The share key of `item.keyRevision`. */
  shareKey: Buffer;
  /** The device that sent the request. */
  sender: ShareIdentity;
  /** The pinned root of the owner. */
  ownerRoot: DevicePublicKeys;
  /** An item of the sender's list `GET /api/v1/shares/{shareId}/write-requests`. */
  item: SealedWriteRequest & { shareId: string };
};

export type SealWriteAckInput = {
  serverBaseUrl: string;
  /** The share key of the current revision. */
  shareKey: Buffer;
  shareId: string;
  keyRevision: number;
  /** The answering device's own identity. */
  owner: ShareIdentity;
  /** The device that sent the request. */
  sender: DevicePublicKeys;
  ack: WriteAck;
};

/** The body of `POST /api/v1/write-requests/{writeRequestId}/ack` without `signerIdentityId`. */
export type SealedWriteAck = {
  keyRevision: number;
  payload: string;
  signature: string;
};

export type OpenWriteAckInput = {
  serverBaseUrl: string;
  /** The share key of `ack.keyRevision`, which may be newer than that of the request. */
  shareKey: Buffer;
  /** Of the sender's own request. */
  shareId: string;
  /** Of the sender's own request. */
  requestId: string;
  /** The device that sent the request. */
  sender: ShareIdentity;
  /** The pinned root of the owner. */
  ownerRoot: DevicePublicKeys;
  /** The owner's device list as the server reports it; verified against `ownerRoot` here. */
  ownerDevices: PeerDevice[];
  /** The `ack` of the sender's list `GET /api/v1/shares/{shareId}/write-requests`. */
  ack: SealedWriteAck & { signerIdentityId: string };
};
