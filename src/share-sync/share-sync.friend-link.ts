import { InvalidFriendLinkError } from './share-sync.errors.js';
import type { FriendLink } from './share-sync.types.js';

const SUPPORTED_VERSION = 1;
const CODE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const FINGERPRINT_PATTERN = /^\d{60}$/;
const CUSTOM_SCHEME = 'improvemess-habits:';

type Parts = { server: string | null; code: string | null; params: URLSearchParams };

/**
 * Parses a friends link (habits-server docs/link-less-sharing.md, section 8) in any of its forms:
 *
 * - A: `https://<server>[/<base-path>]/friend/<code>#fp=<fingerprint>&v=1` (the server is the origin
 *   plus base path)
 * - B: `https://<host>/friend#s=<server>&c=<code>&fp=<fingerprint>&v=1` (hosted by a third party)
 * - C: `improvemess-habits://friend?s=<server>&c=<code>&fp=<fingerprint>&v=1`
 *
 * The version is mandatory; an unknown one is an error. An optional `kind=mcp` next to it is
 * reported as `kind`, and an optional `sas=1` (the issuer offers the emoji verification) as
 * `sas`; any other value of either is ignored. The link carries no secret, but the thrown
 * {@link InvalidFriendLinkError} never contains the code or the fingerprint either.
 */
export function parseFriendLink(friendLink: string): FriendLink {
  let url: URL;
  try {
    url = new URL(friendLink.trim());
  } catch {
    throw new InvalidFriendLinkError('malformed-url', 'Not a valid URL');
  }

  const { server, code, params } = splitParts(url);

  const rawVersion = params.get('v');
  if (rawVersion !== String(SUPPORTED_VERSION)) {
    throw new InvalidFriendLinkError('unsupported-version', 'Unsupported friends link version');
  }
  if (server === null || server === '') {
    throw new InvalidFriendLinkError('missing-server', 'The friends link names no server ("s")');
  }
  if (code === null || code === '') {
    throw new InvalidFriendLinkError('missing-code', 'The friends link contains no friend code');
  }
  if (!CODE_PATTERN.test(code)) {
    throw new InvalidFriendLinkError('invalid-code', 'The friend code has an invalid shape');
  }
  const fingerprint = params.get('fp');
  if (fingerprint === null || fingerprint === '') {
    throw new InvalidFriendLinkError('missing-fingerprint', 'The friends link has no fingerprint');
  }
  if (!FINGERPRINT_PATTERN.test(fingerprint)) {
    throw new InvalidFriendLinkError('invalid-fingerprint', 'The fingerprint has an invalid shape');
  }

  const link: FriendLink = {
    serverBaseUrl: normalizeServer(server),
    code,
    fingerprint,
    version: SUPPORTED_VERSION,
  };
  if (params.get('kind') === 'mcp') link.kind = 'mcp';
  if (params.get('sas') === '1') link.sas = true;
  return link;
}

function splitParts(url: URL): Parts {
  if (url.protocol === CUSTOM_SCHEME) {
    if (url.hostname !== 'friend') {
      throw new InvalidFriendLinkError('malformed-url', 'Not a friends link');
    }
    return {
      server: url.searchParams.get('s'),
      code: url.searchParams.get('c'),
      params: url.searchParams,
    };
  }
  if (url.protocol !== 'https:') {
    throw new InvalidFriendLinkError('malformed-url', 'Unsupported protocol');
  }

  const params = new URLSearchParams(url.hash.replace(/^#/, ''));
  const segments = url.pathname.split('/').filter((segment) => segment !== '');
  const last = segments.pop();
  if (last === 'friend') {
    // Form B: the page host is irrelevant, `s` and `c` are in the fragment.
    return { server: params.get('s'), code: params.get('c'), params };
  }
  if (segments[segments.length - 1] === 'friend') {
    // Form A: the server is everything before `/friend/<code>`.
    segments.pop();
    const basePath = segments.map((segment) => `/${segment}`).join('');
    return { server: `${url.origin}${basePath}`, code: last ?? null, params };
  }
  throw new InvalidFriendLinkError('malformed-url', 'Not a friends link');
}

function normalizeServer(server: string): string {
  let url: URL;
  try {
    url = new URL(server);
  } catch {
    throw new InvalidFriendLinkError('invalid-server', 'The server is not a valid URL');
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new InvalidFriendLinkError('invalid-server', 'The server must be a plain https URL');
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}
