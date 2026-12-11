import {
  createCipheriv,
  createDecipheriv,
  diffieHellman,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { ShareContextService } from '../share-context/index.js';
import { GrantSenderUnverifiedError, GrantUnwrapFailedError } from './friend-grant.errors.js';
import {
  CONTEXT_PREFIX,
  KEY_BYTES,
  generateRawKeyPair,
  signedMessage,
  toKeyBytes,
  x25519PrivateKeyObject,
  x25519PublicKeyObject,
} from './friend-grant.keys.js';
import type {
  DevicePublicKeys,
  KeyPair,
  ShareIdentity,
  WrapShareKeyInput,
  UnwrapShareKeyInput,
  GrantSignatureInput,
  OpenGrantInput,
} from './friend-grant.types.js';
import { ShareIdentityService } from './share-identity.service.js';

const GRANT_PREFIX = 'g1.';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const GRANT_BYTES = KEY_BYTES + NONCE_BYTES + KEY_BYTES + TAG_BYTES;
const ALGORITHM = 'aes-256-gcm';

/** The randomness a grant needs. Injected so that tests can seal deterministically. */
export type GrantEntropy = {
  generateEphemeralKeyPair: () => KeyPair;
  randomNonce: () => Buffer;
};

const SYSTEM_ENTROPY: GrantEntropy = {
  generateEphemeralKeyPair: () => generateRawKeyPair('x25519'),
  randomNonce: () => randomBytes(NONCE_BYTES),
};

function deriveWrapKey(
  sharedSecret: Buffer,
  ephemeralPublic: Buffer,
  recipientPublic: Buffer,
): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      sharedSecret,
      Buffer.concat([ephemeralPublic, recipientPublic]),
      Buffer.from(`${CONTEXT_PREFIX}:grant:key`, 'utf8'),
      KEY_BYTES,
    ),
  );
}

function isAllZero(bytes: Buffer): boolean {
  return bytes.every((byte) => byte === 0);
}

function isKeyRevision(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

/**
 * Seals a share key to one recipient device (a *grant*, `g1.` + base64url(ephemeral public key ‖
 * nonce ‖ ciphertext ‖ tag)) and opens it again: ephemeral X25519, HKDF-SHA256, AES-256-GCM with
 * the grant AAD from `ShareContextService`. Every grant also carries a detached Ed25519
 * signature of the sender, which a recipient must verify before it unseals or redeems.
 * Byte-compatible with the spec test vectors.
 */
export class FriendGrantService {
  public static createInstance(
    entropy: GrantEntropy = SYSTEM_ENTROPY,
    contextService: ShareContextService = ShareContextService.createInstance(),
    identityService: ShareIdentityService = ShareIdentityService.createInstance(),
  ): FriendGrantService {
    return new FriendGrantService(entropy, contextService, identityService);
  }

  constructor(
    private readonly entropy: GrantEntropy,
    private readonly contextService: ShareContextService,
    private readonly identityService: ShareIdentityService,
  ) {}

  /**
   * The sharer side: seals the 32-byte share key to one recipient device. `undefined` if the key,
   * the recipient keys or the revision are invalid.
   */
  public wrapShareKey(input: WrapShareKeyInput): string | undefined {
    const recipientX = toKeyBytes(input.recipient.x25519PublicKey);
    const recipientFingerprint = this.identityService.computeFingerprint(
      input.recipient.x25519PublicKey,
      input.recipient.ed25519PublicKey,
    );
    if (
      recipientX === undefined ||
      recipientFingerprint === undefined ||
      input.shareKey.length !== KEY_BYTES ||
      !isKeyRevision(input.keyRevision)
    ) {
      return undefined;
    }
    const ephemeral = this.entropy.generateEphemeralKeyPair();
    const nonce = this.entropy.randomNonce();
    try {
      const shared = diffieHellman({
        privateKey: x25519PrivateKeyObject(ephemeral.privateKey),
        publicKey: x25519PublicKeyObject(recipientX),
      });
      if (isAllZero(shared)) return undefined;
      const cipher = createCipheriv(
        ALGORITHM,
        deriveWrapKey(shared, ephemeral.publicKey, recipientX),
        nonce,
      );
      cipher.setAAD(
        this.contextService.grantAad(input.shareId, input.keyRevision, recipientFingerprint),
      );
      const ciphertext = Buffer.concat([cipher.update(input.shareKey), cipher.final()]);
      const bytes = Buffer.concat([ephemeral.publicKey, nonce, ciphertext, cipher.getAuthTag()]);
      return GRANT_PREFIX + bytes.toString('base64url');
    } catch {
      return undefined;
    }
  }

  public wrapShareKeyOrFail(input: WrapShareKeyInput): string {
    const grant = this.wrapShareKey(input);
    if (grant === undefined) {
      throw new Error(
        'Cannot seal the share key: invalid share key, recipient keys or key revision',
      );
    }
    return grant;
  }

  /**
   * The recipient side: opens a grant with the recipient device's own identity. The AAD is built
   * from the inbox item's `shareId` and `keyRevision` and the recipient's own fingerprint. Does
   * not check the sender; use {@link openGrant} for that.
   */
  public unwrapShareKey(input: UnwrapShareKeyInput): Buffer | undefined {
    if (!input.grant.startsWith(GRANT_PREFIX) || !isKeyRevision(input.keyRevision))
      return undefined;
    const bytes = Buffer.from(input.grant.slice(GRANT_PREFIX.length), 'base64url');
    if (bytes.length !== GRANT_BYTES) return undefined;
    const ephemeralPublic = bytes.subarray(0, KEY_BYTES);
    const nonce = bytes.subarray(KEY_BYTES, KEY_BYTES + NONCE_BYTES);
    const ciphertext = bytes.subarray(KEY_BYTES + NONCE_BYTES, GRANT_BYTES - TAG_BYTES);
    const tag = bytes.subarray(GRANT_BYTES - TAG_BYTES);
    const { publicKey, privateKey } = input.recipient.x25519;
    try {
      const shared = diffieHellman({
        privateKey: x25519PrivateKeyObject(privateKey),
        publicKey: x25519PublicKeyObject(ephemeralPublic),
      });
      if (isAllZero(shared)) return undefined;
      const decipher = createDecipheriv(
        ALGORITHM,
        deriveWrapKey(shared, ephemeralPublic, publicKey),
        nonce,
      );
      decipher.setAAD(
        this.contextService.grantAad(
          input.shareId,
          input.keyRevision,
          this.identityService.fingerprintOf(input.recipient),
        ),
      );
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      return undefined;
    }
  }

  public unwrapShareKeyOrFail(input: UnwrapShareKeyInput): Buffer {
    const shareKey = this.unwrapShareKey(input);
    if (shareKey === undefined) throw new GrantUnwrapFailedError();
    return shareKey;
  }

  /** Signs a grant as the sharer's device (`signature` of each entry of `POST .../grants`). */
  public signGrant(input: GrantSignatureInput & { sender: ShareIdentity }): string | undefined {
    const message = this.grantMessage(input, this.identityService.fingerprintOf(input.sender));
    return message === undefined ? undefined : this.identityService.signWith(input.sender, message);
  }

  public signGrantOrFail(input: GrantSignatureInput & { sender: ShareIdentity }): string {
    const signature = this.signGrant(input);
    if (signature === undefined) throw new Error('The server base URL is not a valid http(s) URL');
    return signature;
  }

  /** Checks a grant's sender signature against the sender's (pinned, verified) public keys. */
  public verifyGrantSignature(
    input: GrantSignatureInput & { sender: DevicePublicKeys; signature: string },
  ): boolean {
    const senderFingerprint = this.identityService.computeFingerprint(
      input.sender.x25519PublicKey,
      input.sender.ed25519PublicKey,
    );
    const message =
      senderFingerprint === undefined ? undefined : this.grantMessage(input, senderFingerprint);
    return (
      message !== undefined &&
      this.identityService.verifyWith(input.sender.ed25519PublicKey, message, input.signature)
    );
  }

  /**
   * Verifies the sender signature first and only then unseals, in the order the spec demands.
   * `undefined` if either fails; use {@link openGrantOrFail} to tell the two apart.
   */
  public openGrant(input: OpenGrantInput): Buffer | undefined {
    try {
      return this.openGrantOrFail(input);
    } catch {
      return undefined;
    }
  }

  /** @throws GrantSenderUnverifiedError if the signature fails, GrantUnwrapFailedError if the grant cannot be opened. */
  public openGrantOrFail(input: OpenGrantInput): Buffer {
    const verified = this.verifyGrantSignature({
      sender: input.sender,
      serverBaseUrl: input.serverBaseUrl,
      shareId: input.item.shareId,
      keyRevision: input.item.keyRevision,
      recipientFingerprint: this.identityService.fingerprintOf(input.recipient),
      grant: input.item.grant,
      signature: input.item.senderSignature,
    });
    if (!verified) throw new GrantSenderUnverifiedError();
    return this.unwrapShareKeyOrFail({
      grant: input.item.grant,
      shareId: input.item.shareId,
      keyRevision: input.item.keyRevision,
      recipient: input.recipient,
    });
  }

  private grantMessage(input: GrantSignatureInput, senderFingerprint: string): Buffer | undefined {
    const server = this.identityService.normalizeServerBaseUrl(input.serverBaseUrl);
    if (server === undefined) return undefined;
    return signedMessage(
      'grant-sig',
      server,
      input.shareId,
      String(input.keyRevision),
      senderFingerprint,
      input.recipientFingerprint,
      input.grant,
    );
  }
}
