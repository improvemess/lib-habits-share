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

### Domains

- `crypto` — `ShareCipherService`: AES-256-GCM seal/open matching `v1.` + base64url(nonce‖ciphertext‖tag).
- `share-context` — `ShareContextService`: builds the AAD binding a ciphertext to its share and purpose (plus the legacy AAD of app versions before the rename, still accepted when reading).
- `habit-payload` — `HabitMetadataMapper` / `HabitEntryMapper`: decrypted JSON ↔ `HabitMetadata` / `HabitEntry`.
- `share-sync` — `ShareSyncService`: redeems invites and reads shares from a habits-server instance; `parseInviteUrl`: splits an invite link into server, code and key.
- `share-reader` — `ShareReaderService`: the main entry point, composing the above into `readShare(OrFail)`.
- `habit-overview` — `HabitOverviewService`: lists and reads a set of shares with per-share error isolation, plus the `fields` selection and TSV rendering shared by the MCP servers.
- `habit-summary` — `HabitSummaryService`: status, current streak, and 30-day completion rate from entries.

A failed `redeemInviteOrFail` throws an `InviteRedeemError` with `reason` `invalid`, `already-redeemed`,
`expired` or `share-ended` when habits-server reports it (it sends a machine-readable `code`), so a UI can
tell the user to ask the sharer for a new invite. It extends `ShareSyncError`, so existing handlers keep working.

Every operation that can fail has a base variant (returns `undefined`) and an `OrFail` variant (throws a
descriptive error) — see the corresponding `*.errors.ts` files for the error types.
