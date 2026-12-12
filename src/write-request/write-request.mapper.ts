import type { HabitKind } from '../habit-payload/index.js';
import type { WriteAck, WriteAckStatus, WriteRequest, WriteState } from './write-request.types.js';

const PAYLOAD_VERSION = 1;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const MAX_VALUE = 1_000_000;
const LAST_MINUTE_OF_DAY = 1439;
const MAX_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const ACK_STATUSES: readonly WriteAckStatus[] = [
  'applied',
  'rejected',
  'conflict',
  'superseded',
  'expired',
  'undone',
];
const SET_STATES: Record<HabitKind, readonly WriteState[]> = {
  YES_NO: ['YES', 'NO', 'UNKNOWN'],
  MEASURABLE: ['VALUE', 'UNKNOWN'],
  RECORD_ONLY: ['VALUE', 'UNKNOWN'],
  DURATION: ['VALUE', 'UNKNOWN'],
  TIME_OF_DAY: ['VALUE', 'UNKNOWN'],
};

type Raw = Record<string, unknown>;

function parseVersioned(encoded: string): Raw {
  const raw = JSON.parse(encoded) as Raw;
  if (raw['v'] !== PAYLOAD_VERSION) throw new Error('Unsupported payload version');
  return raw;
}

function isMinuteOfDay(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= LAST_MINUTE_OF_DAY;
}

function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

function toTime(value: unknown): number {
  return typeof value === 'string' && TIMESTAMP.test(value) ? Date.parse(value) : Number.NaN;
}

function isValidValue(value: unknown, request: Raw, kind: HabitKind): boolean {
  if (request['state'] !== 'VALUE') return value === undefined;
  if (kind === 'TIME_OF_DAY') return isMinuteOfDay(value);
  return typeof value === 'number' && value >= 0 && value <= MAX_VALUE;
}

function isAllowedOperation(request: Raw, kind: HabitKind): boolean {
  if (request['op'] === 'set') return SET_STATES[kind].includes(request['state'] as WriteState);
  return (
    request['op'] === 'add' &&
    (kind === 'MEASURABLE' || kind === 'RECORD_ONLY') &&
    request['state'] === 'VALUE' &&
    Number(request['value']) > 0
  );
}

function isValidTimeOfDay(request: Raw, kind: HabitKind): boolean {
  const { timeOfDay, state } = request;
  if (timeOfDay === undefined) return true;
  return (
    kind !== 'TIME_OF_DAY' && (state === 'YES' || state === 'VALUE') && isMinuteOfDay(timeOfDay)
  );
}

function assertValidRequest(raw: Raw, kind: HabitKind): void {
  const createdAt = toTime(raw['createdAt']);
  const lifetime = toTime(raw['expiresAt']) - createdAt;
  const valid =
    typeof raw['requestId'] === 'string' &&
    UUID_V4.test(raw['requestId']) &&
    typeof raw['shareId'] === 'string' &&
    Number.isSafeInteger(raw['keyRevision']) &&
    isCalendarDay(raw['date']) &&
    isAllowedOperation(raw, kind) &&
    isValidValue(raw['value'], raw, kind) &&
    isValidTimeOfDay(raw, kind) &&
    lifetime > 0 &&
    lifetime <= MAX_LIFETIME_MS;
  if (!valid) throw new Error('The write request breaks a rule of the format');
}

function assertValidAck(raw: Raw): void {
  const { status, reason, appliedValue } = raw;
  const valid =
    typeof raw['requestId'] === 'string' &&
    ACK_STATUSES.includes(status as WriteAckStatus) &&
    (status === 'rejected' ? typeof reason === 'string' : reason === undefined) &&
    (appliedValue === undefined || (status === 'applied' && Number.isFinite(appliedValue)));
  if (!valid) throw new Error('The acknowledgement breaks a rule of the format');
}

function toRequest(raw: Raw): WriteRequest {
  const request = raw as unknown as WriteRequest;
  return {
    requestId: request.requestId,
    shareId: request.shareId,
    keyRevision: request.keyRevision,
    date: request.date,
    op: request.op,
    state: request.state,
    value: request.value,
    timeOfDay: request.timeOfDay,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
  };
}

/** Maps the plaintext JSON of a write request to/from `WriteRequest` and checks its rules. */
export class WriteRequestMapper {
  public static fromJsonOrFail(encoded: string, kind: HabitKind): WriteRequest {
    const raw = parseVersioned(encoded);
    assertValidRequest(raw, kind);
    return toRequest(raw);
  }

  /** For a payload the reader signed itself: its rules were checked when it was sealed. */
  public static fromSignedJsonOrFail(encoded: string): WriteRequest {
    return toRequest(parseVersioned(encoded));
  }

  public static toJson(request: WriteRequest): string {
    return JSON.stringify({
      v: PAYLOAD_VERSION,
      requestId: request.requestId,
      shareId: request.shareId,
      keyRevision: request.keyRevision,
      date: request.date,
      op: request.op,
      state: request.state,
      value: request.value,
      timeOfDay: request.timeOfDay,
      createdAt: request.createdAt,
      expiresAt: request.expiresAt,
    });
  }
}

/** Maps the plaintext JSON of an acknowledgement to/from `WriteAck` and checks its rules. */
export class WriteAckMapper {
  public static fromJsonOrFail(encoded: string): WriteAck {
    const raw = parseVersioned(encoded);
    assertValidAck(raw);
    const ack = raw as unknown as WriteAck;
    return {
      requestId: ack.requestId,
      status: ack.status,
      reason: ack.reason,
      appliedValue: ack.appliedValue,
    };
  }

  public static toJson(ack: WriteAck): string {
    return JSON.stringify({
      v: PAYLOAD_VERSION,
      requestId: ack.requestId,
      status: ack.status,
      reason: ack.reason,
      appliedValue: ack.appliedValue,
    });
  }
}
