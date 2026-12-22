import React from 'react';
import { formatLoggedCost, sumAdminUsage } from '../lib/admin/adminUsage';
import type { AdminUserSummary } from '../types';

const categories = [
  { key: 'image', label: 'Images', cost: 'image_cost', count: 'total_images', color: 'bg-royal-600' },
  { key: 'video', label: 'Videos', cost: 'video_cost', count: 'total_videos', color: 'bg-royal-400' },
  { key: 'enhance', label: 'Text tasks', cost: 'enhance_cost', count: 'total_enhances', color: 'bg-royal-200' },
] as const;
const categoriesWithOther = [
  ...categories,
  { key: 'other', label: 'Other', cost: 'other_cost', count: 'other_requests', color: 'bg-royal-50' },
] as const;

export function AdminSpendOverview({ users }: { users: readonly AdminUserSummary[] }) {
  const totals = sumAdminUsage(users);
  const unknown = totals.unknown_cost_requests;
  const parts = totals.other_requests ? categoriesWithOther : categories;
  return <section aria-label="App usage summary" className="pr-panel grid min-w-0 items-center gap-4 p-4 tabular-nums [overflow-wrap:anywhere] sm:grid-cols-2 sm:gap-6 sm:p-5">
    <div className="min-w-0">
      <h4 className="text-sm font-medium text-royal-200">Logged spend</h4>
      <p className="pr-title mt-1 text-3xl leading-tight min-[379px]:text-4xl lg:text-[42px]">{formatLoggedCost(totals, 'total')}</p>
      <p className="mt-2 text-xs leading-5 text-[color:var(--pr-muted)]">
        Recorded charges and estimates
        {unknown > 0 && <span className="block font-medium text-royal-100">{unknown.toLocaleString()} {unknown === 1 ? 'request' : 'requests'} unpriced</span>}
      </p>
      {totals.total_cost > 0 && <div aria-hidden="true" className="mt-4 flex h-1.5 overflow-hidden rounded-full">
        {parts.map(({ key, cost, color }) => totals[cost] > 0 &&
          <span key={key} className={color} style={{ flexGrow: totals[cost] / totals.total_cost }} />)}
      </div>}
    </div>
    <dl className="min-w-0 divide-y divide-[var(--pr-line)] border-t border-[var(--pr-line)] sm:border-l sm:border-t-0 sm:pl-5">
      {parts.map(({ key, label, count, color }) => <div key={key} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-x-2 py-2 last:pb-0 sm:first:pt-0">
        <dt className="flex items-center gap-1.5 text-xs font-medium"><span aria-hidden="true" className={'size-2 shrink-0 rounded-full ' + color} />{label}</dt>
        <dd className="col-start-2 row-span-2 row-start-1 text-right text-sm font-medium sm:text-base">{formatLoggedCost(totals, key)}</dd>
        <dd className="pl-3.5 text-xs text-[color:var(--pr-muted)]">{totals[count].toLocaleString()} logged</dd>
      </div>)}
    </dl>
  </section>;
}
