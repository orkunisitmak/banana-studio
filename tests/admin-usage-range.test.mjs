import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAdminUsageRange } from '../src/lib/admin/adminUsageRange.ts';

// In Havana and Beirut the clock jumps from 00:00 to 01:00, so that day starts at 01:00 and the next at 00:00.
// Istanbul has no clock changes. `now` is on the changed day.
const zones = {
  'America/Havana': { now: '2026-03-08T16:00:00Z', yesterday: '2026-03-07T05:00:00.000Z', today: '2026-03-08T05:00:00.000Z', tomorrow: '2026-03-09T04:00:00.000Z',
    week: '2026-03-02T05:00:00.000Z', days30: '2026-02-07T05:00:00.000Z', month: '2026-03-01T05:00:00.000Z', dates: ['2026-03-07', '2026-03-08'] },
  'Asia/Beirut': { now: '2026-03-29T10:00:00Z', yesterday: '2026-03-27T22:00:00.000Z', today: '2026-03-28T22:00:00.000Z', tomorrow: '2026-03-29T21:00:00.000Z',
    week: '2026-03-22T22:00:00.000Z', days30: '2026-02-27T22:00:00.000Z', month: '2026-02-28T22:00:00.000Z', dates: ['2026-03-28', '2026-03-29'] },
  'Europe/Istanbul': { now: '2026-03-29T10:00:00Z', yesterday: '2026-03-27T21:00:00.000Z', today: '2026-03-28T21:00:00.000Z', tomorrow: '2026-03-29T21:00:00.000Z',
    week: '2026-03-22T21:00:00.000Z', days30: '2026-02-27T21:00:00.000Z', month: '2026-02-28T21:00:00.000Z', dates: ['2026-03-28', '2026-03-29'] },
};

for (const [zone, at] of Object.entries(zones)) test(`usage periods start and end at the local day boundary in ${zone}`, t => {
  const previousTZ = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => { if (previousTZ === undefined) delete process.env.TZ; else process.env.TZ = previousTZ; });
  const now = new Date(at.now), [before, changed] = at.dates;
  for (const [period, start, end] of [
    [{ preset: 'today' }, at.today, at.tomorrow],
    [{ preset: 'yesterday' }, at.yesterday, at.today],
    [{ preset: '7d' }, at.week, at.tomorrow],
    [{ preset: '30d' }, at.days30, at.tomorrow],
    [{ preset: 'month' }, at.month, at.tomorrow],
    [{ preset: 'custom', from: before, to: changed }, at.yesterday, at.tomorrow],
  ]) assert.deepEqual(resolveAdminUsageRange(period, now), { start, end }, period.preset);
  const nextDay = new Date(now.getTime() + 24 * 3600_000);
  assert.deepEqual(resolveAdminUsageRange({ preset: 'yesterday' }, nextDay), { start: at.today, end: at.tomorrow });
});
