import { beforeAll, describe, expect, test } from 'vitest';
import {
  loadLinkLessVectors,
  type LinkLessVectors,
} from '../test-vectors/link-less-sharing.mocks.js';
import type { PeerDevice, ShareIdentity } from './friend-grant.types.js';
import { ShareIdentityService } from './share-identity.service.js';

const service = ShareIdentityService.createInstance();
let vectors: LinkLessVectors;

function identityOf(name: 'sharer' | 'recipient' | 'recipientDevice2'): ShareIdentity {
  const keys = vectors.keys[name];
  return service.restoreIdentityOrFail(keys.x25519.privateKey, keys.ed25519.privateKey);
}

beforeAll(() => {
  vectors = loadLinkLessVectors();
});

describe('generateIdentity and restoreIdentity', () => {
  test('generates 32-byte key pairs that restore to the same public keys', () => {
    const identity = service.generateIdentity();

    const restored = service.restoreIdentityOrFail(
      identity.x25519.privateKey,
      identity.ed25519.privateKey.toString('base64url'),
    );

    expect(identity.x25519.publicKey).toHaveLength(32);
    expect(restored.x25519.publicKey.equals(identity.x25519.publicKey)).toBe(true);
    expect(restored.ed25519.publicKey.equals(identity.ed25519.publicKey)).toBe(true);
  });

  test('generates a different identity every time', () => {
    expect(
      service
        .generateIdentity()
        .x25519.publicKey.equals(service.generateIdentity().x25519.publicKey),
    ).toBe(false);
  });

  test('restores the test vector keys to their published public keys', () => {
    const identity = identityOf('sharer');

    expect(identity.x25519.publicKey.toString('base64url')).toBe(
      vectors.keys.sharer.x25519.publicKey,
    );
    expect(identity.ed25519.publicKey.toString('base64url')).toBe(
      vectors.keys.sharer.ed25519.publicKey,
    );
  });

  test('restoreIdentity returns undefined for a key of the wrong length', () => {
    expect(
      service.restoreIdentity('short', vectors.keys.sharer.ed25519.privateKey),
    ).toBeUndefined();
    expect(service.restoreIdentity(Buffer.alloc(31), Buffer.alloc(32))).toBeUndefined();
  });

  test('restoreIdentityOrFail throws without echoing the key', () => {
    expect(() => service.restoreIdentityOrFail('secret-ish', Buffer.alloc(32))).toThrow(/32 bytes/);
    expect(() => service.restoreIdentityOrFail('secret-ish', Buffer.alloc(32))).not.toThrow(
      /secret-ish/,
    );
  });
});

describe('fingerprint', () => {
  test.each(['sharer', 'recipient', 'recipientDevice2'])(
    'matches the spec vector for %s',
    (name) => {
      const expected = vectors.fingerprint.cases.find((c) => c.name === name);

      const canonical = service.computeFingerprint(
        expected?.x25519PublicKey ?? '',
        expected?.ed25519PublicKey ?? '',
      );

      expect(canonical).toBe(expected?.canonical);
      expect(service.formatFingerprint(canonical ?? '')).toBe(expected?.display);
    },
  );

  test('accepts raw buffers as well as base64url strings', () => {
    const sharer = identityOf('sharer');

    expect(service.fingerprintOf(sharer)).toBe(vectors.fingerprint.cases[0]?.canonical);
  });

  test('depends on the order of the two keys', () => {
    const recipient = vectors.keys.recipient;

    expect(
      service.computeFingerprint(recipient.ed25519.publicKey, recipient.x25519.publicKey),
    ).toBe(vectors.fingerprint.swappedKeyOrderCanonical);
  });

  test('computeFingerprint returns undefined for a key that is not 32 bytes', () => {
    expect(service.computeFingerprint(Buffer.alloc(31), Buffer.alloc(32))).toBeUndefined();
    expect(service.computeFingerprint('!'.repeat(43), 'a'.repeat(43))).toBeUndefined();
  });

  test('computeFingerprintOrFail throws for a bad key', () => {
    expect(() => service.computeFingerprintOrFail(Buffer.alloc(3), Buffer.alloc(32))).toThrow(
      /32 bytes/,
    );
  });

  test('normalizes what a user typed, ignoring spaces and dashes', () => {
    const { canonical, display } = vectors.fingerprint.cases[0] ?? { canonical: '', display: '' };

    expect(service.normalizeFingerprint(display)).toBe(canonical);
    expect(service.normalizeFingerprint(display.replace(/ /g, '-'))).toBe(canonical);
    expect(service.normalizeFingerprintOrFail(` ${canonical}\n`)).toBe(canonical);
  });

  test('rejects a fingerprint of the wrong shape', () => {
    expect(service.normalizeFingerprint('12345')).toBeUndefined();
    expect(service.normalizeFingerprint('a'.repeat(60))).toBeUndefined();
    expect(service.formatFingerprint('12345')).toBeUndefined();
    expect(() => service.normalizeFingerprintOrFail('12345')).toThrow(/60 digits/);
    expect(() => service.formatFingerprintOrFail('12345')).toThrow(/60 digits/);
  });

  test('formatFingerprintOrFail returns the spaced form', () => {
    const { canonical, display } = vectors.fingerprint.cases[0] ?? { canonical: '', display: '' };

    expect(service.formatFingerprintOrFail(canonical)).toBe(display);
  });
});

describe('normalizeServerBaseUrl', () => {
  test.each([
    ['https://Habits.Example.com/habits/', 'https://habits.example.com/habits'],
    ['https://habits.example.com:443', 'https://habits.example.com'],
    ['http://localhost:8080/', 'http://localhost:8080'],
    ['https://habits.example.com:8443/a/b//', 'https://habits.example.com:8443/a/b'],
  ])('normalizes %s', (input, expected) => {
    expect(service.normalizeServerBaseUrl(input)).toBe(expected);
  });

  test.each([
    'not a url',
    'ftp://example.com',
    'https://u:p@example.com',
    'https://e.com/?q=1',
    'https://e.com/#f',
  ])('rejects %s', (input) => {
    expect(service.normalizeServerBaseUrl(input)).toBeUndefined();
  });

  test('OrFail throws for an invalid URL', () => {
    expect(() => service.normalizeServerBaseUrlOrFail('nope')).toThrow(/valid http\(s\) URL/);
    expect(service.normalizeServerBaseUrlOrFail('https://a.example/')).toBe('https://a.example');
  });
});

describe('registration proof', () => {
  test('matches the spec vector byte for byte', () => {
    const registration = service.signRegistrationOrFail(
      identityOf('recipient'),
      vectors.registration.server,
    );

    expect(registration).toEqual({
      x25519PublicKey: vectors.registration.x25519PublicKey,
      ed25519PublicKey: vectors.registration.ed25519PublicKey,
      signature: vectors.registration.signature,
    });
    expect(service.verifyRegistration(registration, vectors.registration.server)).toBe(true);
  });

  test('does not verify on another server or with a tampered key', () => {
    const registration = service.signRegistrationOrFail(
      identityOf('recipient'),
      vectors.registration.server,
    );

    expect(service.verifyRegistration(registration, 'https://other.example.org')).toBe(false);
    expect(service.verifyRegistration(registration, 'not a url')).toBe(false);
    expect(
      service.verifyRegistration(
        { ...registration, x25519PublicKey: vectors.keys.sharer.x25519.publicKey },
        vectors.registration.server,
      ),
    ).toBe(false);
  });

  test('base returns undefined and OrFail throws for an invalid server URL', () => {
    expect(service.signRegistration(identityOf('sharer'), 'nope')).toBeUndefined();
    expect(() => service.signRegistrationOrFail(identityOf('sharer'), 'nope')).toThrow();
  });
});

describe('challenge signature', () => {
  const input = (): Parameters<ShareIdentityService['signChallenge']>[1] => ({
    serverBaseUrl: vectors.challenge.server,
    identityId: vectors.challenge.identityId,
    challengeId: vectors.challenge.challengeId,
    nonce: vectors.challenge.nonce,
  });

  test('matches the spec vector byte for byte', () => {
    expect(service.signChallengeOrFail(identityOf('recipient'), input())).toBe(
      vectors.challenge.signature,
    );
  });

  test('verifies, but not as a replay on another server', () => {
    expect(
      service.verifyChallenge(
        vectors.challenge.signerEd25519PublicKey,
        input(),
        vectors.challenge.signature,
      ),
    ).toBe(true);
    expect(
      service.verifyChallenge(
        vectors.challenge.signerEd25519PublicKey,
        { ...input(), serverBaseUrl: 'https://other.example.org' },
        vectors.challenge.signature,
      ),
    ).toBe(false);
  });

  test('rejects malformed signatures and keys without throwing', () => {
    const key = vectors.challenge.signerEd25519PublicKey;

    expect(service.verifyChallenge(key, input(), 'short')).toBe(false);
    expect(service.verifyChallenge(key, input(), 'A'.repeat(86))).toBe(false);
    expect(service.verifyChallenge('short', input(), vectors.challenge.signature)).toBe(false);
    expect(
      service.verifyChallenge(
        key,
        { ...input(), serverBaseUrl: 'nope' },
        vectors.challenge.signature,
      ),
    ).toBe(false);
  });

  test('base returns undefined and OrFail throws for an invalid server URL', () => {
    const bad = { ...input(), serverBaseUrl: 'nope' };

    expect(service.signChallenge(identityOf('recipient'), bad)).toBeUndefined();
    expect(() => service.signChallengeOrFail(identityOf('recipient'), bad)).toThrow();
  });
});

describe('endorsement', () => {
  test('matches the spec vector byte for byte and verifies', () => {
    const recipient = identityOf('recipient');

    const signature = service.signEndorsementOrFail(
      recipient,
      vectors.endorsement.server,
      vectors.endorsement.endorsedFingerprint,
    );

    expect(signature).toBe(vectors.endorsement.signature);
    expect(
      service.verifyEndorsement(
        {
          x25519PublicKey: recipient.x25519.publicKey,
          ed25519PublicKey: recipient.ed25519.publicKey,
        },
        vectors.endorsement.server,
        vectors.endorsement.endorsedFingerprint,
        signature,
      ),
    ).toBe(true);
  });

  test('does not verify for another endorsed device or an invalid server', () => {
    const recipient = identityOf('recipient');
    const keys = {
      x25519PublicKey: recipient.x25519.publicKey,
      ed25519PublicKey: recipient.ed25519.publicKey,
    };

    expect(
      service.verifyEndorsement(
        keys,
        vectors.endorsement.server,
        vectors.endorsement.endorserFingerprint,
        vectors.endorsement.signature,
      ),
    ).toBe(false);
    expect(
      service.verifyEndorsement(
        keys,
        'nope',
        vectors.endorsement.endorsedFingerprint,
        vectors.endorsement.signature,
      ),
    ).toBe(false);
    expect(
      service.verifyEndorsement(
        { x25519PublicKey: 'short', ed25519PublicKey: keys.ed25519PublicKey },
        vectors.endorsement.server,
        vectors.endorsement.endorsedFingerprint,
        vectors.endorsement.signature,
      ),
    ).toBe(false);
  });

  test('base returns undefined and OrFail throws for an invalid server URL', () => {
    expect(service.signEndorsement(identityOf('recipient'), 'nope', 'x')).toBeUndefined();
    expect(() => service.signEndorsementOrFail(identityOf('recipient'), 'nope', 'x')).toThrow();
  });
});

describe('verifyPeerDevices', () => {
  const server = (): string => vectors.endorsement.server;

  function device(
    identityId: string,
    id: ShareIdentity,
    endorsement: PeerDevice['endorsement'],
  ): PeerDevice {
    return {
      identityId,
      x25519PublicKey: id.x25519.publicKey.toString('base64url'),
      ed25519PublicKey: id.ed25519.publicKey.toString('base64url'),
      fingerprint: 'server-claim',
      endorsement,
      state: 'active',
    };
  }

  test('accepts the root and a device endorsed by it, with recomputed fingerprints', () => {
    const root = identityOf('recipient');
    const second = identityOf('recipientDevice2');
    const devices = [
      device('root', root, null),
      device('d2', second, {
        endorserIdentityId: 'root',
        signature: vectors.endorsement.signature,
      }),
    ];

    const verified = service.verifyPeerDevices(
      server(),
      {
        x25519PublicKey: root.x25519.publicKey,
        ed25519PublicKey: root.ed25519.publicKey,
      },
      devices,
    );

    expect(verified.map((d) => d.identityId)).toEqual(['root', 'd2']);
    expect(verified.map((d) => d.fingerprint)).toEqual([
      vectors.endorsement.endorserFingerprint,
      vectors.endorsement.endorsedFingerprint,
    ]);
  });

  test('follows a chain even when the list is out of order', () => {
    const root = identityOf('recipient');
    const second = identityOf('recipientDevice2');
    const third = identityOf('sharer');
    const secondEndorsesThird = service.signEndorsementOrFail(
      second,
      server(),
      service.fingerprintOf(third),
    );
    const devices = [
      device('d3', third, { endorserIdentityId: 'd2', signature: secondEndorsesThird }),
      device('d2', second, {
        endorserIdentityId: 'root',
        signature: vectors.endorsement.signature,
      }),
      device('root', root, null),
    ];

    const verified = service.verifyPeerDevices(
      server(),
      { x25519PublicKey: root.x25519.publicKey, ed25519PublicKey: root.ed25519.publicKey },
      devices,
    );

    expect(verified.map((d) => d.identityId).sort()).toEqual(['d2', 'd3', 'root']);
  });

  test('drops forged endorsements, a wrong root and unparsable keys', () => {
    const root = identityOf('recipient');
    const rootKeys = {
      x25519PublicKey: root.x25519.publicKey,
      ed25519PublicKey: root.ed25519.publicKey,
    };
    const forged = device('d2', identityOf('recipientDevice2'), {
      endorserIdentityId: 'root',
      signature: 'A'.repeat(86),
    });
    const unendorsedImposter = device('imposter', identityOf('sharer'), null);
    const garbage: PeerDevice = { ...device('bad', root, null), x25519PublicKey: 'short' };

    expect(
      service
        .verifyPeerDevices(server(), rootKeys, [
          device('root', root, null),
          forged,
          unendorsedImposter,
          garbage,
        ])
        .map((d) => d.identityId),
    ).toEqual(['root']);
    expect(
      service.verifyPeerDevices(server(), { ...rootKeys, x25519PublicKey: 'short' }, [
        device('root', root, null),
      ]),
    ).toEqual([]);
    expect(service.verifyPeerDevices(server(), rootKeys, [forged])).toEqual([]);
  });
});
