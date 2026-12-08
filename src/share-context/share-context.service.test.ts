import { describe, expect, test } from 'vitest';
import { ShareContextService } from './share-context.service.js';

describe('ShareContextService', () => {
  test('builds the metadata AAD matching uhabits-core', () => {
    const service = ShareContextService.createInstance();

    expect(service.metadataAad('share-1').toString('utf8')).toBe('uhabits-share:v1:meta:share-1');
  });

  test('builds the entry AAD matching uhabits-core', () => {
    const service = ShareContextService.createInstance();

    expect(service.entryAad('share-1', '2026-11-24').toString('utf8')).toBe(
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
