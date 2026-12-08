import { describe, expect, test } from 'vitest';
import { HabitEntryMapper } from './habit-entry.mapper.js';
import { mockHabitEntry } from './habit-payload.mocks.js';

describe('HabitEntryMapper', () => {
  test('round-trips a YES entry', () => {
    const roundTripped = HabitEntryMapper.fromJsonOrFail(HabitEntryMapper.toJson(mockHabitEntry));

    expect(roundTripped).toEqual(mockHabitEntry);
  });

  test('round-trips a VALUE entry', () => {
    const entry = { state: 'VALUE' as const, value: 2.5 };

    const roundTripped = HabitEntryMapper.fromJsonOrFail(HabitEntryMapper.toJson(entry));

    expect(roundTripped).toEqual(entry);
  });

  test('parses the example payloads from uhabits-core', () => {
    expect(HabitEntryMapper.fromJsonOrFail('{"v":1,"state":"YES"}')).toEqual({
      state: 'YES',
      value: undefined,
    });
    expect(HabitEntryMapper.fromJsonOrFail('{"v":1,"state":"VALUE","value":2.5}')).toEqual({
      state: 'VALUE',
      value: 2.5,
    });
  });

  test('rejects an unsupported version', () => {
    const encoded = '{"v":2,"state":"YES"}';

    expect(HabitEntryMapper.fromJson(encoded)).toBeUndefined();
    expect(() => HabitEntryMapper.fromJsonOrFail(encoded)).toThrow(/version/);
  });

  test('rejects an unknown state', () => {
    expect(() => HabitEntryMapper.fromJsonOrFail('{"v":1,"state":"MAYBE"}')).toThrow(/state/);
  });

  test('rejects a VALUE state without a numeric value', () => {
    expect(() => HabitEntryMapper.fromJsonOrFail('{"v":1,"state":"VALUE"}')).toThrow(/value/);
  });
});
