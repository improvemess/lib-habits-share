import { HabitJointMapper } from './habit-joint.mapper.js';
import type { HabitEntry, HabitEntryState } from './habit-payload.types.js';

const PAYLOAD_VERSION = 1;
const ENTRY_STATES: readonly HabitEntryState[] = ['YES', 'NO', 'SKIP', 'UNKNOWN', 'VALUE'];

type RawEntry = {
  v?: unknown;
  state?: unknown;
  value?: unknown;
  joint?: unknown;
};

/** Maps the plaintext JSON of one entry's `data` to/from `HabitEntry`, matching the Improvemess Habits app's `SharePayloads`. */
export class HabitEntryMapper {
  public static fromJson(encoded: string): HabitEntry | undefined {
    try {
      return HabitEntryMapper.fromJsonOrFail(encoded);
    } catch {
      return undefined;
    }
  }

  public static fromJsonOrFail(encoded: string): HabitEntry {
    const raw = JSON.parse(encoded) as RawEntry;

    if (raw.v !== PAYLOAD_VERSION) {
      throw new Error(`Unsupported entry payload version ${JSON.stringify(raw.v)}`);
    }
    if (typeof raw.state !== 'string' || !ENTRY_STATES.includes(raw.state as HabitEntryState)) {
      throw new Error(`Entry has an unknown "state": ${JSON.stringify(raw.state)}`);
    }

    const state = raw.state as HabitEntryState;
    const joint = HabitJointMapper.dayResultFromRaw(raw.joint);
    const result = joint === undefined ? {} : { joint };
    if (state === 'VALUE') {
      if (typeof raw.value !== 'number') {
        throw new Error('Entry state VALUE requires a numeric "value"');
      }
      return { state, value: raw.value, ...result };
    }
    return { state, value: undefined, ...result };
  }

  public static toJson(entry: HabitEntry): string {
    return JSON.stringify({
      v: PAYLOAD_VERSION,
      state: entry.state,
      value: entry.value,
      joint: entry.joint,
    });
  }
}
