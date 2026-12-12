export { ShareSyncService } from './share-sync.service.js';
export type { FetchLike } from './share-sync.service.js';
export { ShareSnapshotMapper } from './share-sync.mapper.js';
export { FriendApiMapper } from './share-sync.friend.mapper.js';
export {
  FriendApiError,
  GrantRedeemError,
  InvalidFriendLinkError,
  ShareAccessError,
  ShareNotFoundError,
  ShareSyncError,
} from './share-sync.errors.js';
export type {
  FriendApiErrorCode,
  GrantRedeemFailureReason,
  InvalidFriendLinkReason,
  ShareAccessFailureReason,
} from './share-sync.errors.js';
export { parseFriendLink } from './share-sync.friend-link.js';
export type {
  AcceptedFriendRequest,
  CreatedFriendCode,
  FriendCodeOptions,
  FriendPeerKeys,
  FriendRequest,
  FriendRequestDirection,
  FriendRequestState,
  Friendship,
  FriendshipSummary,
  IdentityChallenge,
  IdentitySession,
  InboxItem,
  FriendLink,
  ReaderCredentials,
  RedeemedGrant,
  RegisteredIdentity,
  ResolvedFriendCode,
  SentFriendRequest,
  ShareEntrySnapshot,
  ShareSnapshot,
  ShareStatus,
  VerifiableFriendCode,
  VerifiableFriendCodeOptions,
} from './share-sync.types.js';
