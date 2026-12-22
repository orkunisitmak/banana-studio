export const ADMIN_USAGE_PRESETS = [
  { value: 'all', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Custom dates' },
] as const;

export type AdminUsagePreset = typeof ADMIN_USAGE_PRESETS[number]['value'];
export type AdminUsagePeriod = { preset: Exclude<AdminUsagePreset, 'custom'> }
  | { preset: 'custom'; from: string; to: string };
/** Inclusive start, exclusive end. Undefined means all time. */
export interface AdminUsageRange { start: string; end: string }

export const localDateInput = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const parseLocalDate = (value: string): Date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Choose a start and end date.');
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (localDateInput(date) !== value) throw new Error('Choose valid dates.');
  return date;
};

export const validateAdminUsageRange = (range?: AdminUsageRange): void => {
  if (range && (!Number.isFinite(Date.parse(range.start)) || !Number.isFinite(Date.parse(range.end))
    || Date.parse(range.start) >= Date.parse(range.end))) {
    throw new Error('Choose a valid time range.');
  }
};

// Construct each calendar boundary independently: on a day with a midnight
// DST gap, the first local instant may be 01:00 instead of 00:00.
const startOfLocalDay = (date: Date, dayOffset = 0): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset);

export const resolveAdminUsageRange = (period: AdminUsagePeriod, now = new Date()): AdminUsageRange | undefined => {
  if (period.preset === 'all') return undefined;
  let start = startOfLocalDay(now);
  let end = startOfLocalDay(now, 1);
  if (period.preset === 'custom') {
    const from = parseLocalDate(period.from);
    const to = parseLocalDate(period.to);
    if (from > to) throw new Error('End date must be on or after start date.');
    // Calendar arithmetic includes the entire final day, including DST changes.
    return { start: from.toISOString(), end: startOfLocalDay(to, 1).toISOString() };
  }
  if (period.preset === 'yesterday') {
    end = start;
    start = startOfLocalDay(now, -1);
  } else if (period.preset === '7d') start = startOfLocalDay(now, -6);
  else if (period.preset === '30d') start = startOfLocalDay(now, -29);
  else if (period.preset === 'month') start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start: start.toISOString(), end: end.toISOString() };
};

export const describeAdminUsageRange = (range?: AdminUsageRange): string => {
  if (!range) return 'All time';
  const format = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const from = format.format(new Date(range.start));
  const to = format.format(new Date(Date.parse(range.end) - 1));
  return from === to ? from : `${from} – ${to}`;
};
