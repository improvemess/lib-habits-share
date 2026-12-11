/**
 * A raw 32-byte key, either as a `Buffer` or base64url without padding (43 characters),
 * the way keys appear in habits-server JSON.
 */
export type KeyInput = Buffer | string;

/** A raw 32-byte key pair (X25519 or Ed25519). Keep `privateKey` secret. */
export type KeyPair = {
  privateKey: Buffer;
  publicKey: Buffer;
};

/**
 * The two key pairs of one device identity: X25519 for key agreement (grants) and Ed25519 for
 * signatures. The library stores nothing: the caller keeps the private keys.
 */
export type ShareIdentity = {
  x25519: KeyPair;
  ed25519: KeyPair;
};

/** The public half of a device identity. */
export type DevicePublicKeys = {
  x25519PublicKey: KeyInput;
  ed25519PublicKey: KeyInput;
};

/** The body fields of `POST /api/v1/identities` that prove possession of the Ed25519 key. */
export type IdentityRegistration = {
  x25519PublicKey: string;
  ed25519PublicKey: string;
  signature: string;
};

/** What an identity signs to answer a challenge of habits-server. */
export type ChallengeSignatureInput = {
  serverBaseUrl: string;
  identityId: string;
  challengeId: string;
  nonce: string;
};

/** A device's endorsement by another device of the same person. */
export type DeviceEndorsement = {
  endorserIdentityId: string;
  signature: string;
};

/** One device of a friend, as `GET /api/v1/friendships/{id}` lists it. */
export type PeerDevice = {
  identityId: string;
  x25519PublicKey: string;
  ed25519PublicKey: string;
  fingerprint: string;
  /** `null` for the root device. */
  endorsement: DeviceEndorsement | null;
  state: 'active' | 'expired';
};

/** What the sharer seals: the share key of one share and key revision for one recipient device. */
export type WrapShareKeyInput = {
  /** The 32-byte share key. */
  shareKey: Buffer;
  shareId: string;
  keyRevision: number;
  /** The recipient device's public keys; its fingerprint goes into the AAD. */
  recipient: DevicePublicKeys;
};

/** What the recipient opens: the inbox item's `grant`, `shareId` and `keyRevision`. */
export type UnwrapShareKeyInput = {
  grant: string;
  shareId: string;
  keyRevision: number;
  /** The recipient device's own identity. */
  recipient: ShareIdentity;
};

/** The parts of a grant signature message (spec section 3.4) besides the sender. */
export type GrantSignatureInput = {
  serverBaseUrl: string;
  shareId: string;
  keyRevision: number;
  recipientFingerprint: string;
  grant: string;
};

/** The fields of an inbox item that open a grant. */
export type SealedGrant = {
  grant: string;
  shareId: string;
  keyRevision: number;
  senderSignature: string;
};

export type OpenGrantInput = {
  item: SealedGrant;
  serverBaseUrl: string;
  /** The sender device's public keys, taken from a device list verified against the pinned root. */
  sender: DevicePublicKeys;
  recipient: ShareIdentity;
};
