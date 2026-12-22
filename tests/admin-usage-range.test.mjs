import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAdminUsageRange } from '../src/lib/admin/adminUsageRange.ts';

test('usage periods use local day boundaries when daylight saving begins at midnight', () => {
  const previousTZ = process.env.TZ;
  process.env.TZ = 'America/Havana';
  try {
    const now = new Date('2026-03-08T16:00:00Z');
    const transitionStart = '2026-03-08T05:00:00.000Z';
    const nextMidnight = '2026-03-09T04:00:00.000Z';
    const cases = [
      [{ preset: 'today' }, transitionStart, nextMidnight],
      [{ preset: 'yesterday' }, '2026-03-07T05:00:00.000Z', transitionStart],
      [{ preset: '7d' }, '2026-03-02T05:00:00.000Z', nextMidnight],
      [{ preset: '30d' }, '2026-02-07T05:00:00.000Z', nextMidnight],
      [{ preset: 'month' }, '2026-03-01T05:00:00.000Z', nextMidnight],
      [{ preset: 'custom', from: '2026-03-07', to: '2026-03-08' }, '2026-03-07T05:00:00.000Z', nextMidnight],
    ];
    for (const [period, start, end] of cases) {
      assert.deepEqual(resolveAdminUsageRange(period, now), { start, end }, period.preset);
    }
    assert.deepEqual(resolveAdminUsageRange({ preset: 'yesterday' }, new Date('2026-03-09T16:00:00Z')), {
      start: transitionStart,
      end: nextMidnight,
    });
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  }
});
