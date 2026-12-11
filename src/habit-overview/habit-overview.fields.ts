export function parseFieldsParam(value: unknown): string[] | undefined {
  if (typeof value !== 'string' || value === '') return undefined;
  const fields = value
    .split(',')
    .map((field) => field.trim())
    .filter((field) => field !== '');
  return fields.length > 0 ? fields : undefined;
}

export function selectFields<T extends Record<string, unknown>>(
  item: T,
  fields: string[] | undefined,
  defaultFields: (keyof T)[],
): Partial<T> {
  const keys = fields ?? (defaultFields as string[]);
  const picked: Partial<T> = {};
  for (const key of keys) {
    if (key in item) picked[key as keyof T] = item[key as keyof T];
  }
  return picked;
}

export function selectFieldsList<T extends Record<string, unknown>>(
  items: T[],
  fields: string[] | undefined,
  defaultFields: (keyof T)[],
): Partial<T>[] {
  return items.map((item) => selectFields(item, fields, defaultFields));
}

function cell(value: unknown): string {
  if (value === undefined) return '';
  return String(value);
}

/** Renders rows as TSV with a header row: far fewer tokens than JSON for an LLM. */
export function toTsv<T extends Record<string, unknown>>(rows: T[], fields: string[]): string {
  const header = fields.join('\t');
  const body = rows.map((row) => fields.map((field) => cell(row[field])).join('\t'));
  return [header, ...body].join('\n');
}

/** Renders one value as a TSV cell (`undefined` becomes empty). */
export function tsvCell(value: unknown): string {
  return cell(value);
}
