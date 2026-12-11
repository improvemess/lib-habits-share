import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from 'node:crypto';
import type { KeyInput, KeyPair } from './friend-grant.types.js';

export const KEY_BYTES = 32;
export const CONTEXT_PREFIX = 'improvemess-habits-share:v1';

/** `improvemess-habits-share:v1:<label>` followed by the fields, joined by single LF bytes. */
export function signedMessage(label: string, ...fields: string[]): Buffer {
  return Buffer.from([`${CONTEXT_PREFIX}:${label}`, ...fields].join('\n'), 'utf8');
}

const PKCS8_X25519 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_X25519 = Buffer.from('302a300506032b656e032100', 'hex');
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
const BASE64URL_KEY = /^[A-Za-z0-9_-]{43}$/;

/** Returns the 32 raw bytes of a key, or `undefined` if it is not exactly that. */
export function toKeyBytes(key: KeyInput): Buffer | undefined {
  if (typeof key === 'string') {
    return BASE64URL_KEY.test(key) ? Buffer.from(key, 'base64url') : undefined;
  }
  return key.length === KEY_BYTES ? key : undefined;
}

export function x25519PrivateKeyObject(raw: Buffer): KeyObject {
  return createPrivateKey({
    key: Buffer.concat([PKCS8_X25519, raw]),
    format: 'der',
    type: 'pkcs8',
  });
}

export function ed25519PrivateKeyObject(raw: Buffer): KeyObject {
  return createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519, raw]),
    format: 'der',
    type: 'pkcs8',
  });
}

export function x25519PublicKeyObject(raw: Buffer): KeyObject {
  return createPublicKey({ key: Buffer.concat([SPKI_X25519, raw]), format: 'der', type: 'spki' });
}

export function ed25519PublicKeyObject(raw: Buffer): KeyObject {
  return createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: 'der', type: 'spki' });
}

/** The raw 32-byte public key that belongs to a key object. */
export function rawPublicKey(privateKey: KeyObject): Buffer {
  const jwk = createPublicKey(privateKey).export({ format: 'jwk' });
  return Buffer.from(jwk.x ?? '', 'base64url');
}

export function generateRawKeyPair(type: 'x25519' | 'ed25519'): KeyPair {
  const { privateKey } =
    type === 'x25519' ? generateKeyPairSync('x25519') : generateKeyPairSync('ed25519');
  return {
    privateKey: Buffer.from(privateKey.export({ format: 'jwk' }).d ?? '', 'base64url'),
    publicKey: rawPublicKey(privateKey),
  };
}
