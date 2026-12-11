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
