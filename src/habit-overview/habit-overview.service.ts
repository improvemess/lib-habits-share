import { DecryptionFailedError } from '../crypto/index.js';
import { ShareAccessError, ShareNotFoundError } from '../share-sync/index.js';
import { HabitSummaryService } from '../habit-summary/index.js';
import {
  ShareReaderService,
  type ShareCredentials,
  type SharedHabit,
} from '../share-reader/index.js';
import { InvalidDateRangeError } from './habit-overview.errors.js';
import type {
  EntryDateRange,
  HabitEntriesResult,
  HabitJointStatus,
  HabitListItem,
  ShareConfig,
  ShareErrorReason,
} from './habit-overview.types.js';

function toCredentials(share: ShareConfig): ShareCredentials {
  return {
    shareId: share.shareId,
    serverBaseUrl: share.serverBaseUrl,
    readerToken: share.readerToken,
    key: Buffer.from(share.key, 'base64url'),
  };
}

function errorReasonOf(error: unknown): ShareErrorReason {
  if (error instanceof ShareAccessError) return error.reason;
  if (error instanceof ShareNotFoundError) return 'not-found';
  if (error instanceof DecryptionFailedError) return 'stale-key';
  return 'other';
}

function findShare(shares: ShareConfig[], shareIdOrLabel: string): ShareConfig | undefined {
  return shares.find((share) => share.shareId === shareIdOrLabel || share.label === shareIdOrLabel);
}

function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

function assertValidRange({ from, to }: EntryDateRange): void {
  for (const [bound, value] of Object.entries({ from, to })) {
    if (value !== undefined && !isCalendarDay(value)) {
      throw new InvalidDateRangeError(`"${bound}" is not a YYYY-MM-DD date: ${value}`);
    }
  }
  if (from !== undefined && to !== undefined && from > to) {
    throw new InvalidDateRangeError(`"from" (${from}) is after "to" (${to})`);
  }
}

function isInRange(date: string, { from, to }: EntryDateRange): boolean {
  return (from === undefined || date >= from) && (to === undefined || date <= to);
}

/**
 * Resolves the current, decrypted state of a list of shares, each against its own
 * habits-server, and derives a compact summary. Holds no state of its own: the caller
 * supplies the share credentials on every call. One failing share does not fail the
 * list; it is reported with `status: 'error'`.
 */
export class HabitOverviewService {
  public static createInstance(
    reader: ShareReaderService = ShareReaderService.createInstance(),
    summarizer: HabitSummaryService = HabitSummaryService.createInstance(),
  ): HabitOverviewService {
    return new HabitOverviewService(reader, summarizer);
  }

  constructor(
    private readonly reader: ShareReaderService,
    private readonly summarizer: HabitSummaryService,
  ) {}

  /**
   * `referenceDate` (`YYYY-MM-DD`) is the caller's "today" for streak and completion rate;
   * without it the current UTC date is used.
   */
  public async listShares(shares: ShareConfig[], referenceDate?: string): Promise<HabitListItem[]> {
    return Promise.all(shares.map((share) => this.describeShare(share, referenceDate)));
  }

  /**
   * `range` only limits the returned `entries`; the summary fields always cover every entry
   * read. It is applied after decryption and never sent to the habits-server.
   */
  public async getEntries(
    shares: ShareConfig[],
    shareIdOrLabel: string,
    since?: number,
    range: EntryDateRange = {},
    referenceDate?: string,
  ): Promise<HabitEntriesResult | undefined> {
    assertValidRange(range);
    const share = findShare(shares, shareIdOrLabel);
    if (share === undefined) return undefined;

    const shared = await this.reader.readShareOrFail(toCredentials(share), since);
    const summary = this.summarizer.summarize(shared.entries, referenceDate);

    return {
      shareId: share.shareId,
      label: share.label,
      sharedBy: share.sharedBy,
      status: shared.status,
      revision: shared.revision,
      kind: shared.metadata?.kind,
      permissions: shared.permissions,
      entries: shared.entries
        .filter((entry) => isInRange(entry.date, range))
        .map((entry) => ({
          date: entry.date,
          state: entry.state,
          value: entry.value,
          ...(entry.joint === undefined ? {} : { joint: entry.joint }),
        })),
      ...this.describeJoint(shared, referenceDate),
      currentStatus: summary.currentStatus,
      lastCheckInDate: summary.lastCheckInDate,
      currentStreakDays: summary.currentStreakDays,
      completionRateLast30Days: summary.completionRateLast30Days,
    };
  }

  private describeJoint(
    shared: SharedHabit,
    referenceDate: string = new Date().toISOString().slice(0, 10),
  ): { joint?: HabitJointStatus } {
    const id = shared.metadata?.joint?.id;
    if (id === undefined) return {};
    const result = this.summarizer.findJointResult(shared.entries, referenceDate);
    return {
      joint: {
        id,
        doneToday: result?.done,
        doneCount: result?.doneCount,
        memberCount: result?.memberCount,
      },
    };
  }

  private async describeShare(
    share: ShareConfig,
    referenceDate: string | undefined,
  ): Promise<HabitListItem> {
    try {
      const shared = await this.reader.readShareOrFail(toCredentials(share));
      const summary = this.summarizer.summarize(shared.entries, referenceDate);
      return {
        shareId: share.shareId,
        label: share.label,
        sharedBy: share.sharedBy,
        status: shared.status,
        name: shared.metadata?.name,
        type: shared.metadata?.type,
        kind: shared.metadata?.kind,
        permissions: shared.permissions,
        color: shared.metadata?.color,
        unit: shared.metadata?.unit,
        historyStart: shared.metadata?.historyStart,
        currentStatus: summary.currentStatus,
        lastCheckInDate: summary.lastCheckInDate,
        currentStreakDays: summary.currentStreakDays,
        completionRateLast30Days: summary.completionRateLast30Days,
        ...this.describeJoint(shared, referenceDate),
        error: undefined,
        errorReason: undefined,
      };
    } catch (err) {
      return {
        shareId: share.shareId,
        label: share.label,
        sharedBy: share.sharedBy,
        status: 'error',
        name: undefined,
        type: undefined,
        kind: undefined,
        color: undefined,
        unit: undefined,
        historyStart: undefined,
        currentStatus: 'NONE',
        lastCheckInDate: undefined,
        currentStreakDays: 0,
        completionRateLast30Days: 0,
        error: err instanceof Error ? err.message : 'Unknown error',
        errorReason: errorReasonOf(err),
      };
    }
  }
}
