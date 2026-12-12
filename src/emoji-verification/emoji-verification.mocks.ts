import { ShareIdentityService } from '../friend-grant/index.js';
import { loadLinkLessVectors } from '../test-vectors/link-less-sharing.mocks.js';
import type { SasIssuerRecord, SasLockStore } from './emoji-verification.types.js';
import { EmojiVerificationService } from './emoji-verification.service.js';

const vectors = loadLinkLessVectors();

/** The vectors call the server URL `server`. */
export function toSasInput<T extends { server: string }>(vector: T): T & { serverBaseUrl: string } {
  return { ...vector, serverBaseUrl: vector.server };
}

export const sasVectors = toSasInput(vectors.sas);

const identities = ShareIdentityService.createInstance();

/** Public keys whose fingerprints are the issuer's and requester's of the `sas` vectors. */
export const mockIssuerKeys = {
  x25519PublicKey: vectors.keys.sharer.x25519.publicKey,
  ed25519PublicKey: vectors.keys.sharer.ed25519.publicKey,
};

export const mockRequesterKeys = {
  x25519PublicKey: vectors.keys.recipient.x25519.publicKey,
  ed25519PublicKey: vectors.keys.recipient.ed25519.publicKey,
};

export const mockOtherKeys = {
  x25519PublicKey: vectors.keys.recipientDevice2.x25519.publicKey,
  ed25519PublicKey: vectors.keys.recipientDevice2.ed25519.publicKey,
};

export const mockOtherFingerprint = identities.computeFingerprintOrFail(
  mockOtherKeys.x25519PublicKey,
  mockOtherKeys.ed25519PublicKey,
);

export function mockEmojiService(value: string): EmojiVerificationService {
  return EmojiVerificationService.createInstance(identities, () => Buffer.from(value, 'base64url'));
}

export const mockIssuerRecord: SasIssuerRecord = {
  serverBaseUrl: sasVectors.server,
  code: sasVectors.code,
  issuerFingerprint: sasVectors.issuerFingerprint,
  issuerNonce: sasVectors.issuerNonce,
  commitment: sasVectors.commitment,
  expiresAt: '2026-12-02T10:00:00.000Z',
};

type MockLockStore = SasLockStore & { current: () => SasIssuerRecord };

export function mockLockStore(initial: SasIssuerRecord = mockIssuerRecord): MockLockStore {
  const service = EmojiVerificationService.createInstance();
  let stored = initial;
  return {
    current: () => stored,
    lockOnce: (commitment, lock): Promise<SasIssuerRecord | undefined> => {
      if (stored.commitment !== commitment) return Promise.resolve(undefined);
      stored = service.lockIssuerRecord(stored, lock);
      return Promise.resolve(stored);
    },
  };
}
