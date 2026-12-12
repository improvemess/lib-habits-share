export type WriteFailureCode = 'write_signer_unverified' | 'write_invalid';

/** Base of the errors for write requests and acknowledgements that cannot be trusted or read. */
export class WriteRequestError extends Error {
  constructor(
    public readonly code: WriteFailureCode,
    message: string,
  ) {
    super(message);
    this.name = 'WriteRequestError';
  }
}

/**
 * The signing device does not chain to the pinned root or the signature does not verify. An owner
 * ignores such a request (no acknowledgement); a sender treats such an acknowledgement as no answer.
 */
export class WriteSignerUnverifiedError extends WriteRequestError {
  constructor() {
    super('write_signer_unverified', 'The signer could not be verified');
    this.name = 'WriteSignerUnverifiedError';
  }
}

/**
 * The signature verifies, but the payload does not open or breaks a rule of the format. An owner
 * answers such a request with `rejected`, reason `invalid`; a sender treats such an
 * acknowledgement as no answer.
 */
export class WriteContentInvalidError extends WriteRequestError {
  constructor() {
    super('write_invalid', 'The content is invalid');
    this.name = 'WriteContentInvalidError';
  }
}
