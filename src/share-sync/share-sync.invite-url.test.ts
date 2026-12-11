import { describe, expect, test } from 'vitest';
import { InvalidInviteUrlError } from './share-sync.errors.js';
import { parseInviteUrl } from './share-sync.invite-url.js';

function reasonOf(url: string): string | undefined {
  try {
    parseInviteUrl(url);
  } catch (error) {
    return error instanceof InvalidInviteUrlError ? error.reason : 'other';
  }
  return undefined;
}

describe('parseInviteUrl', () => {
  test('parses server, code, key and version', () => {
    expect(parseInviteUrl('https://example.com/invite/abc123#k=SECRET&v=1')).toEqual({
      serverBaseUrl: 'https://example.com',
      code: 'abc123',
      key: 'SECRET',
      version: 1,
    });
  });

  test('keeps a base path and a port', () => {
    expect(parseInviteUrl('https://example.com:8443/habits/invite/abc#k=K&v=1')).toMatchObject({
      serverBaseUrl: 'https://example.com:8443/habits',
      code: 'abc',
    });
  });

  test('treats a missing version as 1 and trims whitespace', () => {
    expect(parseInviteUrl('  https://example.com/invite/abc#k=K \n').version).toBe(1);
  });

  test('rejects a malformed URL and non-http protocols', () => {
    expect(reasonOf('not a url')).toBe('malformed-url');
    expect(reasonOf('uhabits://invite?code=abc#k=K')).toBe('malformed-url');
  });

  test('rejects a missing code', () => {
    expect(reasonOf('https://example.com/#k=K&v=1')).toBe('missing-code');
    expect(reasonOf('https://example.com/invite/#k=K&v=1')).toBe('missing-code');
  });

  test('rejects a missing or empty key', () => {
    expect(reasonOf('https://example.com/invite/abc')).toBe('missing-key');
    expect(reasonOf('https://example.com/invite/abc#v=1')).toBe('missing-key');
    expect(reasonOf('https://example.com/invite/abc#k=&v=1')).toBe('missing-key');
  });

  test('rejects an unknown version', () => {
    expect(reasonOf('https://example.com/invite/abc#k=K&v=2')).toBe('unsupported-version');
    expect(reasonOf('https://example.com/invite/abc#k=K&v=x')).toBe('unsupported-version');
  });

  test('does not leak the key in error messages', () => {
    expect(() => parseInviteUrl('https://example.com/invite/abc#k=TOPSECRET&v=9')).not.toThrow(
      /TOPSECRET/,
    );
  });
});
