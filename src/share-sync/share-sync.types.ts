import type { PeerDevice } from '../friend-grant/index.js';

export type ReaderCredentials = {
  shareId: string;
  readerToken: string;
};

export type ShareStatus = 'active' | 'inactive' | 'ended';

export type ShareEntrySnapshot = {
  date: string;
  data: string;
  updatedAt: string;
  deviceId: string;
};

/** The raw (still encrypted) response of `GET /api/v1/shares/{id}`. */
export type ShareSnapshot = {
  status: ShareStatus;
  meta: string | undefined;
  revision: number;
  /**
   * The share's key revision (grows when the sharer rotates the key). `undefined` for servers
   * without link-less sharing. After a new revision, read from `since=0` again.
   */
  keyRevision?: number | undefined;
  entries: ShareEntrySnapshot[];
};

/** The parts of a friends link. It carries no secret: only a single-use code and a public fingerprint. */
export type FriendLink = {
  /** habits-server base URL including its base path, without trailing slash. */
  serverBaseUrl: string;
  code: string;
  /** The issuer's canonical 60-digit fingerprint, to pin the key on first contact. */
  fingerprint: string;
  version: number;
  /** `'mcp'` if the link says its issuer is an MCP server. An unauthenticated hint, for wording only. */
  kind?: 'mcp';
};

/** The parts of an invite link (`https://<server>/invite/<code>#k=<key>&v=1`). */
export type InviteLink = {
  serverBaseUrl: string;
  code: string;
  /** The share key from the URL fragment. Treat it as a secret. */
  key: string;
  version: number;
};

/** A friend's (or the issuer's) public identity as habits-server returns it. */
export type FriendPeerKeys = {
  identityId: string;
  x25519PublicKey: string;
  ed25519PublicKey: string;
  /** The server's claim. Recompute it from the keys with `ShareIdentityService` and ignore this value. */
  fingerprint: string;
  displayName: string | undefined;
};

/** The answer of `POST /api/v1/identities`. */
export type RegisteredIdentity = {
  identityId: string;
  personId: string;
  fingerprint: string;
  ownerId: string | undefined;
  createdAt: string;
};

export type IdentityChallenge = {
  challengeId: string;
  nonce: string;
  expiresAt: string;
};

/** A session token (`it_...`) for the identity endpoints, valid for a few minutes. */
export type IdentitySession = {
  sessionToken: string;
  expiresAt: string;
};

export type CreatedFriendCode = {
  codeId: string;
  code: string;
  /** The server-hosted link without fragment; append `#fp=<fingerprint>&v=1` (see `buildFriendLink`). */
  url: string;
  fingerprint: string;
  expiresAt: string;
};

export type ResolvedFriendCode = {
  issuer: FriendPeerKeys;
  expiresAt: string;
};

export type FriendRequestState = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';

export type SentFriendRequest = {
  requestId: string;
  state: FriendRequestState;
  issuer: FriendPeerKeys;
  expiresAt: string;
};

export type FriendRequestDirection = 'incoming' | 'outgoing';

export type FriendRequest = {
  requestId: string;
  direction: FriendRequestDirection;
  state: FriendRequestState;
  peer: FriendPeerKeys;
  createdAt: string;
  expiresAt: string;
};

export type AcceptedFriendRequest = {
  friendshipId: string;
  peer: FriendPeerKeys;
};

export type FriendshipSummary = {
  friendshipId: string;
  state: 'active' | 'ended';
  endedReason: 'removed' | 'identity_expired' | undefined;
  peer: { personId: string; displayName: string | undefined; fingerprint: string };
  createdAt: string;
  endedAt: string | undefined;
};

/** `GET /api/v1/friendships/{id}`: the peer person and its devices, still to be verified on the client. */
export type Friendship = {
  friendshipId: string;
  state: 'active' | 'ended';
  peer: { personId: string; displayName: string | undefined; devices: PeerDevice[] };
};

/** A grant waiting in the inbox of the signed-in identity. */
export type InboxItem = {
  grantId: string;
  friendshipId: string;
  shareId: string;
  keyRevision: number;
  /** The sealed share key (`g1....`). */
  grant: string;
  senderIdentityId: string;
  senderSignature: string;
  createdAt: string;
  expiresAt: string;
};

/** What redeeming a grant returns once: store it together with the share key and the server. */
export type RedeemedGrant = {
  shareId: string;
  readerId: string;
  readerToken: string;
  keyRevision: number;
};

export type FriendCodeOptions = {
  displayName?: string;
  /** Lifetime in hours, up to 168. The server's default is 24. */
  ttlHours?: number;
};
