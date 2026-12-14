import { describe, expect, test } from 'vitest';
import { HabitEntryMapper } from './habit-entry.mapper.js';
import { HabitJointMapper } from './habit-joint.mapper.js';
import { HabitMetadataMapper } from './habit-metadata.mapper.js';
import { mockHabitJoint, mockHabitMetadata } from './habit-payload.mocks.js';

describe('joint block of the metadata', () => {
  test('survives a round trip through the metadata', () => {
    const metadata = { ...mockHabitMetadata, joint: mockHabitJoint };

    const decoded = HabitMetadataMapper.fromJsonOrFail(HabitMetadataMapper.toJson(metadata));

    expect(decoded.joint).toEqual(mockHabitJoint);
  });

  test('fills the optional fields of a minimal block and of a joining member', () => {
    const joint = HabitJointMapper.jointFromRaw({
      id: 'j1',
      since: '2027-01-04',
      createdBy: 'a',
      rev: 1,
      updatedAt: 1,
      by: 'a',
      cheatDays: '',
      firstWeekday: 2,
      members: [{ fp: 'b', server: 'https://habits.example.com', since: null, left: null }],
      apart: ['b', 1],
    });

    expect(joint).toEqual(
      expect.objectContaining({
        dueDays: '',
        weeklyPlan: '',
        streakUnit: -1,
        apart: ['b'],
      }),
    );
    expect(joint?.members[0]).toEqual({
      fp: 'b',
      server: 'https://habits.example.com',
      since: undefined,
      left: undefined,
      dormant: [],
      name: undefined,
      earlier: [],
    });
  });

  test('reads a habit without its joint block if the block is invalid', () => {
    const encoded = JSON.stringify({
      ...JSON.parse(HabitMetadataMapper.toJson(mockHabitMetadata)),
      joint: { id: 7 },
    });

    expect(HabitMetadataMapper.fromJsonOrFail(encoded)).toEqual(mockHabitMetadata);
  });
});

describe('joint result of an entry', () => {
  test('is read independently of the own state', () => {
    const entry = HabitEntryMapper.fromJsonOrFail(
      '{"v":1,"state":"UNKNOWN","joint":{"done":false,"doneCount":2,"memberCount":3}}',
    );

    expect(entry).toEqual({
      state: 'UNKNOWN',
      value: undefined,
      joint: { done: false, doneCount: 2, memberCount: 3 },
    });
  });

  test('keeps the range of a longer unit through a round trip', () => {
    const entry = {
      state: 'VALUE' as const,
      value: 5,
      joint: { done: true, doneCount: 2, memberCount: 2, from: '2027-01-04', to: '2027-01-10' },
    };

    expect(HabitEntryMapper.fromJsonOrFail(HabitEntryMapper.toJson(entry))).toEqual(entry);
  });

  test.each([
    ['is not an object', '"yes"'],
    ['has no "done"', '{"doneCount":1,"memberCount":2}'],
    ['counts no member', '{"done":true,"doneCount":0,"memberCount":0}'],
    ['has a negative count', '{"done":false,"doneCount":-1,"memberCount":2}'],
    ['has half a range', '{"done":true,"doneCount":1,"memberCount":1,"from":"2027-01-04"}'],
    ['has a broken count', '{"done":true,"doneCount":"1","memberCount":1}'],
  ])('is dropped if it %s', (_case, joint) => {
    const entry = HabitEntryMapper.fromJsonOrFail(`{"v":1,"state":"YES","joint":${joint}}`);

    expect(entry).toEqual({ state: 'YES', value: undefined });
  });
});
