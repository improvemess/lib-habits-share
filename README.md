# lib-habits-share

Domain logic for reading end-to-end encrypted habit shares from a
[habits-server](https://github.com/improvemess/habits-server) instance:
AES-256-GCM decryption, payload parsing, incremental sync, and a quick
status/streak summary — matching the sharing format of
[Improvemess Habits](https://github.com/improvemess/habits) byte-for-byte. No persistence, no HTTP server:
this is a library for building things like an MCP server or an API on top.

## Installation

To install lib-habits-share, use npm:

```bash
npm install @improvemess/lib-habits-share
```

## Usage

This package is ESM-only. Use `import`, not `require`.

```typescript
import { ShareReaderService, HabitSummaryService } from '@improvemess/lib-habits-share';

const reader = ShareReaderService.createInstance();

const credentials = {
  shareId: '9f8e7d6c-5b4a-4f3e-a2d1-c0b9a8f7e6d5',
  serverBaseUrl: 'https://habits.example.com',
  readerToken: 'rt_...',
  key: Buffer.from('...', 'base64url'), // from the invite link's #k= fragment
};

const share = await reader.readShareOrFail(credentials);
console.log(share.metadata?.name, share.entries.length);

const summary = HabitSummaryService.createInstance().summarize(share.entries);
console.log(summary.currentStatus, summary.currentStreakDays);
```

Redeeming an invite code once, to get the `shareId` and `readerToken` to store:

```typescript
import { ShareSyncService } from '@improvemess/lib-habits-share';

const { shareId, readerToken } = await ShareSyncService.createInstance().redeemInviteOrFail(
  'https://habits.example.com',
  '<code from the invite link>',
  'My device',
);
```

Splitting an invite link (`https://<server>/invite/<code>#k=<key>&v=1`) into its parts. It throws an
`InvalidInviteUrlError` whose `reason` is `malformed-url`, `missing-code`, `missing-key` or
`unsupported-version`:

```typescript
import { ShareSyncService, parseInviteUrl } from '@improvemess/lib-habits-share';

const { serverBaseUrl, code, key } = parseInviteUrl(inviteUrl);
const { shareId, readerToken } = await ShareSyncService.createInstance().redeemInviteOrFail(
  serverBaseUrl,
  code,
);
// `key` (the share key) is a secret; keep it with the reader token.
```

Link-less sharing (no invite link): a device identity is an X25519 key pair (for grants) plus an Ed25519
key pair (for signatures). `ShareIdentityService` generates and restores it, computes the fingerprint
(safety number, 60 digits over both public keys) and signs the messages habits-server verifies. Keys are
raw 32 bytes (`Buffer`, or base64url as in the API); the library stores nothing, so keep the private keys
yourself. Output matches the [spec test vectors](https://github.com/improvemess/habits-server/blob/main/docs/link-less-sharing.md)
byte for byte.

```typescript
import { ShareIdentityService } from '@improvemess/lib-habits-share';

const identities = ShareIdentityService.createInstance();
const identity = identities.generateIdentity(); // { x25519: { privateKey, publicKey }, ed25519: { ... } }
const fingerprint = identities.fingerprintOf(identity); // 60 digits
console.log(identities.formatFingerprintOrFail(fingerprint)); // "15858 57809 ..." for display

// Body fields of POST /api/v1/identities (proof of possession of the Ed25519 key)
const registration = identities.signRegistrationOrFail(identity, 'https://habits.example.com/habits');

// Answer a challenge to get a session
const signature = identities.signChallengeOrFail(identity, {
  serverBaseUrl: 'https://habits.example.com/habits',
  identityId,
  challengeId,
  nonce,
});

// A friend's devices: only those whose endorsement chain leads to the pinned root are trusted
const trusted = identities.verifyPeerDevices(serverBaseUrl, pinnedRootKeys, friendship.peer.devices);
```

Also: `restoreIdentity(OrFail)` (from the two private keys), `computeFingerprint(OrFail)` (from two public
keys), `normalizeFingerprint(OrFail)` (user input to the canonical form), `normalizeServerBaseUrl(OrFail)`
(the form that signed messages contain), `signEndorsement(OrFail)` / `verifyEndorsement`,
`verifyRegistration` and `verifyChallenge`.

Sharing a key without a link: `FriendGrantService` seals a share key to one recipient device (a *grant*,
`g1.` + base64url, 126 characters; ephemeral X25519, HKDF-SHA256, AES-256-GCM) and opens it again. The
AAD (`ShareContextService.grantAad(shareId, keyRevision, recipientFingerprint)`) binds a grant to one
share, one key revision and one recipient device. Every grant carries a detached Ed25519 signature of the
sharer's device, which the recipient must verify before it unseals or redeems.

```typescript
import { FriendGrantService, GrantSenderUnverifiedError, GrantUnwrapFailedError } from '@improvemess/lib-habits-share';

const grants = FriendGrantService.createInstance();

// Sharer: one grant per active, verified device of the friend
const grant = grants.wrapShareKeyOrFail({ shareKey, shareId, keyRevision: 1, recipient: friendDevice });
const signature = grants.signGrantOrFail({
  sender: myIdentity,
  serverBaseUrl,
  shareId,
  keyRevision: 1,
  recipientFingerprint: friendDevice.fingerprint,
  grant,
});

// Recipient: verifies the sender signature, then unseals with its own identity
try {
  const key = grants.openGrantOrFail({ item: inboxItem, serverBaseUrl, sender: senderDevice, recipient: myIdentity });
} catch (error) {
  // GrantSenderUnverifiedError (code "grant_sender_unverified"): do not redeem, offer to discard
  // GrantUnwrapFailedError (code "grant_unseal_failed"): wrong device/share/revision or tampered
}
```

The lower-level `unwrapShareKey(OrFail)` only unseals (the AAD uses the inbox item's `shareId` and
`keyRevision` and your own fingerprint); `verifyGrantSignature` checks the sender alone. Both errors extend
`FriendGrantError` and never contain keys. `FriendGrantService.createInstance(entropy)` accepts the
randomness (ephemeral key, nonce) for deterministic tests.

The friends API of `ShareSyncService` (all take the server base URL first; every method has an `OrFail`
variant, void operations return `boolean` in the base variant):

- Identity: `registerIdentity` (body from `ShareIdentityService.signRegistration`), `createChallenge`,
  `createSession`, and `signIn(OrFail)` (challenge + signature + session in one call, returns the
  `it_...` session token, valid about 15 minutes), `deleteIdentity`.
- Friends: `createFriendCode`, `resolveFriendCode`, `sendFriendRequest`, `listFriendRequests`,
  `acceptFriendRequest`, `declineFriendRequest`, `cancelFriendRequest`, `listFriendships`,
  `getFriendship` (the peer's devices, to be checked with `ShareIdentityService.verifyPeerDevices`),
  `removeFriendship`.
- Inbox: `listInbox`, `redeemGrant`, `discardGrant`.

POSTs are never retried after a network error (challenges, codes and redemptions are single use).
Failures throw a `FriendApiError` with the stable `code` of habits-server (`session_expired`,
`friendship_ended`, ...) and the HTTP `status`; `redeemGrantOrFail` throws a `GrantRedeemError` whose `reason` is
`unknown`, `already-redeemed`, `expired`, `friendship-ended`, `share-ended` or `key-rotated`. Both extend
`ShareSyncError` and never contain tokens, keys or codes.

```typescript
import { FriendGrantService, ShareReaderService, ShareSyncService } from '@improvemess/lib-habits-share';

const sync = ShareSyncService.createInstance();
const session = await sync.signInOrFail(serverBaseUrl, identityId, identity);
for (const item of await sync.listInboxOrFail(serverBaseUrl, session.sessionToken)) {
  // sender: a device of the friendship that verified against the pinned root
  const key = FriendGrantService.createInstance().openGrantOrFail({ item, serverBaseUrl, sender, recipient: identity });
  const { readerToken, keyRevision } = await sync.redeemGrantOrFail(serverBaseUrl, session.sessionToken, item.grantId);
  // store key, readerToken, keyRevision and serverBaseUrl together, then read:
  await ShareReaderService.createInstance().readShareOrFail({ shareId: item.shareId, serverBaseUrl, readerToken, key });
}
```

Reading after revocation or key rotation: `getShareOrFail` / `readShareOrFail` throw a `ShareAccessError`
(extends `ShareSyncError`) whose `reason` is `access-revoked` (show "access removed"), `reader-expired` (ask
the sharer to share again) or `stale-key` (the key was rotated: fetch the inbox, a grant with a higher
`keyRevision` for the known share replaces key, reader token and revision; then read from `since=0`).
`SharedHabit.keyRevision` and `ShareSnapshot.keyRevision` report the revision (`undefined` on older servers).
`HabitOverviewService.listShares` isolates each share and sets `errorReason` (`access-revoked`,
`reader-expired`, `stale-key` — also for a key that no longer decrypts —, `not-found`, `other`) on failed items.

Splitting a friends link (no secret inside; spec: habits-server `docs/link-less-sharing.md`, section 8)
into its parts. All three forms are understood: `https://<server>[/<base-path>]/friend/<code>#fp=<fingerprint>&v=1`,
`https://<host>/friend#s=<server>&c=<code>&fp=<fingerprint>&v=1` and
`improvemess-habits://friend?s=<server>&c=<code>&fp=<fingerprint>&v=1`. `v` is mandatory. It throws an
`InvalidFriendLinkError` whose `reason` is `malformed-url`, `missing-server`, `invalid-server`,
`missing-code`, `invalid-code`, `missing-fingerprint`, `invalid-fingerprint` or `unsupported-version`;
its message never contains the code or the fingerprint.

A link may additionally carry `kind=mcp` (next to `v=1`; in form C as a query parameter), which is returned as
`kind: 'mcp'`. Without it, or with any other value, `kind` is absent. It is an unauthenticated hint, so use it
for wording only, never to skip the fingerprint comparison:

```typescript
import { parseFriendLink } from '@improvemess/lib-habits-share';

const { serverBaseUrl, code, fingerprint } = parseFriendLink(friendLink);
// Compare `fingerprint` with the keys the server returns for `code`; keep the manual comparison.
```

### Domains

- `crypto` — `ShareCipherService`: AES-256-GCM seal/open matching `v1.` + base64url(nonce‖ciphertext‖tag).
- `share-context` — `ShareContextService`: builds the AAD binding a ciphertext to its share and purpose (plus the legacy AAD of app versions before the rename, still accepted when reading).
- `habit-payload` — `HabitMetadataMapper` / `HabitEntryMapper`: decrypted JSON ↔ `HabitMetadata` / `HabitEntry`.
- `share-sync` — `ShareSyncService`: redeems invites and reads shares from a habits-server instance; `parseInviteUrl`: splits an invite link into server, code and key.
- `friend-grant` — `ShareIdentityService` (device identities, fingerprint, signed messages) and `FriendGrantService` (seal/unseal grants, sender signature) for link-less sharing.
- `share-sync` — `ShareSyncService`: redeems invites and reads shares from a habits-server instance; `parseInviteUrl`: splits an invite link into server, code and key; `parseFriendLink`: splits a friends link into server, code and fingerprint.
- `share-reader` — `ShareReaderService`: the main entry point, composing the above into `readShare(OrFail)`.
- `habit-overview` — `HabitOverviewService`: lists and reads a set of shares with per-share error isolation, plus the `fields` selection and TSV rendering shared by the MCP servers.
- `habit-summary` — `HabitSummaryService`: status, current streak, and 30-day completion rate from entries.

A failed `redeemInviteOrFail` throws an `InviteRedeemError` with `reason` `invalid`, `already-redeemed`,
`expired` or `share-ended` when habits-server reports it (it sends a machine-readable `code`), so a UI can
tell the user to ask the sharer for a new invite. It extends `ShareSyncError`, so existing handlers keep working.

Every operation that can fail has a base variant (returns `undefined`) and an `OrFail` variant (throws a
descriptive error) — see the corresponding `*.errors.ts` files for the error types.
