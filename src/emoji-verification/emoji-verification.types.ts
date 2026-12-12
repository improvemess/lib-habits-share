import type { SasEmoji } from './emoji-verification.table.js';

/** The `sas` object of a friend request (habits-server docs/link-less-sharing.md, section 9.7). */
export type SasExchange = {
  commitment: string;
  requesterNonce: string | undefined;
  /** The reveal: `undefined` until the issuer sent its value. */
  issuerNonce: string | undefined;
};

export type SasCommitmentInput = {
  serverBaseUrl: string;
  /** Canonical 60 digits, computed by the client from the issuer's public keys. */
  issuerFingerprint: string;
  issuerNonce: string;
};

export type SasEmojiInput = SasCommitmentInput & {
  code: string;
  requesterFingerprint: string;
  requesterNonce: string;
};

export type SasEmojiResult = {
  /** Store these with the pin: the comparison can then happen at any later time. */
  indices: number[];
  /** The seven emojis, in the order to show them. */
  emojis: SasEmoji[];
};

/** A fresh issuer value and its commitment, before the friend code exists. */
export type SasIssuerDraft = SasCommitmentInput & {
  commitment: string;
};

/** The one request an issuer value is locked to. */
export type SasLock = {
  requesterFingerprint: string;
  requesterNonce: string;
};

/**
 * What the issuer stores per friend code, as plain JSON. `issuerNonce` is secret until it is
 * revealed; keep the record with the private keys and out of exports.
 */
export type SasIssuerRecord = SasIssuerDraft & {
  code: string;
  /** Expiry of the friend code. See `issuerRecordKeepUntil`. */
  expiresAt: string;
  lock?: SasLock | undefined;
};

/** Durable storage of the issuer's records, implemented by the caller. */
export type SasLockStore = {
  /**
   * Atomically (compare-and-set): find the record with this `commitment`, set `lock` if it has
   * none (`lockIssuerRecord` does that), persist, and return the record as stored. An existing lock
   * must never be replaced. Return `undefined` if there is no such record, and reject if the lock
   * could not be stored durably: nothing is revealed then.
   */
  lockOnce(commitment: string, lock: SasLock): Promise<SasIssuerRecord | undefined>;
};

/** The public keys of the other side as habits-server returns them. */
export type SasPeerKeys = {
  x25519PublicKey: string;
  ed25519PublicKey: string;
};

/** The parts of a friend request the verification needs; `FriendRequest` fits. */
export type SasFriendRequest = {
  state: string;
  peer: SasPeerKeys;
  sas?: SasExchange | undefined;
};

/**
 * Why only the 60 digits of the two fingerprints can be compared. Always tell the user:
 *
 * - `not-offered` (requester): the friend code carries no commitment (older issuer or server).
 * - `no-verification` (issuer): the request has no `sas` (older requester, or the server stripped it).
 * - `no-requester-value` (issuer): the request has no valid value of the requester.
 * - `unknown-commitment` (issuer): the commitment was not created here (other device, or tampering).
 * - `not-revealed` (requester): accepted without a reveal; the emoji check did not happen.
 */
export type SasDigitsReason =
  'not-offered' | 'no-verification' | 'no-requester-value' | 'unknown-commitment' | 'not-revealed';

export type SasIssuerOutcome = {
  /** Recomputed from the requester's keys. After accepting, the pinned keys must still match it. */
  requesterFingerprint: string;
} & (({ status: 'emojis' } & SasEmojiResult) | { status: 'digits'; reason: SasDigitsReason });

export type SasRevealOptions = {
  /** Every fingerprint of the own person or account: requests from them are rejected (reflection). */
  ownFingerprints: readonly string[];
  lockStore: SasLockStore;
};

/** What the requester stores before it sends the request, as plain JSON. */
export type SasRequesterRecord = {
  serverBaseUrl: string;
  code: string;
  commitment: string;
  requesterNonce: string;
  issuer: SasPeerKeys & { fingerprint: string };
};

export type SasRequestInput = {
  serverBaseUrl: string;
  code: string;
  /** The resolved code, freshly read with `resolveFriendCode`. */
  resolved: { issuer: SasPeerKeys; sasCommitment?: string | undefined };
  /** `sas` of the parsed friends link. */
  linkSas?: boolean | undefined;
  /** `fingerprint` of the parsed friends link. */
  linkFingerprint?: string | undefined;
};

export type SasRequestPreparation =
  { status: 'emojis'; record: SasRequesterRecord } | { status: 'digits'; reason: SasDigitsReason };

export type SasRequesterOutcome =
  | ({ status: 'emojis' } & SasEmojiResult)
  | { status: 'waiting' }
  | { status: 'digits'; reason: SasDigitsReason };
