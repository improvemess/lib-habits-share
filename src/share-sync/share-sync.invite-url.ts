import { InvalidInviteUrlError } from './share-sync.errors.js';
import type { InviteLink } from './share-sync.types.js';

const SUPPORTED_VERSION = 1;

/**
 * Parses an invite link of the form `https://<server>[/<base-path>]/invite/<code>#k=<key>&v=1`.
 * The key travels in the URL fragment so that it never reaches a server. A missing `v` means
 * version 1. Throws {@link InvalidInviteUrlError} for anything else.
 */
export function parseInviteUrl(inviteUrl: string): InviteLink {
  let url: URL;
  try {
    url = new URL(inviteUrl.trim());
  } catch (cause) {
    throw new InvalidInviteUrlError('malformed-url', `Not a valid URL: ${String(cause)}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new InvalidInviteUrlError('malformed-url', `Unsupported protocol: ${url.protocol}`);
  }

  const segments = url.pathname.split('/').filter((segment) => segment !== '');
  const code = segments.pop();
  if (code === undefined || code === 'invite') {
    throw new InvalidInviteUrlError('missing-code', 'The invite link contains no invite code');
  }
  if (segments[segments.length - 1] === 'invite') segments.pop();

  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const key = fragment.get('k');
  if (key === null || key === '') {
    throw new InvalidInviteUrlError('missing-key', 'The invite link contains no key ("#k=…")');
  }
  const rawVersion = fragment.get('v');
  const version = rawVersion === null ? SUPPORTED_VERSION : Number(rawVersion);
  if (version !== SUPPORTED_VERSION) {
    throw new InvalidInviteUrlError(
      'unsupported-version',
      `Unsupported invite link version: ${rawVersion ?? ''}`,
    );
  }

  const basePath = segments.map((segment) => `/${segment}`).join('');
  return {
    serverBaseUrl: `${url.protocol}//${url.host}${basePath}`,
    code: decodeURIComponent(code),
    key,
    version,
  };
}
