import { describe, expect, test, vi } from 'vitest';
import { SasError, type SasErrorCode } from './emoji-verification.errors.js';
import {
  mockEmojiService,
  mockIssuerKeys,
  mockIssuerRecord,
  mockLockStore,
  mockOtherFingerprint,
  mockOtherKeys,
  mockRequesterKeys,
  sasVectors,
  toSasInput,
} from './emoji-verification.mocks.js';
import { EmojiVerificationService, sasIndicesFromDigest } from './emoji-verification.service.js';
import { SAS_EMOJIS } from './emoji-verification.table.js';
import type {
  SasFriendRequest,
  SasRequesterRecord,
  SasRequestInput,
} from './emoji-verification.types.js';

const service = EmojiVerificationService.createInstance();
const SERVER = sasVectors.server;

function incoming(sas: Partial<NonNullable<SasFriendRequest['sas']>> = {}): SasFriendRequest {
  return {
    state: 'pending',
    peer: mockRequesterKeys,
    sas: {
      commitment: sasVectors.commitment,
      requesterNonce: sasVectors.requesterNonce,
      issuerNonce: undefined,
      ...sas,
    },
  };
}

function expectSasError(action: () => unknown, code: SasErrorCode): void {
  expect(action).toThrow(expect.objectContaining({ name: 'SasError', code }) as SasError);
}

describe('spec vectors', () => {
  test('computes the commitment', () => {
    expect(service.computeCommitmentOrFail(sasVectors)).toBe(sasVectors.commitment);
  });

  test.each(sasVectors.commitmentMismatch)('commitment differs: $name', (vector) => {
    expect(service.computeCommitmentOrFail(toSasInput(vector))).toBe(vector.commitment);
    expect(vector.commitment).not.toBe(sasVectors.commitment);
  });

  test('computes the seven emojis', () => {
    const result = service.computeEmojisOrFail(sasVectors);

    expect(result.indices).toEqual(sasVectors.indices);
    expect(result.emojis.map((e) => e.id)).toEqual(sasVectors.ids);
    expect(result.emojis.map((e) => e.emoji)).toEqual(sasVectors.emojis);
  });

  test.each(sasVectors.different)('computes other emojis: $name', (vector) => {
    expect(service.computeEmojisOrFail(toSasInput(vector)).indices).toEqual(vector.indices);
  });

  test.each(sasVectors.bitExtraction)('extracts the bits of $digestHex', (vector) => {
    expect(sasIndicesFromDigest(Buffer.from(vector.digestHex, 'hex'))).toEqual(vector.indices);
  });

  test('has the emoji table of the spec', () => {
    const table = SAS_EMOJIS.map((e) => ({
      index: e.index,
      id: e.id,
      emoji: e.emoji,
      name: e.names.en,
    }));

    expect(table).toEqual(sasVectors.emojiTable);
  });

  test('has a distinct German name for every emoji', () => {
    expect(new Set(SAS_EMOJIS.map((e) => e.names.de)).size).toBe(64);
  });
});

describe('input checks', () => {
  test.each([
    { serverBaseUrl: 'ftp://x' },
    { issuerFingerprint: '123' },
    { issuerNonce: 'short' },
    { requesterFingerprint: '123' },
    { requesterNonce: 'short' },
  ])('rejects %o', (override) => {
    expect(service.computeEmojis({ ...sasVectors, ...override })).toBeUndefined();
    expect(() => service.computeEmojisOrFail({ ...sasVectors, ...override })).toThrow('Invalid');
  });

  test('rejects invalid commitment input', () => {
    const input = { ...sasVectors, issuerNonce: 'short' };

    expect(service.computeCommitment(input)).toBeUndefined();
    expect(() => service.computeCommitmentOrFail(input)).toThrow('Invalid');
  });

  test('restores emojis from stored indices', () => {
    expect(service.emojisFromIndicesOrFail(sasVectors.indices).emojis).toHaveLength(7);
    expect(service.emojisFromIndices([1, 2])).toBeUndefined();
    expect(() => service.emojisFromIndicesOrFail([0, 0, 0, 0, 0, 0, 64])).toThrow('seven');
  });
});

describe('issuer', () => {
  test('creates a fresh value per draft', () => {
    const first = service.createIssuerDraftOrFail(SERVER, sasVectors.issuerFingerprint);
    const second = service.createIssuerDraftOrFail(SERVER, sasVectors.issuerFingerprint);

    expect(first.issuerNonce).toHaveLength(43);
    expect(first.issuerNonce).not.toBe(second.issuerNonce);
    expect(first.commitment).toBe(service.computeCommitmentOrFail(first));
  });

  test('rejects a draft for an invalid server or fingerprint', () => {
    expect(service.createIssuerDraft('nope', sasVectors.issuerFingerprint)).toBeUndefined();
    expect(() => service.createIssuerDraftOrFail(SERVER, '1')).toThrow('Invalid');
  });

  test('sets the lock only once', () => {
    const lock = { requesterFingerprint: 'a', requesterNonce: 'b' };
    const locked = service.lockIssuerRecord(mockIssuerRecord, lock);

    expect(locked.lock).toEqual(lock);
    expect(
      service.lockIssuerRecord(locked, { requesterFingerprint: 'c', requesterNonce: 'd' }),
    ).toBe(locked);
  });

  test('keeps a record until a request on it cannot be pending anymore', () => {
    expect(service.issuerRecordKeepUntil(mockIssuerRecord).toISOString()).toBe(
      '2026-12-09T10:00:00.000Z',
    );
  });

  test('locks before it reveals and returns the emojis', async () => {
    const lockStore = mockLockStore();
    const reveal = vi.fn(() => {
      expect(lockStore.current()?.lock).toBeDefined();
      return Promise.resolve();
    });

    const outcome = await service.revealToRequesterOrFail(
      SERVER,
      incoming(),
      { ownFingerprints: [sasVectors.issuerFingerprint], lockStore },
      reveal,
    );

    expect(reveal).toHaveBeenCalledWith(sasVectors.issuerNonce);
    expect(outcome).toMatchObject({
      status: 'emojis',
      indices: sasVectors.indices,
      requesterFingerprint: sasVectors.requesterFingerprint,
    });
  });

  test('may repeat the reveal for the locked request', async () => {
    const options = { ownFingerprints: [], lockStore: mockLockStore() };
    const reveal = vi.fn(() => Promise.resolve());
    await service.revealToRequesterOrFail(SERVER, incoming(), options, reveal);

    const outcome = await service.revealToRequesterOrFail(
      SERVER,
      incoming({ issuerNonce: sasVectors.issuerNonce }),
      options,
      reveal,
    );

    expect(outcome.status).toBe('emojis');
    expect(reveal).toHaveBeenCalledTimes(2);
  });

  test.each([
    { name: 'another requester value', request: incoming({ requesterNonce: 'B'.repeat(43) }) },
    { name: 'another requester', request: { ...incoming(), peer: mockOtherKeys } },
    { name: 'another revealed value', request: incoming({ issuerNonce: 'B'.repeat(43) }) },
  ])('reveals nothing for $name of a locked commitment', async ({ request }) => {
    const options = { ownFingerprints: [], lockStore: mockLockStore() };
    await service.revealToRequesterOrFail(SERVER, incoming(), options, () => Promise.resolve());
    const reveal = vi.fn(() => Promise.resolve());

    const attempt = service.revealToRequesterOrFail(SERVER, request, options, reveal);

    await expect(attempt).rejects.toMatchObject({ code: 'sas_conflict' });
    expect(reveal).not.toHaveBeenCalled();
  });

  test.each([
    { reason: 'no-verification', request: { ...incoming(), sas: undefined } },
    { reason: 'no-requester-value', request: incoming({ requesterNonce: undefined }) },
    { reason: 'no-requester-value', request: incoming({ requesterNonce: 'short' }) },
    { reason: 'unknown-commitment', request: incoming({ commitment: 'B'.repeat(43) }) },
  ])('falls back to digits: $reason', async ({ reason, request }) => {
    const reveal = vi.fn(() => Promise.resolve());

    const outcome = await service.revealToRequesterOrFail(
      SERVER,
      request,
      { ownFingerprints: [], lockStore: mockLockStore() },
      reveal,
    );

    expect(outcome).toEqual({
      status: 'digits',
      reason,
      requesterFingerprint: sasVectors.requesterFingerprint,
    });
    expect(reveal).not.toHaveBeenCalled();
  });

  test('does not use a record of another server', async () => {
    const outcome = await service.revealToRequesterOrFail(
      'https://other.example.org',
      incoming(),
      { ownFingerprints: [], lockStore: mockLockStore() },
      () => Promise.resolve(),
    );

    expect(outcome).toMatchObject({ status: 'digits', reason: 'unknown-commitment' });
  });

  test.each([
    { name: 'a listed own fingerprint', own: [mockOtherFingerprint], peer: mockOtherKeys },
    { name: 'the fingerprint of the record', own: [], peer: mockIssuerKeys },
  ])('rejects a reflected request: $name', async ({ own, peer }) => {
    const attempt = service.revealToRequesterOrFail(
      SERVER,
      { ...incoming(), peer },
      { ownFingerprints: own, lockStore: mockLockStore() },
      () => Promise.resolve(),
    );

    await expect(attempt).rejects.toMatchObject({ code: 'sas_reflection' });
  });

  test.each([
    { name: 'fails', lockOnce: () => Promise.reject(new Error('disk full')) },
    { name: 'ignores the lock', lockOnce: () => Promise.resolve(mockIssuerRecord) },
  ])('reveals nothing if the lock store $name', async ({ lockOnce }) => {
    const reveal = vi.fn(() => Promise.resolve());

    const attempt = service.revealToRequesterOrFail(
      SERVER,
      incoming(),
      { ownFingerprints: [], lockStore: { lockOnce } },
      reveal,
    );

    await expect(attempt).rejects.toThrow();
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe('requester', () => {
  const input: SasRequestInput = {
    serverBaseUrl: `${SERVER}/`,
    code: sasVectors.code,
    resolved: { issuer: mockIssuerKeys, sasCommitment: sasVectors.commitment },
    linkSas: true,
    linkFingerprint: sasVectors.issuerFingerprint,
  };
  const record: SasRequesterRecord = {
    serverBaseUrl: SERVER,
    code: sasVectors.code,
    commitment: sasVectors.commitment,
    requesterNonce: sasVectors.requesterNonce,
    issuer: { ...mockIssuerKeys, fingerprint: sasVectors.issuerFingerprint },
  };
  const revealed: SasFriendRequest = {
    ...incoming({ issuerNonce: sasVectors.issuerNonce }),
    peer: mockIssuerKeys,
  };

  test('prepares the record to persist', () => {
    const preparation = mockEmojiService(sasVectors.requesterNonce).prepareRequest(input);

    expect(preparation).toEqual({ status: 'emojis', record });
  });

  test('draws a new value for every preparation', () => {
    expect(service.prepareRequestOrFail(input)).not.toEqual(service.prepareRequestOrFail(input));
  });

  test('falls back to digits if no emoji check is offered', () => {
    const preparation = service.prepareRequestOrFail({
      ...input,
      linkSas: undefined,
      resolved: { issuer: mockIssuerKeys },
    });

    expect(preparation).toEqual({ status: 'digits', reason: 'not-offered' });
  });

  test.each<{ code: SasErrorCode; override: Partial<SasRequestInput> }>([
    { code: 'sas_downgraded', override: { resolved: { issuer: mockIssuerKeys } } },
    {
      code: 'sas_downgraded',
      override: { resolved: { issuer: mockIssuerKeys, sasCommitment: 'short' } },
    },
    { code: 'fingerprint_mismatch', override: { linkFingerprint: mockOtherFingerprint } },
  ])('refuses to send: $code', ({ code, override }) => {
    expect(service.prepareRequest({ ...input, ...override })).toBeUndefined();
    expectSasError(() => service.prepareRequestOrFail({ ...input, ...override }), code);
  });

  test('shows the emojis of the spec after a matching reveal', () => {
    expect(service.checkReveal(record, revealed, mockRequesterKeys)).toMatchObject({
      status: 'emojis',
      indices: sasVectors.indices,
    });
  });

  test.each([
    { state: 'pending', expected: { status: 'waiting' } },
    { state: 'accepted', expected: { status: 'digits', reason: 'not-revealed' } },
  ])('has no emojis without a reveal ($state)', ({ state, expected }) => {
    const request = { ...revealed, ...incoming(), peer: mockIssuerKeys, state };

    expect(service.checkRevealOrFail(record, request, mockRequesterKeys)).toEqual(expected);
  });

  test.each<{ code: SasErrorCode; request: SasFriendRequest }>([
    { code: 'sas_downgraded', request: { ...revealed, sas: undefined } },
    {
      code: 'sas_downgraded',
      request: { ...incoming({ requesterNonce: 'B'.repeat(43) }), peer: mockIssuerKeys },
    },
    { code: 'peer_key_changed', request: { ...revealed, peer: mockOtherKeys } },
    {
      code: 'sas_commitment_mismatch',
      request: { ...incoming({ issuerNonce: 'B'.repeat(43) }), peer: mockIssuerKeys },
    },
    {
      code: 'sas_commitment_mismatch',
      request: { ...incoming({ issuerNonce: 'short' }), peer: mockIssuerKeys },
    },
  ])('rejects the reveal: $code', ({ code, request }) => {
    expect(service.checkReveal(record, request, mockRequesterKeys)).toBeUndefined();
    expectSasError(() => service.checkRevealOrFail(record, request, mockRequesterKeys), code);
  });
});
