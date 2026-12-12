import { beforeAll, describe, expect, test } from 'vitest';
import { ShareIdentityService, type ShareIdentity } from '../friend-grant/index.js';
import { UnsupportedServerError, ShareSyncService, WriteSubmitError } from '../share-sync/index.js';
import { mockJsonResponse, mockRoutedFetch } from '../share-sync/share-sync.mocks.js';
import {
  WriteContentInvalidError,
  WriteRequestService,
  type WriteAck,
} from '../write-request/index.js';
import { OwnerKeyChangedError } from './write-client.errors.js';
import { WriteClientService } from './write-client.service.js';
import type { SubmitWriteInput } from './write-client.types.js';

const SERVER = 'https://habits.example.com/habits';
const SHARE_ID = '9f8e7d6c-5b4a-4f3e-a2d1-c0b9a8f7e6d5';
const REQUEST_ID = '3f2a9c1e-7b4d-4e8a-9c2f-5a6b7c8d9e0f';
const SHARE_KEY = Buffer.alloc(32, 7);
const NOW = new Date('2026-12-12T07:20:00.000Z');
const DISCOVERY = `GET ${SERVER}/.well-known/improvemess-habits-server`;
const REQUESTS = `/shares/${SHARE_ID}/write-requests`;

const identities = ShareIdentityService.createInstance();
const writes = WriteRequestService.createInstance();

let owner: ShareIdentity;
let sender: ShareIdentity;
let input: SubmitWriteInput;

beforeAll(() => {
  owner = identities.generateIdentity();
  sender = identities.generateIdentity();
  input = {
    serverBaseUrl: SERVER,
    sessionToken: 'it_session',
    identity: sender,
    friendshipId: 'friendship-1',
    ownerRoot: publicKeys(owner),
    shareId: SHARE_ID,
    shareKey: SHARE_KEY,
    keyRevision: 1,
    kind: 'YES_NO',
    requestId: REQUEST_ID,
    date: '2026-12-12',
    op: 'set',
    state: 'YES',
  };
});

function publicKeys(identity: ShareIdentity): {
  x25519PublicKey: string;
  ed25519PublicKey: string;
} {
  return {
    x25519PublicKey: identity.x25519.publicKey.toString('base64url'),
    ed25519PublicKey: identity.ed25519.publicKey.toString('base64url'),
  };
}

function friendship(device: ShareIdentity): () => Response {
  return mockJsonResponse({
    friendshipId: 'friendship-1',
    state: 'active',
    peer: {
      personId: 'person-1',
      devices: [
        {
          identityId: 'owner-device',
          ...publicKeys(device),
          fingerprint: identities.fingerprintOf(device),
          endorsement: null,
          state: 'active',
        },
      ],
    },
  });
}

/** A stored request as the server lists it, sealed by the sender and optionally answered. */
function storedRequest(ack?: WriteAck, signer: ShareIdentity = owner): Record<string, unknown> {
  const sealed = writes.sealRequestOrFail({
    serverBaseUrl: SERVER,
    shareKey: SHARE_KEY,
    sender,
    ownerRoot: publicKeys(owner),
    kind: 'YES_NO',
    request: {
      requestId: REQUEST_ID,
      shareId: SHARE_ID,
      keyRevision: 1,
      date: '2026-12-12',
      op: 'set',
      state: 'YES',
      createdAt: NOW.toISOString(),
      expiresAt: '2026-12-19T07:20:00.000Z',
    },
  });
  const answer =
    ack === undefined
      ? null
      : {
          ...writes.sealAckOrFail({
            serverBaseUrl: SERVER,
            shareKey: SHARE_KEY,
            shareId: SHARE_ID,
            keyRevision: 1,
            owner: signer,
            sender: publicKeys(sender),
            ack,
          }),
          signerIdentityId: 'owner-device',
          ackedAt: '2026-12-12T07:30:00.000Z',
        };
  return {
    ...sealed,
    writeRequestId: 'write-1',
    shareId: SHARE_ID,
    state: answer === null ? 'pending' : 'acked',
    createdAt: NOW.toISOString(),
    ack: answer,
  };
}

function setup(
  routes: Record<string, () => Response> = {},
): ReturnType<typeof mockRoutedFetch> & { client: WriteClientService } {
  const server = mockRoutedFetch(SERVER, {
    [DISCOVERY]: mockJsonResponse({ features: ['friends-v1', 'writes-v1'] }),
    'GET /friendships/friendship-1': friendship(owner),
    ...routes,
  });
  const client = WriteClientService.createInstance(
    ShareSyncService.createInstance(server.fetchImpl),
    writes,
    identities,
    () => NOW,
  );
  return { ...server, client };
}

describe('WriteClientService.submit', () => {
  test('submits a signed request that the owner can open and reports it as pending', async () => {
    const { client, calls } = setup({
      [`POST ${REQUESTS}`]: mockJsonResponse(storedRequest(), 201),
    });

    const result = await client.submitOrFail(input);

    const body = calls.find((call) => call.method === 'POST')?.body as {
      requestId: string;
      keyRevision: number;
      payload: string;
      signature: string;
    };
    const opened = writes.openRequestOrFail({
      serverBaseUrl: SERVER,
      shareKey: SHARE_KEY,
      kind: 'YES_NO',
      ownerRoot: publicKeys(owner),
      senderRoot: publicKeys(sender),
      senderDevices: [
        {
          identityId: 'sender-device',
          ...publicKeys(sender),
          fingerprint: identities.fingerprintOf(sender),
          endorsement: null,
          state: 'active',
        },
      ],
      item: { ...body, shareId: SHARE_ID, senderIdentityId: 'sender-device' },
    });
    expect(opened).toMatchObject({
      requestId: REQUEST_ID,
      state: 'YES',
      createdAt: '2026-12-12T07:20:00.000Z',
      expiresAt: '2026-12-19T07:20:00.000Z',
    });
    expect(result).toMatchObject({
      writeRequestId: 'write-1',
      status: 'pending',
      unverifiedAnswer: false,
      request: { date: '2026-12-12', state: 'YES' },
    });
  });

  test('returns the answer of an earlier attempt when the requestId is repeated', async () => {
    const { client } = setup({
      [`POST ${REQUESTS}`]: mockJsonResponse(
        storedRequest({ requestId: REQUEST_ID, status: 'applied' }),
      ),
    });

    const result = await client.submit(input);

    expect(result?.status).toBe('applied');
  });

  test('rejects fields that do not fit the kind before talking to the server', async () => {
    const { client, calls } = setup();

    await expect(client.submitOrFail({ ...input, op: 'add' })).rejects.toThrow(
      WriteContentInvalidError,
    );

    expect(calls).toHaveLength(0);
  });

  test('refuses a server without writes-v1', async () => {
    const { client, calls } = setup({
      [DISCOVERY]: mockJsonResponse({ apiVersions: ['v1'] }),
    });

    await expect(client.submitOrFail(input)).rejects.toThrow(UnsupportedServerError);

    expect(calls).toHaveLength(1);
  });

  test('does not send anything if the owner keys changed', async () => {
    const { client, calls } = setup({
      'GET /friendships/friendship-1': friendship(identities.generateIdentity()),
    });

    await expect(client.submitOrFail(input)).rejects.toThrow(OwnerKeyChangedError);

    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  test.each([
    ['write_not_allowed', 403, 'not-allowed'],
    ['key_rotated', 409, 'key-rotated'],
    ['request_id_conflict', 409, 'request-id-conflict'],
    ['signature_invalid', 401, 'signature-invalid'],
    ['share_ended', 410, 'share-ended'],
    ['rate_limited', 429, 'rate-limited'],
  ])('maps %s to a WriteSubmitError', async (code, status, reason) => {
    const { client } = setup({ [`POST ${REQUESTS}`]: mockJsonResponse({ code }, status) });

    const attempt = client.submitOrFail(input);

    await expect(attempt).rejects.toBeInstanceOf(WriteSubmitError);
    await expect(attempt).rejects.toMatchObject({ reason, status });
  });

  test('returns undefined in the base variant if the server refuses', async () => {
    const { client } = setup();

    expect(await client.submit(input)).toBeUndefined();
  });
});

describe('WriteClientService.list', () => {
  function listRoute(...items: Record<string, unknown>[]): Record<string, () => Response> {
    return { [`GET ${REQUESTS}`]: mockJsonResponse({ writeRequests: items }) };
  }

  test('reports a verified answer of the owner', async () => {
    const { client } = setup(
      listRoute(storedRequest({ requestId: REQUEST_ID, status: 'rejected', reason: 'date' })),
    );

    const [write] = await client.listOrFail(input);

    expect(write).toMatchObject({
      status: 'rejected',
      reason: 'date',
      answeredAt: '2026-12-12T07:30:00.000Z',
      unverifiedAnswer: false,
    });
  });

  test('does not count an answer that the owner did not sign', async () => {
    const { client } = setup(
      listRoute(
        storedRequest({ requestId: REQUEST_ID, status: 'applied' }, identities.generateIdentity()),
      ),
    );

    const [write] = await client.listOrFail(input);

    expect(write).toMatchObject({
      status: 'pending',
      unverifiedAnswer: true,
      answeredAt: undefined,
    });
  });

  test('never goes back from undone to applied', async () => {
    const { client } = setup(
      listRoute(storedRequest({ requestId: REQUEST_ID, status: 'applied', appliedValue: 2 })),
    );

    const [write] = await client.listOrFail({ ...input, undoneRequestIds: [REQUEST_ID] });

    expect(write).toMatchObject({ status: 'undone', appliedValue: undefined });
  });

  test('leaves the request out if it does not open with the current key', async () => {
    const { client } = setup(listRoute(storedRequest()));

    const [write] = await client.listOrFail({ ...input, shareKey: Buffer.alloc(32, 8) });

    expect(write).toMatchObject({ status: 'pending', request: undefined });
  });

  test('returns undefined in the base variant if the server cannot be listed', async () => {
    const { client } = setup();

    expect(await client.list(input)).toBeUndefined();
  });
});
