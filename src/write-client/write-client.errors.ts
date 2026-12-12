/**
 * No device in the server's list of the friend chains to the pinned root: the key has changed.
 * Block the friend until the user compared fingerprints (spec section 5.5).
 */
export class OwnerKeyChangedError extends Error {
  constructor() {
    super("The friend's keys do not match the pinned keys");
    this.name = 'OwnerKeyChangedError';
  }

  public readonly code = 'peer_key_changed';
}
