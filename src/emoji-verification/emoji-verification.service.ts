import { createHash, randomBytes } from 'node:crypto';
import { ShareIdentityService } from '../friend-grant/index.js';
import { SasError } from './emoji-verification.errors.js';
import { SAS_EMOJIS } from './emoji-verification.table.js';
import type {
  SasCommitmentInput,
  SasEmojiInput,
  SasEmojiResult,
  SasFriendRequest,
  SasIssuerDraft,
  SasIssuerOutcome,
  SasIssuerRecord,
  SasLock,
  SasPeerKeys,
  SasRequesterOutcome,
  SasRequesterRecord,
  SasRequestInput,
  SasRequestPreparation,
  SasRevealOptions,
} from './emoji-verification.types.js';

const CONTEXT_PREFIX = 'improvemess-habits-share:v1';
const VALUE_BYTES = 32;
const VALUE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const FINGERPRINT_PATTERN = /^\d{60}$/;
const EMOJI_COUNT = 7;
const REQUEST_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

function isValue(value: string | undefined): value is string {
  return value !== undefined && VALUE_PATTERN.test(value);
}

function hashMessage(label: string, ...fields: string[]): Buffer {
  return createHash('sha256')
    .update([`${CONTEXT_PREFIX}:${label}`, ...fields].join('\n'), 'utf8')
    .digest();
}

/** Seven 6-bit indices from the first 42 bits of the digest, most significant bit first. */
export function sasIndicesFromDigest(digest: Buffer): number[] {
  const value = BigInt(digest.readUIntBE(0, 6));
  return Array.from({ length: EMOJI_COUNT }, (_, i) => Number((value >> BigInt(42 - 6 * i)) & 63n));
}

/**
 * The emoji verification (short authentication string) of habits-server
 * docs/link-less-sharing.md, section 3.8, byte-compatible with its test vectors, including the
 * client security rules. No state and no network: records are passed in and out, and
 * `ShareSyncService` does the calls.
 */
export class EmojiVerificationService {
  public static createInstance(
    identityService: ShareIdentityService = ShareIdentityService.createInstance(),
    randomValue: () => Buffer = (): Buffer => randomBytes(VALUE_BYTES),
  ): EmojiVerificationService {
    return new EmojiVerificationService(identityService, randomValue);
  }

  constructor(
    private readonly identityService: ShareIdentityService = ShareIdentityService.createInstance(),
    private readonly randomValue: () => Buffer = (): Buffer => randomBytes(VALUE_BYTES),
  ) {}

  /** The commitment `c` to an issuer value and the issuer's keys. `undefined` for invalid input. */
  public computeCommitment(input: SasCommitmentInput): string | undefined {
    const server = this.identityService.normalizeServerBaseUrl(input.serverBaseUrl);
    if (
      server === undefined ||
      !FINGERPRINT_PATTERN.test(input.issuerFingerprint) ||
      !isValue(input.issuerNonce)
    ) {
      return undefined;
    }
    return hashMessage('sas-commit', server, input.issuerFingerprint, input.issuerNonce).toString(
      'base64url',
    );
  }

  public computeCommitmentOrFail(input: SasCommitmentInput): string {
    const commitment = this.computeCommitment(input);
    if (commitment === undefined) throw new Error('Invalid input for the emoji commitment');
    return commitment;
  }

  /** The seven emojis both persons compare. `undefined` for invalid input. */
  public computeEmojis(input: SasEmojiInput): SasEmojiResult | undefined {
    const server = this.identityService.normalizeServerBaseUrl(input.serverBaseUrl);
    if (
      server === undefined ||
      !FINGERPRINT_PATTERN.test(input.issuerFingerprint) ||
      !FINGERPRINT_PATTERN.test(input.requesterFingerprint) ||
      !isValue(input.issuerNonce) ||
      !isValue(input.requesterNonce)
    ) {
      return undefined;
    }
    const indices = sasIndicesFromDigest(
      hashMessage(
        'sas',
        server,
        input.code,
        input.issuerFingerprint,
        input.requesterFingerprint,
        input.issuerNonce,
        input.requesterNonce,
      ),
    );
    return this.emojisFromIndicesOrFail(indices);
  }

  public computeEmojisOrFail(input: SasEmojiInput): SasEmojiResult {
    const result = this.computeEmojis(input);
    if (result === undefined) throw new Error('Invalid input for the emoji verification');
    return result;
  }

  /** The emojis of stored indices. `undefined` if they are not seven numbers from 0 to 63. */
  public emojisFromIndices(indices: readonly number[]): SasEmojiResult | undefined {
    const emojis = indices.flatMap((index) => SAS_EMOJIS[index] ?? []);
    return indices.length === EMOJI_COUNT && emojis.length === EMOJI_COUNT
      ? { indices: [...indices], emojis }
      : undefined;
  }

  public emojisFromIndicesOrFail(indices: readonly number[]): SasEmojiResult {
    const result = this.emojisFromIndices(indices);
    if (result === undefined) throw new Error('Emoji indices are seven numbers from 0 to 63');
    return result;
  }

  /** Issuer: a fresh value and its commitment. Never reuse it for a second friend code. */
  public createIssuerDraft(
    serverBaseUrl: string,
    issuerFingerprint: string,
  ): SasIssuerDraft | undefined {
    const server = this.identityService.normalizeServerBaseUrl(serverBaseUrl);
    if (server === undefined) return undefined;
    const issuerNonce = this.randomValue().toString('base64url');
    const input = { serverBaseUrl: server, issuerFingerprint, issuerNonce };
    const commitment = this.computeCommitment(input);
    return commitment === undefined ? undefined : { ...input, commitment };
  }

  public createIssuerDraftOrFail(serverBaseUrl: string, issuerFingerprint: string): SasIssuerDraft {
    const draft = this.createIssuerDraft(serverBaseUrl, issuerFingerprint);
    if (draft === undefined) throw new Error('Invalid server URL or fingerprint');
    return draft;
  }

  /** The record with the lock set, or unchanged if it has one already: a lock is set once. */
  public lockIssuerRecord(record: SasIssuerRecord, lock: SasLock): SasIssuerRecord {
    return record.lock === undefined ? { ...record, lock: { ...lock } } : record;
  }

  /** Until then a record may still be needed: code expiry plus the lifetime of a request. */
  public issuerRecordKeepUntil(record: SasIssuerRecord): Date {
    return new Date(Date.parse(record.expiresAt) + REQUEST_LIFETIME_MS);
  }

  /**
   * Issuer: locks the commitment to this request, then calls `reveal` and returns the emojis. The
   * order is fixed here so that nothing is revealed before the lock is stored. Safe to repeat.
   * Throws a {@link SasError} (`sas_reflection`, `sas_conflict`). `ShareSyncService.revealFriendRequest`
   * is this with the call to habits-server.
   */
  public async revealToRequesterOrFail(
    serverBaseUrl: string,
    request: SasFriendRequest,
    options: SasRevealOptions,
    reveal: (issuerNonce: string) => Promise<void>,
  ): Promise<SasIssuerOutcome> {
    const server = this.identityService.normalizeServerBaseUrlOrFail(serverBaseUrl);
    const requesterFingerprint = this.fingerprintOfPeer(request.peer);
    if (options.ownFingerprints.includes(requesterFingerprint)) {
      throw new SasError('sas_reflection');
    }
    const { sas } = request;
    if (sas === undefined) {
      return { status: 'digits', reason: 'no-verification', requesterFingerprint };
    }
    const { requesterNonce } = sas;
    if (!isValue(requesterNonce)) {
      return { status: 'digits', reason: 'no-requester-value', requesterFingerprint };
    }
    const lock = { requesterFingerprint, requesterNonce };
    const record = await options.lockStore.lockOnce(sas.commitment, lock);
    if (record?.commitment !== sas.commitment || record.serverBaseUrl !== server) {
      return { status: 'digits', reason: 'unknown-commitment', requesterFingerprint };
    }
    if (record.issuerFingerprint === requesterFingerprint) throw new SasError('sas_reflection');
    if (record.lock === undefined) throw new Error('The lock store did not set the lock');
    if (
      record.lock.requesterFingerprint !== requesterFingerprint ||
      record.lock.requesterNonce !== requesterNonce ||
      (sas.issuerNonce !== undefined && sas.issuerNonce !== record.issuerNonce)
    ) {
      throw new SasError('sas_conflict');
    }
    const result = this.computeEmojisOrFail({ ...record, ...lock });
    await reveal(record.issuerNonce);
    return { status: 'emojis', requesterFingerprint, ...result };
  }

  /**
   * Requester: checks the resolved code against the link and draws a fresh value. Call it again
   * each time the code is resolved again, and persist the record before sending the request.
   * `undefined` if a security rule fails; `prepareRequestOrFail` says which.
   */
  public prepareRequest(input: SasRequestInput): SasRequestPreparation | undefined {
    try {
      return this.prepareRequestOrFail(input);
    } catch {
      return undefined;
    }
  }

  public prepareRequestOrFail(input: SasRequestInput): SasRequestPreparation {
    const server = this.identityService.normalizeServerBaseUrlOrFail(input.serverBaseUrl);
    const { issuer, sasCommitment } = input.resolved;
    const fingerprint = this.fingerprintOfPeer(issuer);
    if (input.linkFingerprint !== undefined && input.linkFingerprint !== fingerprint) {
      throw new SasError('fingerprint_mismatch');
    }
    if (sasCommitment === undefined) {
      if (input.linkSas === true) throw new SasError('sas_downgraded');
      return { status: 'digits', reason: 'not-offered' };
    }
    if (!isValue(sasCommitment)) throw new SasError('sas_downgraded');
    return {
      status: 'emojis',
      record: {
        serverBaseUrl: server,
        code: input.code,
        commitment: sasCommitment,
        requesterNonce: this.randomValue().toString('base64url'),
        issuer: {
          x25519PublicKey: issuer.x25519PublicKey,
          ed25519PublicKey: issuer.ed25519PublicKey,
          fingerprint,
        },
      },
    };
  }

  /**
   * Requester: looks at the own outgoing request (pending or accepted) for the reveal.
   * `requester` are the own public keys. `undefined` if a security rule fails;
   * `checkRevealOrFail` says which.
   */
  public checkReveal(
    record: SasRequesterRecord,
    request: SasFriendRequest,
    requester: SasPeerKeys,
  ): SasRequesterOutcome | undefined {
    try {
      return this.checkRevealOrFail(record, request, requester);
    } catch {
      return undefined;
    }
  }

  public checkRevealOrFail(
    record: SasRequesterRecord,
    request: SasFriendRequest,
    requester: SasPeerKeys,
  ): SasRequesterOutcome {
    const { sas } = request;
    if (sas?.commitment !== record.commitment || sas.requesterNonce !== record.requesterNonce) {
      throw new SasError('sas_downgraded');
    }
    if (this.fingerprintOfPeer(request.peer) !== record.issuer.fingerprint) {
      throw new SasError('peer_key_changed');
    }
    const { issuerNonce } = sas;
    if (issuerNonce === undefined) {
      return request.state === 'accepted'
        ? { status: 'digits', reason: 'not-revealed' }
        : { status: 'waiting' };
    }
    const input = {
      serverBaseUrl: record.serverBaseUrl,
      issuerFingerprint: record.issuer.fingerprint,
      issuerNonce,
    };
    if (this.computeCommitment(input) !== record.commitment) {
      throw new SasError('sas_commitment_mismatch');
    }
    const result = this.computeEmojisOrFail({
      ...input,
      code: record.code,
      requesterFingerprint: this.fingerprintOfPeer(requester),
      requesterNonce: record.requesterNonce,
    });
    return { status: 'emojis', ...result };
  }

  private fingerprintOfPeer(peer: SasPeerKeys): string {
    return this.identityService.computeFingerprintOrFail(
      peer.x25519PublicKey,
      peer.ed25519PublicKey,
    );
  }
}
