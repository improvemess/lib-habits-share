import { beforeAll, describe, expect, test } from 'vitest';
import {
  loadLinkLessVectors,
  type LinkLessVectors,
} from '../test-vectors/link-less-sharing.mocks.js';
import { GrantSenderUnverifiedError, GrantUnwrapFailedError } from './friend-grant.errors.js';
import { FriendGrantService } from './friend-grant.service.js';
import type { DevicePublicKeys, GrantSignatureInput, ShareIdentity } from './friend-grant.types.js';
import { ShareIdentityService } from './share-identity.service.js';

const identities = ShareIdentityService.createInstance();
let vectors: LinkLessVectors;
let sharer: ShareIdentity;
let recipient: ShareIdentity;
let shareKey: Buffer;

function vectorService(): FriendGrantService {
  const ephemeral = identities.restoreIdentityOrFail(
    vectors.keys.grantEphemeral.x25519.privateKey,
    vectors.keys.sharer.ed25519.privateKey,
  ).x25519;
  return FriendGrantService.createInstance({
    generateEphemeralKeyPair: () => ephemeral,
    randomNonce: () => Buffer.from(vectors.grant.nonceHex, 'hex'),
  });
}

const service = FriendGrantService.createInstance();

function publicKeysOf(identity: ShareIdentity): {
  x25519PublicKey: Buffer;
  ed25519PublicKey: Buffer;
} {
  return {
    x25519PublicKey: identity.x25519.publicKey,
    ed25519PublicKey: identity.ed25519.publicKey,
  };
}

function signatureInput(): GrantSignatureInput {
  return {
    serverBaseUrl: vectors.grant.server,
    shareId: vectors.grant.shareId,
    keyRevision: vectors.grant.keyRevision,
    recipientFingerprint: vectors.grant.recipientFingerprint,
    grant: vectors.grant.grant,
  };
}

function itemOf(
  overrides: Partial<{
    grant: string;
    shareId: string;
    keyRevision: number;
    senderSignature: string;
  }> = {},
): {
  grant: string;
  shareId: string;
  keyRevision: number;
  senderSignature: string;
} {
  return {
    grant: vectors.grant.grant,
    shareId: vectors.grant.shareId,
    keyRevision: vectors.grant.keyRevision,
    senderSignature: vectors.grant.senderSignature.signature,
    ...overrides,
  };
}

beforeAll(() => {
  vectors = loadLinkLessVectors();
  const restore = (keys: LinkLessVectors['keys']['sharer']): ShareIdentity =>
    identities.restoreIdentityOrFail(keys.x25519.privateKey, keys.ed25519.privateKey);
  sharer = restore(vectors.keys.sharer);
  recipient = restore(vectors.keys.recipient);
  shareKey = Buffer.from(vectors.grant.shareKeyHex, 'hex');
});

describe('wrapShareKey', () => {
  test('produces the exact grant of the spec vector', () => {
    const grant = vectorService().wrapShareKeyOrFail({
      shareKey,
      shareId: vectors.grant.shareId,
      keyRevision: vectors.grant.keyRevision,
      recipient: publicKeysOf(recipient),
    });

    expect(grant).toBe(vectors.grant.grant);
    expect(grant).toHaveLength(126);
  });

  test('uses a fresh ephemeral key and nonce per grant', () => {
    const input = {
      shareKey,
      shareId: vectors.grant.shareId,
      keyRevision: 1,
      recipient: publicKeysOf(recipient),
    };

    expect(service.wrapShareKeyOrFail(input)).not.toBe(service.wrapShareKeyOrFail(input));
  });

  test('returns undefined for a bad share key, recipient key or revision', () => {
    const base = {
      shareKey,
      shareId: vectors.grant.shareId,
      keyRevision: 1,
      recipient: publicKeysOf(recipient),
    };

    expect(service.wrapShareKey({ ...base, shareKey: Buffer.alloc(16) })).toBeUndefined();
    expect(service.wrapShareKey({ ...base, keyRevision: 0 })).toBeUndefined();
    expect(service.wrapShareKey({ ...base, keyRevision: 1.5 })).toBeUndefined();
    expect(
      service.wrapShareKey({ ...base, recipient: { ...base.recipient, x25519PublicKey: 'short' } }),
    ).toBeUndefined();
  });

  test('refuses a low-order recipient key (all-zero shared secret)', () => {
    const lowOrder = { ...publicKeysOf(recipient), x25519PublicKey: Buffer.alloc(32) };

    expect(
      service.wrapShareKey({ shareKey, shareId: 's', keyRevision: 1, recipient: lowOrder }),
    ).toBeUndefined();
  });

  test('OrFail throws without echoing the key', () => {
    const attempt = (): string =>
      service.wrapShareKeyOrFail({
        shareKey: Buffer.alloc(16, 7),
        shareId: 's',
        keyRevision: 1,
        recipient: publicKeysOf(recipient),
      });

    expect(attempt).toThrow(/Cannot seal/);
    expect(attempt).not.toThrow(/0707/);
  });
});

describe('unwrapShareKey', () => {
  test('opens the grant of the spec vector', () => {
    const opened = service.unwrapShareKeyOrFail({
      grant: vectors.grant.grant,
      shareId: vectors.grant.shareId,
      keyRevision: vectors.grant.keyRevision,
      recipient,
    });

    expect(opened.toString('hex')).toBe(vectors.grant.shareKeyHex);
  });

  test('round-trips a freshly sealed grant', () => {
    const grant = service.wrapShareKeyOrFail({
      shareKey,
      shareId: 'share-x',
      keyRevision: 4,
      recipient: publicKeysOf(recipient),
    });

    expect(
      service
        .unwrapShareKey({ grant, shareId: 'share-x', keyRevision: 4, recipient })
        ?.equals(shareKey),
    ).toBe(true);
  });

  test.each([
    ['wrong key revision', { keyRevision: 3 }],
    ['wrong share id', { shareId: '00000000-0000-4000-8000-000000000000' }],
  ])('fails for %s', (_name, override) => {
    const input = {
      grant: vectors.grant.grant,
      shareId: vectors.grant.shareId,
      keyRevision: vectors.grant.keyRevision,
      recipient,
      ...override,
    };

    expect(service.unwrapShareKey(input)).toBeUndefined();
    expect(() => service.unwrapShareKeyOrFail(input)).toThrow(GrantUnwrapFailedError);
  });

  test('fails for every negative case of the spec vectors', () => {
    const fingerprintOfAad = (aad: string): string => aad.split(':').at(-1) ?? '';
    for (const negative of vectors.grant.negative) {
      const [, , , , shareId, revision] = negative.aad.split(':');
      const other =
        negative.recipientPrivateKey === undefined
          ? recipient
          : identities.restoreIdentityOrFail(
              negative.recipientPrivateKey,
              vectors.keys.recipient.ed25519.privateKey,
            );
      const asDevice2 = fingerprintOfAad(negative.aad) === vectors.fingerprint.cases[2]?.canonical;

      const opened = service.unwrapShareKey({
        grant: negative.grant,
        shareId: shareId ?? '',
        keyRevision: Number(revision),
        recipient: asDevice2
          ? identities.restoreIdentityOrFail(
              vectors.keys.recipientDevice2.x25519.privateKey,
              vectors.keys.recipientDevice2.ed25519.privateKey,
            )
          : other,
      });

      expect(opened, negative.name).toBeUndefined();
    }
  });

  test('fails for a grant opened by another device', () => {
    const device2 = identities.restoreIdentityOrFail(
      vectors.keys.recipientDevice2.x25519.privateKey,
      vectors.keys.recipientDevice2.ed25519.privateKey,
    );

    expect(
      service.unwrapShareKey({
        grant: vectors.grant.grant,
        shareId: vectors.grant.shareId,
        keyRevision: vectors.grant.keyRevision,
        recipient: device2,
      }),
    ).toBeUndefined();
  });

  test('rejects wrong prefixes, wrong lengths and an invalid revision', () => {
    const open = (grant: string, keyRevision = vectors.grant.keyRevision): Buffer | undefined =>
      service.unwrapShareKey({ grant, shareId: vectors.grant.shareId, keyRevision, recipient });

    expect(open(`g2.${vectors.grant.grant.slice(3)}`)).toBeUndefined();
    expect(open(vectors.grant.grant.slice(0, -4))).toBeUndefined();
    expect(open(`${vectors.grant.grant}AAAA`)).toBeUndefined();
    expect(open('')).toBeUndefined();
    expect(open(vectors.grant.grant, 0)).toBeUndefined();
  });

  test('rejects an all-zero shared secret (low-order ephemeral key)', () => {
    const bytes = Buffer.from(vectors.grant.grant.slice(3), 'base64url');
    bytes.fill(0, 0, 32);

    expect(
      service.unwrapShareKey({
        grant: `g1.${bytes.toString('base64url')}`,
        shareId: vectors.grant.shareId,
        keyRevision: vectors.grant.keyRevision,
        recipient,
      }),
    ).toBeUndefined();
  });

  test('the error reveals nothing about why', () => {
    const error = new GrantUnwrapFailedError();

    expect(error.code).toBe('grant_unseal_failed');
    expect(error.message).toBe('The grant could not be opened');
  });
});

describe('grant signature', () => {
  test('matches the spec vector byte for byte', () => {
    expect(service.signGrantOrFail({ ...signatureInput(), sender: sharer })).toBe(
      vectors.grant.senderSignature.signature,
    );
  });

  test('verifies against the sender keys, and not for another sender or tampered fields', () => {
    const signature = vectors.grant.senderSignature.signature;
    const verify = (
      override: Partial<GrantSignatureInput> = {},
      sender: DevicePublicKeys = publicKeysOf(sharer),
    ): boolean =>
      service.verifyGrantSignature({ ...signatureInput(), ...override, sender, signature });

    expect(verify()).toBe(true);
    expect(verify({}, publicKeysOf(recipient))).toBe(false);
    expect(verify({ keyRevision: 3 })).toBe(false);
    expect(verify({ shareId: 'other' })).toBe(false);
    expect(verify({ serverBaseUrl: 'https://other.example.org' })).toBe(false);
    expect(verify({ recipientFingerprint: vectors.fingerprint.cases[2]?.canonical ?? '' })).toBe(
      false,
    );
    expect(verify({ grant: `${vectors.grant.grant}A` })).toBe(false);
    expect(verify({ serverBaseUrl: 'nope' })).toBe(false);
    expect(verify({}, { ...publicKeysOf(sharer), x25519PublicKey: 'short' })).toBe(false);
  });

  test('base returns undefined and OrFail throws for an invalid server URL', () => {
    const input = { ...signatureInput(), serverBaseUrl: 'nope', sender: sharer };

    expect(service.signGrant(input)).toBeUndefined();
    expect(() => service.signGrantOrFail(input)).toThrow();
  });
});

describe('openGrant', () => {
  const open = (
    item = itemOf(),
    sender: DevicePublicKeys = publicKeysOf(sharer),
  ): Parameters<FriendGrantService['openGrant']>[0] => ({
    item,
    serverBaseUrl: vectors.grant.server,
    sender,
    recipient,
  });

  test('verifies the signature and unseals the share key', () => {
    expect(service.openGrantOrFail(open()).toString('hex')).toBe(vectors.grant.shareKeyHex);
    expect(service.openGrant(open())?.toString('hex')).toBe(vectors.grant.shareKeyHex);
  });

  test('refuses a grant from an unverifiable sender before unsealing', () => {
    expect(() => service.openGrantOrFail(open(itemOf(), publicKeysOf(recipient)))).toThrow(
      GrantSenderUnverifiedError,
    );
    expect(service.openGrant(open(itemOf({ senderSignature: 'A'.repeat(86) })))).toBeUndefined();
  });

  test('a signed grant that cannot be opened is an unwrap failure, not a sender failure', () => {
    const forged = service.signGrantOrFail({
      ...signatureInput(),
      grant: `g1.${'A'.repeat(123)}`,
      sender: sharer,
    });

    expect(() =>
      service.openGrantOrFail(
        open(itemOf({ grant: `g1.${'A'.repeat(123)}`, senderSignature: forged })),
      ),
    ).toThrow(GrantUnwrapFailedError);
  });

  test('error codes are the spec strings', () => {
    expect(new GrantSenderUnverifiedError().code).toBe('grant_sender_unverified');
  });
});
