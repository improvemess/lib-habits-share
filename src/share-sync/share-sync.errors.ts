export class ShareSyncError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ShareSyncError';
  }
}

export class ShareNotFoundError extends ShareSyncError {
  constructor(shareId: string) {
    super(`Share not found or not accessible with this token: ${shareId}`);
    this.name = 'ShareNotFoundError';
  }
}
