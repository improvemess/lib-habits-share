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
