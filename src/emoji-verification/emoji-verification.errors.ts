/**
 * The client-side conditions of the emoji verification. In every case show no emojis, warn and do
 * not treat anybody as verified:
 *
 * - `sas_downgraded`: the link or the request promised the verification and the server did not
 *   deliver it. Do not send, or cancel, the request.
 * - `sas_commitment_mismatch`: the revealed value does not match the commitment. Cancel the request
 *   or remove the friendship and drop the pin.
 * - `sas_conflict`: another request or value for a commitment that is already locked. Do not offer
 *   to accept.
 * - `sas_reflection`: the request comes from one of the own identities. Decline it.
 * - `fingerprint_mismatch`: the resolved keys do not match the link. Do not send the request.
 * - `peer_key_changed`: the server shows other keys than the ones that were resolved.
 */
export type SasErrorCode =
  | 'sas_downgraded'
  | 'sas_commitment_mismatch'
  | 'sas_conflict'
  | 'sas_reflection'
  | 'fingerprint_mismatch'
  | 'peer_key_changed';

/** A security rule of the emoji verification failed. Never contains codes, values or keys. */
export class SasError extends Error {
  constructor(public readonly code: SasErrorCode) {
    super(`Emoji verification failed (${code})`);
    this.name = 'SasError';
  }
}
