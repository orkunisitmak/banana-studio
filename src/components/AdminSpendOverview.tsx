import React from 'react';
import { formatLoggedCost, sumAdminUsage } from '../lib/admin/adminUsage';
import type { AdminUserSummary } from '../types';

const categories = [
  { key: 'image', label: 'Images', cost: 'image_cost', count: 'total_images', color: 'bg-lime-300' },
  { key: 'video', label: 'Videos', cost: 'video_cost', count: 'total_videos', color: 'bg-violet-400' },
  { key: 'enhance', label: 'Text tasks', cost: 'enhance_cost', count: 'total_enhances', color: 'bg-sky-300' },
] as const;
const categoriesWithOther = [
  ...categories,
  { key: 'other', label: 'Other', cost: 'other_cost', count: 'other_requests', color: 'bg-gray-400' },
] as const;

export function AdminSpendOverview({ users }: { users: readonly AdminUserSummary[] }) {
  const totals = sumAdminUsage(users);
  const unknown = totals.unknown_cost_requests;
  const parts = totals.other_requests ? categoriesWithOther : categories;
  return <section aria-label="App usage summary" className="rounded-xl border border-white/10 bg-[#191f26] p-4 sm:px-6 sm:py-5">
    <h4 className="text-sm font-medium text-gray-300">Logged spend</h4>
    <p className="mt-1 break-words text-3xl font-semibold tracking-tight tabular-nums text-white min-[379px]:text-4xl sm:text-[44px]">{formatLoggedCost(totals, 'total')}</p>
    <p className="mt-2 text-xs text-gray-400">
      Recorded charges and estimates
      {unknown > 0 && <span className="text-amber-200"> · {unknown.toLocaleString()} {unknown === 1 ? 'request' : 'requests'} unpriced</span>}
    </p>
    <div aria-hidden="true" className="mb-3 mt-5 flex h-2 overflow-hidden rounded-full bg-white/[.07]">
      {parts.map(({ key, cost, color }) => totals[cost] > 0 &&
        <span key={key} className={color} style={{ flexGrow: totals[cost] / totals.total_cost }} />)}
    </div>
    <dl className={`grid gap-x-3 gap-y-2 ${totals.other_requests ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
      {parts.map(({ key, label, count, color }) => <div key={key} className="min-w-0">
        <dt className="flex items-center gap-1.5 text-xs text-gray-300"><span aria-hidden="true" className={'size-2 shrink-0 rounded-sm ' + color} />{label}</dt>
        <dd className="mt-1 break-words text-sm font-medium tabular-nums text-gray-100 sm:text-base">
          {formatLoggedCost(totals, key)}
          <span className="block text-xs font-normal text-gray-400 sm:ml-2 sm:inline">{totals[count].toLocaleString()} logged</span>
        </dd>
      </div>)}
    </dl>
  </section>;
}
