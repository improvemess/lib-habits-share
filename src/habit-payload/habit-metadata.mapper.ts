import { HabitJointMapper } from './habit-joint.mapper.js';
import type {
  HabitKind,
  HabitMetadata,
  HabitPause,
  HabitTargetType,
  HabitType,
} from './habit-payload.types.js';

const PAYLOAD_VERSION = 1;
const HABIT_TYPES: readonly HabitType[] = ['YES_NO', 'NUMERICAL'];
const HABIT_KINDS: readonly HabitKind[] = [
  'YES_NO',
  'MEASURABLE',
  'DURATION',
  'TIME_OF_DAY',
  'RECORD_ONLY',
];
const TARGET_TYPES: readonly HabitTargetType[] = ['AT_LEAST', 'AT_MOST', 'BETWEEN'];

type RawPause = { start?: unknown; end?: unknown };

type RawMetadata = {
  v?: unknown;
  name?: unknown;
  description?: unknown;
  category?: unknown;
  color?: unknown;
  freqNum?: unknown;
  freqDen?: unknown;
  freqUnit?: unknown;
  intervalMode?: unknown;
  type?: unknown;
  kind?: unknown;
  unit?: unknown;
  target?: unknown;
  targetType?: unknown;
  targetUpper?: unknown;
  historyStart?: unknown;
  negativeSince?: unknown;
  calendarPeriod?: unknown;
  countDays?: unknown;
  recordOnly?: unknown;
  pauses?: unknown;
  joint?: unknown;
};

function parsePause(raw: unknown): HabitPause {
  const pause = raw as RawPause;
  if (typeof pause.start !== 'string' || typeof pause.end !== 'string') {
    throw new Error('Metadata has an invalid pause period');
  }
  return { start: pause.start, end: pause.end };
}

function parseKind(raw: unknown, type: HabitType, recordOnly: boolean): HabitKind | undefined {
  if (raw !== undefined) return HABIT_KINDS.find((kind) => kind === raw);
  if (type === 'YES_NO') return 'YES_NO';
  return recordOnly ? 'RECORD_ONLY' : 'MEASURABLE';
}

/** Maps the plaintext JSON of a habit's `meta` to/from `HabitMetadata`, matching the Improvemess Habits app's `SharePayloads`. */
export class HabitMetadataMapper {
  public static fromJson(encoded: string): HabitMetadata | undefined {
    try {
      return HabitMetadataMapper.fromJsonOrFail(encoded);
    } catch {
      return undefined;
    }
  }

  public static fromJsonOrFail(encoded: string): HabitMetadata {
    const raw = JSON.parse(encoded) as RawMetadata;

    if (raw.v !== PAYLOAD_VERSION) {
      throw new Error(`Unsupported metadata payload version ${JSON.stringify(raw.v)}`);
    }
    if (typeof raw.name !== 'string') {
      throw new Error('Metadata is missing "name"');
    }
    if (typeof raw.color !== 'number') {
      throw new Error('Metadata is missing "color"');
    }
    if (typeof raw.freqNum !== 'number' || raw.freqNum <= 0) {
      throw new Error('Metadata has an invalid "freqNum"');
    }
    if (typeof raw.freqDen !== 'number' || raw.freqDen <= 0) {
      throw new Error('Metadata has an invalid "freqDen"');
    }
    if (typeof raw.type !== 'string' || !HABIT_TYPES.includes(raw.type as HabitType)) {
      throw new Error(`Metadata has an unknown "type": ${JSON.stringify(raw.type)}`);
    }
    if (typeof raw.historyStart !== 'string') {
      throw new Error('Metadata is missing "historyStart"');
    }
    if (raw.targetType !== undefined && !TARGET_TYPES.includes(raw.targetType as HabitTargetType)) {
      throw new Error(`Metadata has an unknown "targetType": ${JSON.stringify(raw.targetType)}`);
    }

    const joint = HabitJointMapper.jointFromRaw(raw.joint);

    return {
      name: raw.name,
      description: typeof raw.description === 'string' ? raw.description : '',
      category: typeof raw.category === 'string' ? raw.category : '',
      color: raw.color,
      frequencyNumerator: raw.freqNum,
      frequencyDenominator: raw.freqDen,
      frequencyUnit: typeof raw.freqUnit === 'number' ? raw.freqUnit : undefined,
      intervalMode: typeof raw.intervalMode === 'number' ? raw.intervalMode : 0,
      type: raw.type as HabitType,
      kind: parseKind(raw.kind, raw.type as HabitType, raw.recordOnly === true),
      unit: typeof raw.unit === 'string' ? raw.unit : '',
      target: typeof raw.target === 'number' ? raw.target : undefined,
      targetType: raw.targetType as HabitTargetType | undefined,
      targetUpper: typeof raw.targetUpper === 'number' ? raw.targetUpper : undefined,
      historyStart: raw.historyStart,
      negativeSince: typeof raw.negativeSince === 'string' ? raw.negativeSince : undefined,
      calendarPeriod: raw.calendarPeriod === true,
      countDays: raw.countDays === true,
      recordOnly: raw.recordOnly === true,
      pauses: Array.isArray(raw.pauses) ? raw.pauses.map(parsePause) : [],
      ...(joint === undefined ? {} : { joint }),
    };
  }

  public static toJson(metadata: HabitMetadata): string {
    return JSON.stringify({
      v: PAYLOAD_VERSION,
      name: metadata.name,
      description: metadata.description,
      category: metadata.category,
      color: metadata.color,
      freqNum: metadata.frequencyNumerator,
      freqDen: metadata.frequencyDenominator,
      freqUnit: metadata.frequencyUnit,
      intervalMode: metadata.intervalMode !== 0 ? metadata.intervalMode : undefined,
      type: metadata.type,
      kind: metadata.kind,
      unit: metadata.unit,
      target: metadata.target,
      targetType: metadata.targetType,
      targetUpper: metadata.targetUpper,
      historyStart: metadata.historyStart,
      negativeSince: metadata.negativeSince,
      calendarPeriod: metadata.calendarPeriod ? true : undefined,
      countDays: metadata.countDays ? true : undefined,
      recordOnly: metadata.recordOnly ? true : undefined,
      pauses: metadata.pauses.length > 0 ? metadata.pauses : undefined,
      joint:
        metadata.joint === undefined
          ? undefined
          : {
              ...metadata.joint,
              apart: metadata.joint.apart.length > 0 ? metadata.joint.apart : undefined,
            },
    });
  }
}
