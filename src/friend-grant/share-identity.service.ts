import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import {
  CONTEXT_PREFIX,
  KEY_BYTES,
  ed25519PrivateKeyObject,
  ed25519PublicKeyObject,
  rawPublicKey,
  signedMessage,
  toKeyBytes,
  x25519PrivateKeyObject,
} from './friend-grant.keys.js';
import type {
  ChallengeSignatureInput,
  DevicePublicKeys,
  IdentityRegistration,
  KeyInput,
  KeyPair,
  PeerDevice,
  ShareIdentity,
} from './friend-grant.types.js';

const FINGERPRINT_GROUPS = 12;
const FINGERPRINT_DIGITS = FINGERPRINT_GROUPS * 5;
const SIGNATURE_BYTES = 64;
const BASE64URL_SIGNATURE = /^[A-Za-z0-9_-]{86}$/;

function sha256(...parts: Buffer[]): Buffer {
  return createHash('sha256').update(Buffer.concat(parts)).digest();
}

function toKeyPair(
  privateKey: Buffer,
  toObject: (raw: Buffer) => ReturnType<typeof x25519PrivateKeyObject>,
): KeyPair {
  return { privateKey, publicKey: rawPublicKey(toObject(privateKey)) };
}

/**
 * Device identities for link-less sharing: an X25519 key pair (key agreement, used for grants)
 * and an Ed25519 key pair (signatures), the fingerprint (safety number) that covers both, and the
 * signed messages habits-server verifies (registration, challenge, endorsement). Everything is
 * byte-compatible with the spec test vectors (habits-server `docs/link-less-sharing.md`). Keys
 * are passed in and out as parameters; the library stores nothing.
 */
export class ShareIdentityService {
  public static createInstance(): ShareIdentityService {
    return new ShareIdentityService();
  }

  /** Generates a fresh identity. Keep the private keys secret and store them yourself. */
  public generateIdentity(): ShareIdentity {
    const x = generateKeyPairSync('x25519');
    const ed = generateKeyPairSync('ed25519');
    const rawPrivate = (key: typeof x.privateKey): Buffer =>
      Buffer.from(key.export({ format: 'jwk' }).d ?? '', 'base64url');
    return {
      x25519: { privateKey: rawPrivate(x.privateKey), publicKey: rawPublicKey(x.privateKey) },
      ed25519: { privateKey: rawPrivate(ed.privateKey), publicKey: rawPublicKey(ed.privateKey) },
    };
  }

  /** Rebuilds an identity from its two stored private keys (32 raw bytes each). */
  public restoreIdentity(
    x25519PrivateKey: KeyInput,
    ed25519PrivateKey: KeyInput,
  ): ShareIdentity | undefined {
    const x = toKeyBytes(x25519PrivateKey);
    const ed = toKeyBytes(ed25519PrivateKey);
    if (x === undefined || ed === undefined) return undefined;
    return {
      x25519: toKeyPair(Buffer.from(x), x25519PrivateKeyObject),
      ed25519: toKeyPair(Buffer.from(ed), ed25519PrivateKeyObject),
    };
  }

  public restoreIdentityOrFail(
    x25519PrivateKey: KeyInput,
    ed25519PrivateKey: KeyInput,
  ): ShareIdentity {
    const identity = this.restoreIdentity(x25519PrivateKey, ed25519PrivateKey);
    if (identity === undefined) {
      throw new Error(`Cannot restore the identity: a private key must have ${KEY_BYTES} bytes`);
    }
    return identity;
  }

  /**
   * The canonical fingerprint (60 digits) of an identity's two public keys. `undefined` if a key
   * is not 32 bytes.
   */
  public computeFingerprint(
    x25519PublicKey: KeyInput,
    ed25519PublicKey: KeyInput,
  ): string | undefined {
    const x = toKeyBytes(x25519PublicKey);
    const ed = toKeyBytes(ed25519PublicKey);
    if (x === undefined || ed === undefined) return undefined;
    const enc = Buffer.concat([
      Buffer.from(`${CONTEXT_PREFIX}:fingerprint`, 'utf8'),
      Buffer.from([0]),
      x,
      ed,
    ]);
    const digest = Buffer.concat([sha256(enc, Buffer.from([0])), sha256(enc, Buffer.from([1]))]);
    let canonical = '';
    for (let group = 0; group < FINGERPRINT_GROUPS; group += 1) {
      const value = digest.readUIntBE(5 * group, 5) % 100000;
      canonical += value.toString().padStart(5, '0');
    }
    return canonical;
  }

  public computeFingerprintOrFail(x25519PublicKey: KeyInput, ed25519PublicKey: KeyInput): string {
    const fingerprint = this.computeFingerprint(x25519PublicKey, ed25519PublicKey);
    if (fingerprint === undefined) {
      throw new Error(`Cannot compute the fingerprint: a public key must have ${KEY_BYTES} bytes`);
    }
    return fingerprint;
  }

  public fingerprintOf(identity: ShareIdentity): string {
    return this.computeFingerprintOrFail(identity.x25519.publicKey, identity.ed25519.publicKey);
  }

  /**
   * Normalizes what a user typed or pasted (spaces, dashes) to the canonical 60 digits.
   * `undefined` if it is not a fingerprint.
   */
  public normalizeFingerprint(input: string): string | undefined {
    const canonical = input.replace(/[\s-]/g, '');
    return new RegExp(`^\\d{${FINGERPRINT_DIGITS}}$`).test(canonical) ? canonical : undefined;
  }

  public normalizeFingerprintOrFail(input: string): string {
    const canonical = this.normalizeFingerprint(input);
    if (canonical === undefined) {
      throw new Error(`A fingerprint has ${FINGERPRINT_DIGITS} digits`);
    }
    return canonical;
  }

  /** The 12 groups of 5 digits separated by one space, for display (6 groups per line). */
  public formatFingerprint(fingerprint: string): string | undefined {
    const canonical = this.normalizeFingerprint(fingerprint);
    return canonical?.match(/\d{5}/g)?.join(' ');
  }

  public formatFingerprintOrFail(fingerprint: string): string {
    const display = this.formatFingerprint(fingerprint);
    if (display === undefined) throw new Error(`A fingerprint has ${FINGERPRINT_DIGITS} digits`);
    return display;
  }

  /**
   * The habits-server base URL as signed messages contain it: scheme and host in lowercase,
   * default port omitted, base path kept, no trailing slash. `undefined` for anything that is
   * not an http(s) URL without credentials, query or fragment.
   */
  public normalizeServerBaseUrl(serverBaseUrl: string): string | undefined {
    let url: URL;
    try {
      url = new URL(serverBaseUrl.trim());
    } catch {
      return undefined;
    }
    const hasExtras =
      url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '';
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || hasExtras) return undefined;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  }

  public normalizeServerBaseUrlOrFail(serverBaseUrl: string): string {
    const normalized = this.normalizeServerBaseUrl(serverBaseUrl);
    if (normalized === undefined) throw new Error('The server base URL is not a valid http(s) URL');
    return normalized;
  }

  /** The proof of possession for `POST /api/v1/identities`: both public keys and a signature. */
  public signRegistration(
    identity: ShareIdentity,
    serverBaseUrl: string,
  ): IdentityRegistration | undefined {
    const server = this.normalizeServerBaseUrl(serverBaseUrl);
    if (server === undefined) return undefined;
    const x25519PublicKey = identity.x25519.publicKey.toString('base64url');
    const ed25519PublicKey = identity.ed25519.publicKey.toString('base64url');
    const message = signedMessage('register', server, x25519PublicKey, ed25519PublicKey);
    return { x25519PublicKey, ed25519PublicKey, signature: this.signWith(identity, message) };
  }

  public signRegistrationOrFail(
    identity: ShareIdentity,
    serverBaseUrl: string,
  ): IdentityRegistration {
    const registration = this.signRegistration(identity, serverBaseUrl);
    if (registration === undefined)
      throw new Error('The server base URL is not a valid http(s) URL');
    return registration;
  }

  public verifyRegistration(registration: IdentityRegistration, serverBaseUrl: string): boolean {
    const server = this.normalizeServerBaseUrl(serverBaseUrl);
    if (server === undefined) return false;
    const message = signedMessage(
      'register',
      server,
      registration.x25519PublicKey,
      registration.ed25519PublicKey,
    );
    return this.verifyWith(registration.ed25519PublicKey, message, registration.signature);
  }

  /** Signs a challenge of habits-server (`POST /api/v1/identities/sessions`). */
  public signChallenge(
    identity: ShareIdentity,
    input: ChallengeSignatureInput,
  ): string | undefined {
    const message = this.challengeMessage(input);
    return message === undefined ? undefined : this.signWith(identity, message);
  }

  public signChallengeOrFail(identity: ShareIdentity, input: ChallengeSignatureInput): string {
    const signature = this.signChallenge(identity, input);
    if (signature === undefined) throw new Error('The server base URL is not a valid http(s) URL');
    return signature;
  }

  public verifyChallenge(
    ed25519PublicKey: KeyInput,
    input: ChallengeSignatureInput,
    signature: string,
  ): boolean {
    const message = this.challengeMessage(input);
    return message !== undefined && this.verifyWith(ed25519PublicKey, message, signature);
  }

  /** An existing device endorses a new one (`endorsement.signature` of `POST /api/v1/identities`). */
  public signEndorsement(
    endorser: ShareIdentity,
    serverBaseUrl: string,
    endorsedFingerprint: string,
  ): string | undefined {
    const server = this.normalizeServerBaseUrl(serverBaseUrl);
    if (server === undefined) return undefined;
    const message = signedMessage(
      'endorse',
      server,
      this.fingerprintOf(endorser),
      endorsedFingerprint,
    );
    return this.signWith(endorser, message);
  }

  public signEndorsementOrFail(
    endorser: ShareIdentity,
    serverBaseUrl: string,
    endorsedFingerprint: string,
  ): string {
    const signature = this.signEndorsement(endorser, serverBaseUrl, endorsedFingerprint);
    if (signature === undefined) throw new Error('The server base URL is not a valid http(s) URL');
    return signature;
  }

  public verifyEndorsement(
    endorser: DevicePublicKeys,
    serverBaseUrl: string,
    endorsedFingerprint: string,
    signature: string,
  ): boolean {
    const server = this.normalizeServerBaseUrl(serverBaseUrl);
    const endorserFingerprint = this.computeFingerprint(
      endorser.x25519PublicKey,
      endorser.ed25519PublicKey,
    );
    if (server === undefined || endorserFingerprint === undefined) return false;
    const message = signedMessage('endorse', server, endorserFingerprint, endorsedFingerprint);
    return this.verifyWith(endorser.ed25519PublicKey, message, signature);
  }

  /**
   * Checks a friend's device list on the client, never trusting the server: the device whose
   * keys equal the pinned root is verified, and every device whose endorsement chain leads to a
   * verified one is too. Returns the verified devices (any `state`) with the fingerprint
   * recomputed from their keys; unverifiable devices are left out.
   */
  public verifyPeerDevices(
    serverBaseUrl: string,
    pinnedRoot: DevicePublicKeys,
    devices: PeerDevice[],
  ): PeerDevice[] {
    const rootX = toKeyBytes(pinnedRoot.x25519PublicKey);
    const rootEd = toKeyBytes(pinnedRoot.ed25519PublicKey);
    if (rootX === undefined || rootEd === undefined) return [];

    const candidates = devices.flatMap((device): PeerDevice[] => {
      const fingerprint = this.computeFingerprint(device.x25519PublicKey, device.ed25519PublicKey);
      return fingerprint === undefined ? [] : [{ ...device, fingerprint }];
    });
    const verified = candidates.filter(
      (device) =>
        toKeyBytes(device.x25519PublicKey)?.equals(rootX) === true &&
        toKeyBytes(device.ed25519PublicKey)?.equals(rootEd) === true,
    );
    let grew = verified.length > 0;
    while (grew) {
      grew = false;
      for (const device of candidates) {
        const { endorsement } = device;
        if (endorsement === null || verified.includes(device)) continue;
        const endorser = verified.find((v) => v.identityId === endorsement.endorserIdentityId);
        if (
          endorser !== undefined &&
          this.verifyEndorsement(endorser, serverBaseUrl, device.fingerprint, endorsement.signature)
        ) {
          verified.push(device);
          grew = true;
        }
      }
    }
    return verified;
  }

  /** Signs with the identity's Ed25519 key; base64url, 86 characters. */
  public signWith(identity: ShareIdentity, message: Buffer): string {
    const key = ed25519PrivateKeyObject(identity.ed25519.privateKey);
    return sign(null, message, key).toString('base64url');
  }

  /** Verifies a detached Ed25519 signature (base64url) with a raw public key. */
  public verifyWith(ed25519PublicKey: KeyInput, message: Buffer, signature: string): boolean {
    const publicKey = toKeyBytes(ed25519PublicKey);
    if (publicKey === undefined || !BASE64URL_SIGNATURE.test(signature)) return false;
    const raw = Buffer.from(signature, 'base64url');
    if (raw.length !== SIGNATURE_BYTES) return false;
    try {
      return verify(null, message, ed25519PublicKeyObject(publicKey), raw);
    } catch {
      return false;
    }
  }

  private challengeMessage(input: ChallengeSignatureInput): Buffer | undefined {
    const server = this.normalizeServerBaseUrl(input.serverBaseUrl);
    if (server === undefined) return undefined;
    return signedMessage('auth', server, input.identityId, input.challengeId, input.nonce);
  }
}
