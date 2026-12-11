import { describe, expect, test } from 'vitest';
import { DecryptionFailedError } from './crypto.errors.js';
import { ShareCipherService } from './crypto.service.js';
import { ShareContextService } from '../share-context/index.js';
import { referenceImplementationVector } from './crypto.mocks.js';

const context = ShareContextService.createInstance();
const key = Buffer.from(referenceImplementationVector.keyBase64Url, 'base64url');
const { shareId, date } = referenceImplementationVector;
const entryAad = context.entryAad(shareId, date);
const metaAad = context.metadataAad(shareId);
const legacyEntryAad = context.legacyEntryAad(shareId, date);
const legacyMetaAad = context.legacyMetadataAad(shareId);

describe('ShareCipherService', () => {
  test('opens a payload sealed by the reference implementation (Python cryptography)', () => {
    const service = ShareCipherService.createInstance();

    expect(
      service.openTextOrFail(key, referenceImplementationVector.sealedEntry, legacyEntryAad),
    ).toBe(referenceImplementationVector.entryPlaintext);
    expect(
      service.openTextOrFail(key, referenceImplementationVector.sealedMeta, legacyMetaAad),
    ).toBe(referenceImplementationVector.metaPlaintext);
  });

  test('openTextWithAnyOrFail falls back to a later AAD', () => {
    const service = ShareCipherService.createInstance();

    expect(
      service.openTextWithAnyOrFail(key, referenceImplementationVector.sealedEntry, [
        entryAad,
        legacyEntryAad,
      ]),
    ).toBe(referenceImplementationVector.entryPlaintext);
    const sealed = service.sealText(key, 'current', metaAad);
    expect(service.openTextWithAnyOrFail(key, sealed, [metaAad, legacyMetaAad])).toBe('current');
  });

  test('openTextWithAnyOrFail fails when no AAD authenticates', () => {
    const service = ShareCipherService.createInstance();
    const sealed = service.sealText(key, 'secret', metaAad);

    expect(() => service.openTextWithAnyOrFail(key, sealed, [entryAad, legacyMetaAad])).toThrow(
      DecryptionFailedError,
    );
  });

  test('round-trips a freshly sealed payload', () => {
    const service = ShareCipherService.createInstance();

    const sealed = service.sealText(key, 'Laufen 🏃', metaAad);

    expect(sealed.startsWith('v1.')).toBe(true);
    expect(service.openTextOrFail(key, sealed, metaAad)).toBe('Laufen 🏃');
  });

  test('every seal uses a fresh nonce', () => {
    const service = ShareCipherService.createInstance();

    const first = service.sealText(key, 'same', metaAad);
    const second = service.sealText(key, 'same', metaAad);

    expect(first).not.toBe(second);
  });

  test('fails with the wrong key', () => {
    const service = ShareCipherService.createInstance();
    const sealed = service.sealText(key, 'secret', metaAad);
    const wrongKey = Buffer.alloc(32, 7);

    expect(() => service.openOrFail(wrongKey, sealed, metaAad)).toThrow(DecryptionFailedError);
    expect(service.open(wrongKey, sealed, metaAad)).toBeUndefined();
  });

  test('cannot be moved to another share, date, or context', () => {
    const service = ShareCipherService.createInstance();
    const sealed = service.sealText(key, 'YES', entryAad);

    const otherShareAad = context.entryAad('share-2', date);
    const otherDateAad = context.entryAad(shareId, '2026-11-25');

    expect(() => service.openOrFail(key, sealed, otherShareAad)).toThrow(DecryptionFailedError);
    expect(() => service.openOrFail(key, sealed, otherDateAad)).toThrow(DecryptionFailedError);
    expect(() => service.openOrFail(key, sealed, metaAad)).toThrow(DecryptionFailedError);
    expect(() => service.openOrFail(key, sealed, legacyEntryAad)).toThrow(DecryptionFailedError);
  });

  test('fails on a tampered payload', () => {
    const service = ShareCipherService.createInstance();
    const sealed = service.sealText(key, 'a reasonably long secret value', metaAad);
    const index = Math.floor(sealed.length / 2);
    const middleChar = sealed[index];
    const tampered =
      sealed.slice(0, index) + (middleChar === 'A' ? 'B' : 'A') + sealed.slice(index + 1);

    expect(() => service.openOrFail(key, tampered, metaAad)).toThrow(DecryptionFailedError);
  });

  test('rejects an unknown version prefix', () => {
    const service = ShareCipherService.createInstance();
    const sealed = service.sealText(key, 'secret', metaAad);
    const rewritten = `v2.${sealed.slice('v1.'.length)}`;

    expect(() => service.openOrFail(key, rewritten, metaAad)).toThrow(DecryptionFailedError);
  });

  test.each(['v1.!!!', 'v1.AAAA', ''])('rejects malformed input %s', (sealed) => {
    const service = ShareCipherService.createInstance();

    expect(() => service.openOrFail(key, sealed, metaAad)).toThrow(DecryptionFailedError);
  });

  test('rejects a key that is not 32 bytes', () => {
    const service = ShareCipherService.createInstance();
    const shortKey = Buffer.alloc(16);

    expect(() => service.seal(shortKey, Buffer.from('x'), metaAad)).toThrow(/32 bytes/);
    expect(() =>
      service.openOrFail(shortKey, referenceImplementationVector.sealedMeta, metaAad),
    ).toThrow(DecryptionFailedError);
  });
});
