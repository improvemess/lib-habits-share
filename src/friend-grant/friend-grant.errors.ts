export type FriendGrantFailureCode = 'grant_unseal_failed' | 'grant_sender_unverified';

/** Base of the errors for grants that cannot be trusted or opened. `code` is the stable string of the spec. */
export class FriendGrantError extends Error {
  constructor(
    public readonly code: FriendGrantFailureCode,
    message: string,
  ) {
    super(message);
    this.name = 'FriendGrantError';
  }
}

/**
 * The share key could not be taken out of a grant. Wrong device, wrong share, wrong key revision,
 * a malformed or a tampered grant all look the same, on purpose: nothing is disclosed.
 */
export class GrantUnwrapFailedError extends FriendGrantError {
  constructor() {
    super('grant_unseal_failed', 'The grant could not be opened');
    this.name = 'GrantUnwrapFailedError';
  }
}

/** The grant's sender signature does not verify against the sender's pinned keys: do not redeem it. */
export class GrantSenderUnverifiedError extends FriendGrantError {
  constructor() {
    super('grant_sender_unverified', 'The sender of the grant could not be verified');
    this.name = 'GrantSenderUnverifiedError';
  }
}
