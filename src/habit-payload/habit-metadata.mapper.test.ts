import { describe, expect, test } from 'vitest';
import { HabitMetadataMapper } from './habit-metadata.mapper.js';
import { mockHabitMetadata } from './habit-payload.mocks.js';

describe('HabitMetadataMapper', () => {
  test('round-trips a habit with optional fields set', () => {
    const metadata = {
      ...mockHabitMetadata,
      description: 'Every morning',
      target: 5,
      targetType: 'AT_LEAST' as const,
      pauses: [{ start: '2026-12-20', end: '2027-01-02' }],
    };

    const roundTripped = HabitMetadataMapper.fromJsonOrFail(HabitMetadataMapper.toJson(metadata));

    expect(roundTripped).toEqual(metadata);
  });

  test('parses the example payload from the app', () => {
    const encoded =
      '{"v":1,"name":"Run","description":"","category":"","color":3,"freqNum":3,"freqDen":7,"type":"YES_NO","unit":"","historyStart":"2026-11-24"}';

    const metadata = HabitMetadataMapper.fromJsonOrFail(encoded);

    expect(metadata.name).toBe('Run');
    expect(metadata.type).toBe('YES_NO');
    expect(metadata.historyStart).toBe('2026-11-24');
    expect(metadata.pauses).toEqual([]);
  });

  test('defaults optional fields when absent', () => {
    const encoded = JSON.stringify({
      v: 1,
      name: 'Run',
      color: 3,
      freqNum: 1,
      freqDen: 1,
      type: 'YES_NO',
      historyStart: '2026-11-24',
    });

    const metadata = HabitMetadataMapper.fromJsonOrFail(encoded);

    expect(metadata.description).toBe('');
    expect(metadata.calendarPeriod).toBe(false);
    expect(metadata.target).toBeUndefined();
  });

  test.each(['YES_NO', 'MEASURABLE', 'DURATION', 'TIME_OF_DAY', 'RECORD_ONLY'] as const)(
    'reads the kind "%s"',
    (kind) => {
      const encoded = HabitMetadataMapper.toJson({ ...mockHabitMetadata, type: 'NUMERICAL', kind });

      expect(HabitMetadataMapper.fromJsonOrFail(encoded).kind).toBe(kind);
    },
  );

  test.each([
    ['YES_NO', { type: 'YES_NO' }, 'YES_NO'],
    ['NUMERICAL', { type: 'NUMERICAL', unit: 'min' }, 'MEASURABLE'],
    ['record-only', { type: 'NUMERICAL', recordOnly: true }, 'RECORD_ONLY'],
  ])('derives the kind of a %s payload without a kind', (_case, fields, expected) => {
    const encoded = JSON.stringify({
      v: 1,
      name: 'Run',
      color: 3,
      freqNum: 1,
      freqDen: 1,
      historyStart: '2026-11-24',
      ...fields,
    });

    expect(HabitMetadataMapper.fromJsonOrFail(encoded).kind).toBe(expected);
  });

  test('derives no kind for an unknown one', () => {
    const encoded = JSON.stringify({
      ...JSON.parse(HabitMetadataMapper.toJson(mockHabitMetadata)),
      kind: 'LOCATION',
    });

    expect(HabitMetadataMapper.fromJsonOrFail(encoded).kind).toBeUndefined();
  });

  test('rejects an unsupported version', () => {
    const encoded = JSON.stringify({
      ...JSON.parse(HabitMetadataMapper.toJson(mockHabitMetadata)),
      v: 2,
    });

    expect(HabitMetadataMapper.fromJson(encoded)).toBeUndefined();
    expect(() => HabitMetadataMapper.fromJsonOrFail(encoded)).toThrow(/version/);
  });

  test('rejects an unknown habit type', () => {
    const encoded = JSON.stringify({
      ...JSON.parse(HabitMetadataMapper.toJson(mockHabitMetadata)),
      type: 'WEEKLY',
    });

    expect(() => HabitMetadataMapper.fromJsonOrFail(encoded)).toThrow(/type/);
  });

  test('rejects a non-positive frequency', () => {
    const encoded = JSON.stringify({
      ...JSON.parse(HabitMetadataMapper.toJson(mockHabitMetadata)),
      freqNum: 0,
    });

    expect(() => HabitMetadataMapper.fromJsonOrFail(encoded)).toThrow(/freqNum/);
  });

  test.each([
    ['name', {}],
    ['color', { name: 'Run' }],
    ['freqDen', { name: 'Run', color: 1, freqNum: 1 }],
    ['type', { name: 'Run', color: 1, freqNum: 1, freqDen: 1 }],
    ['historyStart', { name: 'Run', color: 1, freqNum: 1, freqDen: 1, type: 'YES_NO' }],
  ])('rejects a payload missing "%s"', (field, partial) => {
    const encoded = JSON.stringify({ v: 1, ...partial });

    expect(() => HabitMetadataMapper.fromJsonOrFail(encoded)).toThrow(new RegExp(field));
  });

  test('rejects an unknown target type', () => {
    const encoded = JSON.stringify({
      ...JSON.parse(HabitMetadataMapper.toJson(mockHabitMetadata)),
      targetType: 'EXACTLY',
    });

    expect(() => HabitMetadataMapper.fromJsonOrFail(encoded)).toThrow(/targetType/);
  });

  test('rejects a pause with a non-string boundary', () => {
    const encoded = JSON.stringify({
      ...JSON.parse(HabitMetadataMapper.toJson(mockHabitMetadata)),
      pauses: [{ start: 1, end: '2027-01-02' }],
    });

    expect(() => HabitMetadataMapper.fromJsonOrFail(encoded)).toThrow(/pause/);
  });
});
