export class ShareSyncError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ShareSyncError';
  }
}

export class ShareNotFoundError extends ShareSyncError {
  constructor(shareId: string) {
    super(`Share not found or not accessible with this token: ${shareId}`);
    this.name = 'ShareNotFoundError';
  }
}

/** The machine-readable codes of the friends API (spec section 10) that carry a server-side meaning. */
export type FriendApiErrorCode =
  | 'invalid_public_key'
  | 'endorsement_invalid'
  | 'grant_invalid'
  | 'signature_invalid'
  | 'session_expired'
  | 'access_revoked'
  | 'reader_expired'
  | 'identity_not_found'
  | 'challenge_not_found'
  | 'friend_code_not_found'
  | 'friend_request_not_found'
  | 'friendship_not_found'
  | 'grant_not_found'
  | 'share_not_found'
  | 'identity_exists'
  | 'identity_limit_reached'
  | 'owner_not_bound'
  | 'cannot_befriend_self'
  | 'already_friends'
  | 'friend_limit_reached'
  | 'friend_request_not_pending'
  | 'sas_already_revealed'
  | 'sas_unavailable'
  | 'key_revision_conflict'
  | 'key_rotated'
  | 'identity_expired'
  | 'challenge_expired'
  | 'friend_code_expired'
  | 'friend_code_used'
  | 'friend_request_expired'
  | 'friendship_ended'
  | 'grant_already_redeemed'
  | 'grant_expired'
  | 'share_ended'
  | 'write_not_allowed'
  | 'request_id_conflict'
  | 'write_already_acked'
  | 'write_request_not_found'
  | 'rate_limited';

/**
 * A call of the friends API failed. `code` is the stable machine-readable code of habits-server
 * (`undefined` if it sent none, e.g. a plain 400 for a malformed body), `status` its HTTP status.
 * Never contains tokens, keys or codes.
 */
export class FriendApiError extends ShareSyncError {
  constructor(
    public readonly code: FriendApiErrorCode | undefined,
    public readonly status: number,
  ) {
    super(`Friends API request failed (${code ?? 'no code'}, status ${status})`);
    this.name = 'FriendApiError';
  }
}

export type GrantRedeemFailureReason =
  'unknown' | 'already-redeemed' | 'expired' | 'friendship-ended' | 'share-ended' | 'key-rotated';

/**
 * Redeeming a grant failed in a way a UI can explain. `already-redeemed` and `expired` mean the sharer
 * has to share again, `key-rotated` that a newer grant is on its way, `unknown` that the grant does
 * not exist (or is not addressed to this identity).
 */
export class GrantRedeemError extends ShareSyncError {
  constructor(
    public readonly reason: GrantRedeemFailureReason,
    public readonly status: number,
  ) {
    super(`Grant redemption failed (${reason}, status ${status})`);
    this.name = 'GrantRedeemError';
  }
}

export type ShareAccessFailureReason = 'access-revoked' | 'reader-expired' | 'stale-key';

/**
 * Reading a share was refused for a reason a UI can show: `access-revoked` (the sharer removed
 * you or the friendship ended: show "access removed"), `reader-expired` (the reader token was
 * cleaned up after a long time of disuse: ask the sharer to share again) or `stale-key` (the
 * sharer rotated the share key and no new grant arrived yet: fetch your inbox). `status` is the
 * HTTP status of habits-server.
 */
export class ShareAccessError extends ShareSyncError {
  constructor(
    public readonly reason: ShareAccessFailureReason,
    public readonly status: number,
  ) {
    super(`Reading the share was refused (${reason}, status ${status})`);
    this.name = 'ShareAccessError';
  }
}

export type WriteSubmitFailureReason =
  | 'not-allowed'
  | 'key-rotated'
  | 'request-id-conflict'
  | 'signature-invalid'
  | 'share-ended'
  | 'rate-limited';

/**
 * The server refused a write request. `not-allowed`: the friend has not allowed writing to this
 * share; `key-rotated`: fetch the inbox and submit again with the new key (the same `requestId` is
 * fine); `request-id-conflict`: draw a new `requestId`; `rate-limited`: try again later.
 */
export class WriteSubmitError extends ShareSyncError {
  constructor(
    public readonly reason: WriteSubmitFailureReason,
    public readonly status: number,
  ) {
    super(`Submitting the write request was refused (${reason}, status ${status})`);
    this.name = 'WriteSubmitError';
  }
}

/** The habits-server does not offer the feature, for example `writes-v1`. */
export class UnsupportedServerError extends ShareSyncError {
  constructor(public readonly feature: string) {
    super(`The server does not support "${feature}"`);
    this.name = 'UnsupportedServerError';
  }
}

export type InvalidFriendLinkReason =
  | 'malformed-url'
  | 'missing-server'
  | 'invalid-server'
  | 'missing-code'
  | 'invalid-code'
  | 'missing-fingerprint'
  | 'invalid-fingerprint'
  | 'unsupported-version';

/**
 * The friends link could not be parsed; `reason` says why, so UIs can show a precise message.
 * The message never contains the code or the fingerprint.
 */
export class InvalidFriendLinkError extends Error {
  constructor(
    public readonly reason: InvalidFriendLinkReason,
    message: string,
  ) {
    super(message);
    this.name = 'InvalidFriendLinkError';
  }
}
