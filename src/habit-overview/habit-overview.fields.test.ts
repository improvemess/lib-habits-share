import { describe, expect, test } from 'vitest';
import {
  parseFieldsParam,
  selectFields,
  selectFieldsList,
  toTsv,
  tsvCell,
} from './habit-overview.fields.js';

describe('parseFieldsParam', () => {
  test('splits, trims and drops empty entries', () => {
    expect(parseFieldsParam(' a, b ,,c ')).toEqual(['a', 'b', 'c']);
  });

  test('returns undefined for anything but a non-empty string', () => {
    expect(parseFieldsParam(undefined)).toBeUndefined();
    expect(parseFieldsParam('')).toBeUndefined();
    expect(parseFieldsParam(',')).toBeUndefined();
    expect(parseFieldsParam(['a'])).toBeUndefined();
  });
});

describe('selectFields', () => {
  const item = { a: 1, b: 2, c: 3 };

  test('uses the defaults when no fields are given', () => {
    expect(selectFields(item, undefined, ['a', 'b'])).toEqual({ a: 1, b: 2 });
  });

  test('ignores unknown fields', () => {
    expect(selectFields(item, ['c', 'nope'], ['a'])).toEqual({ c: 3 });
  });

  test('applies to every item of a list', () => {
    expect(selectFieldsList([item, { ...item, a: 9 }], ['a'], ['b'])).toEqual([{ a: 1 }, { a: 9 }]);
  });
});

describe('toTsv', () => {
  test('renders a header and rows, undefined as empty cell', () => {
    expect(
      toTsv(
        [
          { a: 1, b: undefined },
          { a: 2, b: 'x' },
        ],
        ['a', 'b'],
      ),
    ).toBe('a\tb\n1\t\n2\tx');
  });

  test('renders only a header for no rows', () => {
    expect(toTsv([], ['a', 'b'])).toBe('a\tb');
  });

  test('tsvCell renders a single value', () => {
    expect(tsvCell(undefined)).toBe('');
    expect(tsvCell(0)).toBe('0');
  });
});
