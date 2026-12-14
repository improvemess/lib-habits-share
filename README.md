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
  key: Buffer.from('...', 'base64url'), // the share key, unsealed from a friend's grant
};

const share = await reader.readShareOrFail(credentials);
console.log(share.metadata?.name, share.entries.length);

const summary = HabitSummaryService.createInstance().summarize(share.entries);
console.log(summary.currentStatus, summary.currentStreakDays);
```

Sharing works between friends: a device identity is an X25519 key pair (for grants) plus an Ed25519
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
Pass the sharer's display name as the optional `ShareConfig.sharedBy` (for example the sender of the grant)
and `HabitOverviewService` returns it as `sharedBy` on each `HabitListItem` (also on failed ones) and on the
`getEntries` result, so "how is Anna doing?" can be answered. It is `undefined` for shares without a name.

`HabitMetadata.kind` (`HabitKind`: `YES_NO`, `MEASURABLE`, `DURATION`, `TIME_OF_DAY` or `RECORD_ONLY`) says what an
entry records, so you can offer and validate the right value. `HabitOverviewService` returns it as `kind` on each
`HabitListItem` and on the `getEntries` result. Older app versions do not send it; it is then derived as `YES_NO`,
`MEASURABLE` or `RECORD_ONLY`, so a duration or time of day habit of such a sharer shows up as `MEASURABLE`.
A kind this version does not know is `undefined`: offer no write controls then.

### Joint habits

A joint habit is done together and only counts as done when every member did it (format: improvemess/habits
[`JOINT_HABITS.md`](https://github.com/improvemess/habits/blob/dev/docs/design/friends/JOINT_HABITS.md)). The sharer's
app computes the result; the library only reads it:

- `HabitMetadata.joint` (`HabitJoint`) is the sharer's view of the group: id, members, settings. It contains member
  fingerprints and names, so do not pass it on unfiltered.
- `HabitEntry.joint` (`JointDayResult`: `done`, `doneCount`, `memberCount`, and `from`/`to` for week, month and year
  units) is the group's result, independent of `state`. `getEntries` returns it on each entry. A day without an own
  entry has the state `UNKNOWN` and is no check-in.
- `HabitListItem.joint` and the `getEntries` result carry `HabitJointStatus`: `id`, `doneToday`, `doneCount` and
  `memberCount` for the unit containing `referenceDate`. The last three are `undefined` if there is no result, which
  does not mean that the group missed it. `memberCount - doneCount` members are missing.
- `HabitSummaryService.findJointResult(entries, date)` (and `findJointResultOrFail`) does the same lookup for any day.
  Rolling periods move daily, so only the window ending on the sharer's today is up to date.

`HabitJointMapper` maps the two blocks; an invalid block is ignored instead of failing the read.

`HabitOverviewService.getEntries` takes an optional date range to answer questions like "this week" or "in November".
`from` and `to` are `YYYY-MM-DD` days, both inclusive, and either may be omitted:

```typescript
import { HabitOverviewService, type ShareConfig } from '@improvemess/lib-habits-share';

declare const shares: ShareConfig[];

const november = await HabitOverviewService.createInstance().getEntries(shares, 'Running', undefined, {
  from: '2026-11-01',
  to: '2026-11-30',
});
```

The range only limits `entries`. The summary fields (`currentStatus`, `lastCheckInDate`, `currentStreakDays`,
`completionRateLast30Days`) still describe the habit as of today, over every entry read. Filtering happens locally
after decryption, so the habits-server learns nothing about the range. A value that is not a calendar day, or a
`from` after `to`, throws an `InvalidDateRangeError` before anything is read.

`HabitOverviewService.listShares` isolates each share and sets `errorReason` (`access-revoked`,
`reader-expired`, `stale-key` — also for a key that no longer decrypts —, `not-found`, `other`) on failed items.

Splitting a friends link (no secret inside; spec: habits-server `docs/link-less-sharing.md`, section 8)
into its parts. All three forms are understood: `https://<server>[/<base-path>]/friend/<code>#fp=<fingerprint>&v=1`,
`https://<host>/friend#s=<server>&c=<code>&fp=<fingerprint>&v=1` and
`improvemess-habits://friend?s=<server>&c=<code>&fp=<fingerprint>&v=1`. `v` is mandatory. It throws an
`InvalidFriendLinkError` whose `reason` is `malformed-url`, `missing-server`, `invalid-server`,
`missing-code`, `invalid-code`, `missing-fingerprint`, `invalid-fingerprint` or `unsupported-version`;
its message never contains the code or the fingerprint.

A link may carry `sas=1` (the issuer offers the emoji verification below), returned as `sas: true`.

A link may additionally carry `kind=mcp` (next to `v=1`; in form C as a query parameter), which is returned as
`kind: 'mcp'`. Without it, or with any other value, `kind` is absent. It is an unauthenticated hint, so use it
for wording only, never to skip the fingerprint comparison:

```typescript
import { parseFriendLink } from '@improvemess/lib-habits-share';

const { serverBaseUrl, code, fingerprint } = parseFriendLink(friendLink);
// Compare `fingerprint` with the keys the server returns for `code`; keep the manual comparison.
```

### Write requests

A friend can record an entry in a shared habit; the owner's device decides (habits-server
`docs/link-less-sharing.md`, section 17). `WriteRequestService` does the cryptography of both sides. A signature only
counts if the signing device chains to the pinned root you pass in, so hand over the root and the device list, not a
single key.

```typescript
import { WriteRequestService } from '@improvemess/lib-habits-share';

const writes = WriteRequestService.createInstance();

// Sender: the body of POST /api/v1/shares/{shareId}/write-requests
const body = writes.sealRequestOrFail({
  serverBaseUrl, shareKey, sender: identity, ownerRoot, kind: habit.kind,
  request: {
    requestId: randomUUID(), shareId, keyRevision, date: '2026-12-12', op: 'set', state: 'YES',
    createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  },
});

// Sender: `ack` of its request list; `undefined` counts as no answer
const answer = writes.openAck({
  serverBaseUrl, shareKey: keyOfRevision(ack.keyRevision), shareId, requestId: body.requestId,
  sender: identity, ownerRoot, ownerDevices: friendship.peer.devices, ack,
});
```

The owner calls `verifyRequest` or `openRequest(OrFail)` with an item of the pending list and answers with
`sealAck(OrFail)`. `openRequestOrFail` throws `WriteSignerUnverifiedError` (ignore the request) or
`WriteContentInvalidError` (answer `rejected`, reason `invalid`). Policy (permission, allowed days, expiry, repeated
request ids, conflicts) is up to the app. A sender that has seen `undone` must never go back to `applied`.

For the sender, `WriteClientService` does the whole round trip: it checks the server feature `writes-v1` and the
pinned owner root, seals, submits and verifies. A share is writable if its `permissions` contain `write` (on
`SharedHabit`, `HabitListItem` and the `getEntries` result; a hint, the server and the owner decide).

```typescript
import { WriteClientService, type WriteTarget } from '@improvemess/lib-habits-share';

const client = WriteClientService.createInstance();
const target: WriteTarget = {
  serverBaseUrl,
  sessionToken,
  identity,
  friendshipId,
  ownerRoot,
  shareId,
  shareKey,
};

const write = await client.submitOrFail({
  ...target,
  keyRevision,
  kind: habit.kind,
  requestId: randomUUID(),
  date: '2026-12-12',
  op: 'set',
  state: 'YES',
});
// write.status is normally 'pending': the owner's device applies it at its next sync

const all = await client.listOrFail({ ...target, undoneRequestIds });
```

- Retry with the same `requestId`: the server returns the stored request and changes nothing.
- `status` is `pending`, `applied`, `rejected` (with `reason`), `conflict`, `superseded`, `expired` or `undone`, and
  only an answer signed by a device of the pinned owner counts. `unverifiedAnswer` marks an answer that does not
  (also one that cannot be opened after a key rotation).
- `undone` is final. The library stores nothing: keep the `requestId`s reported as `undone` and pass them to `list`.
- Errors: `WriteSubmitError` (`not-allowed`, `key-rotated`, `request-id-conflict`, `signature-invalid`,
  `share-ended`, `rate-limited`), `UnsupportedServerError`, `OwnerKeyChangedError` (block the friend and compare
  fingerprints), `WriteContentInvalidError` (the fields do not fit the kind), otherwise `FriendApiError` /
  `ShareSyncError`.

`ShareSyncService` has the single calls: `getServerFeatures`, `submitWriteRequest` and `listWriteRequests`.

### Emoji verification

Two friends verify each other by comparing seven emojis instead of 60 digits (habits-server
`docs/link-less-sharing.md`, section 3.8; server feature `friends-sas-v1`). The library enforces the client rules;
the caller stores plain JSON records and shows the result.

**Issuer** (creates the friend code, for example a web page of a connected service):

1. Create the code with a commitment, and persist `sas` **before** showing the link. Add `sas=1` to the link only if
   `sas` is defined (the server echoed the commitment).
2. For every incoming request, before offering accept or decline, call `revealFriendRequest(OrFail)`. It locks the
   commitment to that request through your `lockStore`, then reveals the own value, then returns the emojis. Safe to
   repeat on every page load, also after accepting.
3. Show the result and let the user answer. "They match": `acceptFriendRequest`, check that the accepted peer's keys
   still give `outcome.requesterFingerprint`, pin them as verified. "They don't match":
   `declineFriendRequest` (or `removeFriendship`, and drop the pin).

```typescript
import { SasError, ShareSyncService, type SasIssuerRecord, type SasLockStore } from '@improvemess/lib-habits-share';

const sync = ShareSyncService.createInstance();

// 1
const { friendCode, sas } = await sync.createVerifiableFriendCodeOrFail(serverBaseUrl, sessionToken, {
  issuerFingerprint, // computed from your own keys
  displayName: 'Connected service',
});
if (sas !== undefined) await storage.addSasRecord(sas);

// 2, later
const lockStore: SasLockStore = {
  // Must be an atomic compare-and-set: an existing lock is never replaced, and a failed write rejects.
  lockOnce: (commitment, lock) =>
    storage.updateSasRecord(commitment, (record: SasIssuerRecord) => emojis.lockIssuerRecord(record, lock)),
};
try {
  const outcome = await sync.revealFriendRequestOrFail(serverBaseUrl, sessionToken, request, {
    ownFingerprints: [issuerFingerprint],
    lockStore,
  });
  if (outcome.status === 'emojis') {
    show(outcome.emojis.map((e) => `${e.emoji} ${e.names.en}`)); // all seven, in order, with names
  } else {
    showDigits(outcome.requesterFingerprint, outcome.reason); // say why there are no emojis
  }
} catch (error) {
  if (error instanceof SasError) warn(error.code); // sas_conflict, sas_reflection: do not offer to accept
  else throw error;
}
```

Here `emojis` is `EmojiVerificationService.createInstance()`. Drop a record after
`emojis.issuerRecordKeepUntil(record)`; `issuerNonce` is secret until revealed and does not belong in exports.

**Requester** (opens the link):

1. `resolveFriendCode`, then `emojis.prepareRequestOrFail({ serverBaseUrl, code, resolved, linkSas, linkFingerprint })`.
   It returns `digits` (no emoji check offered) or `emojis` with a record holding a fresh value. Call it again after
   every new resolve.
2. Persist the record, then `sendVerifiableFriendRequestOrFail(sessionToken, record, displayName)`. A missing or
   wrong echo cancels the request and throws `sas_downgraded`.
3. Later, `emojis.checkRevealOrFail(record, outgoingRequest, ownPublicKeys)` on the outgoing request (pending or
   accepted): `waiting`, `digits` (`not-revealed`) or `emojis`. On `sas_commitment_mismatch`, cancel the request or
   remove the friendship.

Digit fallbacks carry a `reason`: `not-offered`, `no-verification`, `no-requester-value`, `unknown-commitment` or
`not-revealed`. `SasError.code` is `sas_downgraded`, `sas_commitment_mismatch`, `sas_conflict`, `sas_reflection`,
`fingerprint_mismatch` or `peer_key_changed`. "Verified" is the user's answer only, never derived from a link or the
server. `SAS_EMOJIS` is the table with stable `id`s and English and German names; `computeCommitment`,
`computeEmojis` and `emojisFromIndices` (store the indices with the pin) are available on their own.

### Domains

- `crypto` — `ShareCipherService`: AES-256-GCM seal/open matching `v1.` + base64url(nonce‖ciphertext‖tag).
- `share-context` — `ShareContextService`: builds the AAD binding a ciphertext to its share and purpose (plus the legacy AAD of app versions before the rename, still accepted when reading).
- `habit-payload` — `HabitMetadataMapper` / `HabitEntryMapper`: decrypted JSON ↔ `HabitMetadata` / `HabitEntry`.
- `friend-grant` — `ShareIdentityService` (device identities, fingerprint, signed messages) and `FriendGrantService` (seal/unseal grants, sender signature) for link-less sharing.
- `emoji-verification` — `EmojiVerificationService`: commitment, emojis and the client security rules; `SAS_EMOJIS`.
- `share-sync` — `ShareSyncService`: the friends API, grants inbox and share reads of a habits-server instance; `parseFriendLink`: splits a friends link into server, code and fingerprint.
- `write-request` — `WriteRequestService`: seals, signs, verifies and opens write requests and their acknowledgements.
- `write-client` — `WriteClientService`: the sender side, submit and verified status.
- `share-reader` — `ShareReaderService`: the main entry point, composing the above into `readShare(OrFail)`.
- `habit-overview` — `HabitOverviewService`: lists and reads a set of shares with per-share error isolation, plus the `fields` selection and TSV rendering shared by the MCP servers.
- `habit-summary` — `HabitSummaryService`: status, current streak, and 30-day completion rate from entries.

Every operation that can fail has a base variant (returns `undefined`) and an `OrFail` variant (throws a
descriptive error) — see the corresponding `*.errors.ts` files for the error types.

## Third-party material

The emoji table and its English and German names come from the SAS emoji table of the
[Matrix specification](https://github.com/matrix-org/matrix-spec/blob/main/data-definitions/sas-emoji.json),
Copyright The Matrix.org Foundation C.I.C. and contributors, licensed under the
Apache License 2.0 (copy in `licenses/matrix-spec-LICENSE`). Changes: converted to TypeScript, ids added, other
languages left out.
