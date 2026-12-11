/**
 * Cross-language test vector from the Improvemess Habits app's
 * `ShareCipherTest.kt`, sealed by Python's `cryptography` package — proves
 * this service's output is byte-compatible with the app, not just internally
 * consistent. It was sealed with the legacy AAD prefix (see
 * `ShareContextService.legacyEntryAad`/`legacyMetadataAad`).
 */
export const referenceImplementationVector = {
  keyBase64Url: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8',
  shareId: 'share-1',
  date: '2026-11-24',
  sealedEntry: 'v1.ZGVmZ2hpamtsbW5vMzmtEhidM7wEQAatiUcXHAwFBpyee1zycXEIv-c16g',
  entryPlaintext: '{"state":"YES"}',
  sealedMeta: 'v1.ZGVmZ2hpamtsbW5vBHqrAByHdm6h7dyaEYY_zLnAgVQHaHIkqJdQ',
  metaPlaintext: 'Laufen 🏃',
} as const;
