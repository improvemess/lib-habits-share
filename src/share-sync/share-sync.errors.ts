export class ShareSyncError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ShareSyncError';
  }
}

export type InviteFailureReason = 'invalid' | 'already-redeemed' | 'expired' | 'share-ended';

/**
 * Redeeming an invite failed in a way the sharer can fix, usually by creating a new invite.
 * `reason` tells the causes apart; `status` is the HTTP status of habits-server.
 */
export class InviteRedeemError extends ShareSyncError {
  constructor(
    public readonly reason: InviteFailureReason,
    public readonly status: number,
  ) {
    super(`Invite redemption failed (${reason}, status ${status})`);
    this.name = 'InviteRedeemError';
  }
}

export class ShareNotFoundError extends ShareSyncError {
  constructor(shareId: string) {
    super(`Share not found or not accessible with this token: ${shareId}`);
    this.name = 'ShareNotFoundError';
  }
}

export type InvalidInviteUrlReason =
  'malformed-url' | 'missing-code' | 'missing-key' | 'unsupported-version';

/** The invite link could not be parsed; `reason` says why, so UIs can show a precise message. */
export class InvalidInviteUrlError extends Error {
  constructor(
    public readonly reason: InvalidInviteUrlReason,
    message: string,
  ) {
    super(message);
    this.name = 'InvalidInviteUrlError';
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
