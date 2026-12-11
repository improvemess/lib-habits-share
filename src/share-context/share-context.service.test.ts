import { describe, expect, test } from 'vitest';
import { ShareContextService } from './share-context.service.js';

describe('ShareContextService', () => {
  test('builds the metadata AAD matching the app', () => {
    const service = ShareContextService.createInstance();

    expect(service.metadataAad('share-1').toString('utf8')).toBe(
      'improvemess-habits-share:v1:meta:share-1',
    );
  });

  test('builds the entry AAD matching the app', () => {
    const service = ShareContextService.createInstance();

    expect(service.entryAad('share-1', '2026-11-24').toString('utf8')).toBe(
      'improvemess-habits-share:v1:entry:share-1:2026-11-24',
    );
  });

  test('builds the legacy AADs of app versions before the rename', () => {
    const service = ShareContextService.createInstance();

    expect(service.legacyMetadataAad('share-1').toString('utf8')).toBe(
      'uhabits-share:v1:meta:share-1',
    );
    expect(service.legacyEntryAad('share-1', '2026-11-24').toString('utf8')).toBe(
      'uhabits-share:v1:entry:share-1:2026-11-24',
    );
  });

  test('differs for different shares, so a payload cannot be moved between them', () => {
    const service = ShareContextService.createInstance();

    expect(service.metadataAad('share-1')).not.toEqual(service.metadataAad('share-2'));
    expect(service.entryAad('share-1', '2026-11-24')).not.toEqual(
      service.entryAad('share-1', '2026-11-25'),
    );
  });
});
