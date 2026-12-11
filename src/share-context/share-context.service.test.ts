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

  test('builds the grant AAD of the spec vector, binding share, key revision and recipient', () => {
    const service = ShareContextService.createInstance();
    const fingerprint = '084723888308934708575006657291598409693060654272711481412300';

    expect(
      service.grantAad('9f8e7d6c-5b4a-4f3e-a2d1-c0b9a8f7e6d5', 2, fingerprint).toString('utf8'),
    ).toBe(
      `improvemess-habits-share:v1:grant:9f8e7d6c-5b4a-4f3e-a2d1-c0b9a8f7e6d5:2:${fingerprint}`,
    );
    expect(service.grantAad('s', 2, fingerprint)).not.toEqual(
      service.grantAad('s', 3, fingerprint),
    );
  });
});
