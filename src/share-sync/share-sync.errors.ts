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
