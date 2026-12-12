import { describe, expect, test } from 'vitest';
import { loadLinkLessVectors } from '../test-vectors/link-less-sharing.mocks.js';
import { InvalidFriendLinkError } from './share-sync.errors.js';
import { parseFriendLink } from './share-sync.friend-link.js';

const CODE = 'Zq3v1mT0cX8yWb2nA5rK4g';
const FP = '158585780951736173157190013803370198175944679863226805195473';
const SERVER = 'https://habits.example.com/habits';
const EXPECTED = { serverBaseUrl: SERVER, code: CODE, fingerprint: FP, version: 1 };
const ENCODED_SERVER = encodeURIComponent(SERVER);

function reasonOf(url: string): string | undefined {
  try {
    parseFriendLink(url);
  } catch (error) {
    return error instanceof InvalidFriendLinkError ? error.reason : 'other';
  }
  return undefined;
}

describe('parseFriendLink', () => {
  test('parses form A (server-hosted) with a base path', () => {
    expect(parseFriendLink(`${SERVER}/friend/${CODE}#fp=${FP}&v=1`)).toEqual(EXPECTED);
  });

  test('parses form A without a base path, with a port and surrounding whitespace', () => {
    expect(parseFriendLink(` https://example.com:8443/friend/${CODE}#fp=${FP}&v=1\n`)).toEqual({
      ...EXPECTED,
      serverBaseUrl: 'https://example.com:8443',
    });
  });

  test('parses form B (third-party-hosted)', () => {
    const link = `https://mcp.example.org/friend#s=${ENCODED_SERVER}&c=${CODE}&fp=${FP}&v=1`;
    expect(parseFriendLink(link)).toEqual(EXPECTED);
  });

  test('parses form C (custom scheme)', () => {
    const link = `improvemess-habits://friend?s=${ENCODED_SERVER}&c=${CODE}&fp=${FP}&v=1`;
    expect(parseFriendLink(link)).toEqual(EXPECTED);
  });

  test.each([
    ['form A', `${SERVER}/friend/${CODE}#fp=${FP}&v=1`],
    ['form B', `https://mcp.example.org/friend#s=${ENCODED_SERVER}&c=${CODE}&fp=${FP}&v=1`],
    ['form C', `improvemess-habits://friend?s=${ENCODED_SERVER}&c=${CODE}&fp=${FP}&v=1`],
  ])('reports kind=mcp in %s', (_form, link) => {
    expect(parseFriendLink(`${link}&kind=mcp`)).toEqual({ ...EXPECTED, kind: 'mcp' });
  });

  test.each(['', '&kind=', '&kind=app', '&kind=MCP'])(
    'reports no kind for the suffix "%s"',
    (suffix) => {
      const link = parseFriendLink(`${SERVER}/friend/${CODE}#fp=${FP}&v=1${suffix}`);
      expect(link).toStrictEqual(EXPECTED);
    },
  );

  test('normalizes the server (trailing slash, case, default port)', () => {
    const server = encodeURIComponent('https://Habits.Example.com:443/habits/');
    const link = `improvemess-habits://friend?s=${server}&c=${CODE}&fp=${FP}&v=1`;
    expect(parseFriendLink(link).serverBaseUrl).toBe(SERVER);
  });

  test('rejects a malformed URL, other protocols and other paths', () => {
    expect(reasonOf('not a url')).toBe('malformed-url');
    expect(reasonOf(`http://example.com/friend/${CODE}#fp=${FP}&v=1`)).toBe('malformed-url');
    expect(reasonOf(`uhabits://friend?c=${CODE}&fp=${FP}&v=1`)).toBe('malformed-url');
    expect(reasonOf(`https://example.com/invite/${CODE}#fp=${FP}&v=1`)).toBe('malformed-url');
    expect(reasonOf(`improvemess-habits://invite?s=${ENCODED_SERVER}&c=${CODE}&v=1`)).toBe(
      'malformed-url',
    );
  });

  test('rejects a missing code', () => {
    expect(reasonOf(`https://example.com/friend/#fp=${FP}&v=1`)).toBe('missing-server');
    expect(reasonOf(`https://example.com/friend#s=${ENCODED_SERVER}&fp=${FP}&v=1`)).toBe(
      'missing-code',
    );
    expect(reasonOf(`improvemess-habits://friend?s=${ENCODED_SERVER}&fp=${FP}&v=1`)).toBe(
      'missing-code',
    );
  });

  test('rejects a code of the wrong shape', () => {
    expect(reasonOf(`${SERVER}/friend/short#fp=${FP}&v=1`)).toBe('invalid-code');
    expect(reasonOf(`${SERVER}/friend/${CODE}!!!!!!!!!!#fp=${FP}&v=1`)).toBe('invalid-code');
  });

  test('rejects a missing, empty or malformed fingerprint', () => {
    expect(reasonOf(`${SERVER}/friend/${CODE}#v=1`)).toBe('missing-fingerprint');
    expect(reasonOf(`${SERVER}/friend/${CODE}#fp=&v=1`)).toBe('missing-fingerprint');
    expect(reasonOf(`${SERVER}/friend/${CODE}`)).toBe('unsupported-version');
    expect(reasonOf(`${SERVER}/friend/${CODE}#fp=12345&v=1`)).toBe('invalid-fingerprint');
  });

  test('rejects an unknown or missing version', () => {
    expect(reasonOf(`${SERVER}/friend/${CODE}#fp=${FP}&v=2`)).toBe('unsupported-version');
    expect(reasonOf(`${SERVER}/friend/${CODE}#fp=${FP}&v=x`)).toBe('unsupported-version');
    expect(reasonOf(`${SERVER}/friend/${CODE}#fp=${FP}`)).toBe('unsupported-version');
  });

  test('rejects a server that is not a plain https URL', () => {
    const bad = (server: string): string =>
      `improvemess-habits://friend?s=${encodeURIComponent(server)}&c=${CODE}&fp=${FP}&v=1`;
    expect(reasonOf(bad('http://habits.example.com'))).toBe('invalid-server');
    expect(reasonOf(bad('not a url'))).toBe('invalid-server');
    expect(reasonOf(bad('https://user:pw@habits.example.com'))).toBe('invalid-server');
    expect(reasonOf(bad('https://habits.example.com/?x=1'))).toBe('invalid-server');
  });

  test('does not leak the code or the fingerprint in error messages', () => {
    const links = [
      `${SERVER}/friend/${CODE}#fp=${FP}&v=9`,
      `${SERVER}/friend/${CODE}#fp=${FP.slice(1)}&v=1`,
      `https://example.com/friend#s=http%3A%2F%2Fx&c=${CODE}&fp=${FP}&v=1`,
      `${SERVER}/friend/${CODE}#v=1`,
      `https://example.com/other/${CODE}#fp=${FP}&v=1`,
    ];
    for (const link of links) {
      let message = '';
      try {
        parseFriendLink(link);
      } catch (error) {
        message = error instanceof Error ? `${error.message} ${error.name}` : '';
      }
      expect(message).not.toBe('');
      expect(message).not.toContain(CODE);
      expect(message).not.toContain(FP);
    }
  });
});

describe('parseFriendLink with the sas hint', () => {
  const links = loadLinkLessVectors().sas.friendLinks;

  test.each(Object.entries(links))('reports sas for %s', (_form, link) => {
    expect(parseFriendLink(link).sas).toBe(true);
  });

  test.each(['', '&sas=0', '&sas=true'])('omits sas for "%s"', (suffix) => {
    const link = links.thirdPartyHosted.replace('&sas=1', suffix);

    expect(parseFriendLink(link)).not.toHaveProperty('sas');
  });
});
