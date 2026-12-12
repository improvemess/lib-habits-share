import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { DecryptionFailedError } from './crypto.errors.js';
import type { SealedPayload } from './crypto.types.js';

const VERSION_PREFIX = 'v1.';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const ALGORITHM = 'aes-256-gcm';

/**
 * AES-256-GCM sealing matching the Improvemess Habits app's `ShareCipher` byte-for-byte:
 * `v1.` + base64url(12-byte nonce ‖ ciphertext ‖ 16-byte tag), without
 * padding. The AAD binds a payload to the share and context it was sealed
 * for (see `ShareContextService`), so it cannot be replayed elsewhere.
 */
export class ShareCipherService {
  public static createInstance(
    randomNonce: () => Buffer = () => randomBytes(NONCE_BYTES),
  ): ShareCipherService {
    return new ShareCipherService(randomNonce);
  }

  constructor(private readonly randomNonce: () => Buffer = () => randomBytes(NONCE_BYTES)) {}

  public seal(key: Buffer, plaintext: Buffer, aad: Buffer): SealedPayload {
    if (key.length !== KEY_BYTES) {
      throw new Error(`A share key has ${KEY_BYTES} bytes`);
    }
    const nonce = this.randomNonce();
    const cipher = createCipheriv(ALGORITHM, key, nonce);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return VERSION_PREFIX + Buffer.concat([nonce, ciphertext, tag]).toString('base64url');
  }

  public sealText(key: Buffer, plaintext: string, aad: Buffer): SealedPayload {
    return this.seal(key, Buffer.from(plaintext, 'utf8'), aad);
  }

  public open(key: Buffer, sealed: SealedPayload, aad: Buffer): Buffer | undefined {
    try {
      return this.openOrFail(key, sealed, aad);
    } catch {
      return undefined;
    }
  }

  public openOrFail(key: Buffer, sealed: SealedPayload, aad: Buffer): Buffer {
    if (!sealed.startsWith(VERSION_PREFIX)) {
      throw new DecryptionFailedError(`Unknown format: ${sealed.slice(0, 8)}`);
    }
    if (key.length !== KEY_BYTES) {
      throw new DecryptionFailedError(`A share key has ${KEY_BYTES} bytes`);
    }
    const bytes = Buffer.from(sealed.slice(VERSION_PREFIX.length), 'base64url');
    if (bytes.length < NONCE_BYTES + TAG_BYTES) {
      throw new DecryptionFailedError('Payload too short');
    }
    const nonce = bytes.subarray(0, NONCE_BYTES);
    const tag = bytes.subarray(bytes.length - TAG_BYTES);
    const ciphertext = bytes.subarray(NONCE_BYTES, bytes.length - TAG_BYTES);
    try {
      const decipher = createDecipheriv(ALGORITHM, key, nonce);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch (cause) {
      throw new DecryptionFailedError('Wrong key, wrong context or tampered payload', cause);
    }
  }

  public openTextOrFail(key: Buffer, sealed: SealedPayload, aad: Buffer): string {
    return this.openOrFail(key, sealed, aad).toString('utf8');
  }

  /**
   * Opens with the first AAD that authenticates, e.g. the current context
   * followed by a legacy one. Throws the error of the last attempt if none do.
   */
  public openTextWithAnyOrFail(
    key: Buffer,
    sealed: SealedPayload,
    aads: readonly [Buffer, ...Buffer[]],
  ): string {
    let lastError: unknown;
    for (const aad of aads) {
      try {
        return this.openTextOrFail(key, sealed, aad);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }
}
