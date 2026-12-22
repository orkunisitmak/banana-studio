import React from 'react';
import type { AdminModelUsageSummary, AdminUserSummary } from '../types';
import type { ProviderUsageSummary } from '../services/authService';
import { formatUsageUsd as money } from '../lib/admin/adminUsage';

export const aggregateAdminModelUsage = (users: AdminUserSummary[]): AdminModelUsageSummary[] => {
  const models = new Map<string, AdminModelUsageSummary>();
  for (const user of users) for (const row of user.model_usage || []) {
    const current = models.get(row.model);
    if (!current) {
      models.set(row.model, { ...row });
      continue;
    }
    for (const field of ['requests', 'images', 'videos', 'text_requests', 'enhance_requests', 'brainstorm_requests', 'variation_requests', 'total_cost', 'unknown_cost_requests'] as const) {
      current[field] += row[field];
    }
  }
  return [...models.values()].sort((a, b) => b.total_cost - a.total_cost || b.requests - a.requests || a.model.localeCompare(b.model));
};

const quantity = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 15 });
const activityBreakdown = (row: AdminModelUsageSummary) => {
  const otherText = row.text_requests - row.enhance_requests - row.brainstorm_requests - row.variation_requests;
  return [
    row.images > 0 && `${row.images.toLocaleString()} ${row.images === 1 ? 'image' : 'images'}`,
    row.videos > 0 && `${row.videos.toLocaleString()} ${row.videos === 1 ? 'video' : 'videos'}`,
    row.enhance_requests > 0 && `${row.enhance_requests.toLocaleString()} enhance`,
    row.brainstorm_requests > 0 && `${row.brainstorm_requests.toLocaleString()} brainstorm`,
    row.variation_requests > 0 && `${row.variation_requests.toLocaleString()} variation`,
    otherText > 0 && `${otherText.toLocaleString()} edit plan`,
  ].filter(Boolean).join(' · ');
};

const ModelCost = ({ row }: { row: AdminModelUsageSummary }) => <>
  <span className="break-words tabular-nums text-gray-200">{money(row.total_cost, row.requests, row.unknown_cost_requests)}</span>
  {row.unknown_cost_requests > 0 && <span className="mt-1 block text-[10px] text-amber-300">+ {row.unknown_cost_requests.toLocaleString()} unknown cost</span>}
</>;

export const AdminModelUsage = ({ rows, label = 'Model usage' }: { rows: AdminModelUsageSummary[]; label?: string }) => {
  if (!rows.length) return <p className="py-3 text-xs text-gray-400">No model usage logged.</p>;
  return <div role="region" aria-label={label}>
    <table className="w-full table-fixed text-left text-xs">
      <thead><tr className="border-b border-white/10 text-gray-400">
        <th className="py-2 pr-2 font-medium">Model</th>
        <th className="w-14 py-2 text-right font-medium sm:w-20">Requests</th>
        <th className="w-[5.5rem] py-2 text-right font-medium sm:w-28">Logged USD</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.model} className="border-b border-white/5 align-top last:border-0">
        <td className="break-words py-2.5 pr-2 font-medium text-gray-200"><span className="[overflow-wrap:anywhere]">{row.model}</span>
          <span className="mt-0.5 block text-[11px] font-normal text-gray-400">{activityBreakdown(row)}</span>
        </td>
        <td className="py-2.5 text-right tabular-nums text-gray-300">{row.requests.toLocaleString()}</td>
        <td className="py-2.5 text-right tabular-nums"><ModelCost row={row} /></td>
      </tr>)}</tbody>
    </table>
  </div>;
};

export const AdminProviderUsage = ({ usage }: { usage: ProviderUsageSummary | null }) => <section className="mb-3 rounded-lg bg-black/20 p-4" aria-label="Provider account reports">
  <p className="mt-1 text-xs text-gray-400">Each provider uses its own reporting period, independent of the time range above.</p>
  <p className="mt-1 text-[11px] leading-relaxed text-gray-400">Provider amounts are not added to or substituted for the app totals.</p>
  {!usage?.fal && !usage?.evolink && !usage?.openai && <p className="mt-3 text-xs text-gray-400">Provider account data is unavailable.</p>}
  {usage?.fal && <div className="mt-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h4 className="text-xs font-semibold text-violet-300">fal.ai{usage.fal.scope === 'workspace_endpoints' ? ' · workspace' : ''}</h4><p className="mt-0.5 break-all text-[10px] text-gray-400">{usage.fal.start ? `${usage.fal.start}${usage.fal.end ? ` — ${usage.fal.end}` : ' — present'}` : 'Provider reporting period'}</p></div>
      <span className="font-mono text-sm text-gray-200">{money(usage.fal.actualCostUsd)}</span>
    </div>
    <p className="mt-1 text-[10px] text-gray-400">Workspace charges for app endpoints: images {money(usage.fal.imageActualCostUsd)} · video {money(usage.fal.videoActualCostUsd)} · text {money(usage.fal.textActualCostUsd)}. Text models share one fal endpoint.</p>
    {usage.fal.byEndpoint.length > 0 && <details className="mt-3 rounded-lg border border-gray-800">
      <summary className="cursor-pointer px-3 py-2 text-xs text-gray-300">Model / endpoint charges · {usage.fal.byEndpoint.length}</summary>
      <div className="px-3 pb-3">
        <p className="mb-2 text-[10px] leading-relaxed text-gray-400">Provider quantity uses the endpoint’s billing unit; it is not a request count.</p>
        {usage.fal.byEndpoint.map(row => <div key={JSON.stringify([row.endpoint, row.unit])} className="flex flex-wrap items-start justify-between gap-2 border-t border-gray-800 py-2 text-xs">
          <span className="min-w-0 flex-1 basis-44 break-all text-gray-300">{row.endpoint}</span>
          <div className="text-right"><span className="font-mono text-gray-200">{money(row.costUsd)}</span><span className="mt-0.5 block text-[10px] text-gray-400">{row.quantity == null
            ? `Quantity unavailable${row.unit ? ` (${row.unit})` : ''}`
            : `${quantity.format(row.quantity)} ${row.unit || 'units (unspecified)'}`}</span></div>
        </div>)}
      </div>
    </details>}
  </div>}
  {usage?.openai && <div className="mt-4 border-t border-gray-800 pt-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h4 className="text-xs font-semibold text-emerald-300">OpenAI · {usage.openai.scope === 'project' ? 'project' : 'organization'}</h4><p className="mt-0.5 break-all text-[10px] text-gray-400">{usage.openai.start} — {usage.openai.end}</p></div>
      <span className="font-mono text-sm text-gray-200">{money(usage.openai.actualCostUsd)}</span>
    </div>
    {usage.openai.byLineItem.length > 0 && <details className="mt-3 rounded-lg border border-gray-800">
      <summary className="cursor-pointer px-3 py-2 text-xs text-gray-300">Model / line item charges · {usage.openai.byLineItem.length}</summary>
      <div className="px-3 pb-3">
        <p className="mb-2 text-[10px] leading-relaxed text-gray-400">Daily OpenAI cost buckets; the latest charges can appear with a delay.{usage.openai.scope === 'organization' ? ' Includes every project in the organization.' : ''}</p>
        {usage.openai.byLineItem.map(row => <div key={row.lineItem} className="flex flex-wrap items-start justify-between gap-2 border-t border-gray-800 py-2 text-xs">
          <span className="min-w-0 flex-1 basis-44 break-all text-gray-300">{row.lineItem}</span>
          <span className="font-mono text-gray-200">{money(row.costUsd)}</span>
        </div>)}
      </div>
    </details>}
  </div>}
  {usage?.evolink && <div className="mt-4 border-t border-gray-800 pt-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold text-amber-300">EvoLink · account totals</h4><span className="font-mono text-gray-200">{usage.evolink.usedUsdApprox == null ? 'Unknown' : `≈ ${money(usage.evolink.usedUsdApprox)}`}</span></div>
    <p className="mt-1 text-[10px] text-gray-400">These credits cover the entire EvoLink account, not an individual model.</p>
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-gray-400">
      <span>{usage.evolink.usedCredits == null ? 'Used credits unavailable' : `${quantity.format(usage.evolink.usedCredits)} used credits`}</span>
      {usage.evolink.remainingCredits != null && <span>{quantity.format(usage.evolink.remainingCredits)} credits remaining{usage.evolink.remainingUsdApprox != null ? ` (≈ ${money(usage.evolink.remainingUsdApprox)})` : ''}</span>}
    </div>
  </div>}
  {!!usage?.warnings?.length && <p className="mt-3 text-[11px] leading-relaxed text-amber-300/80">{usage.warnings.join(' ')}</p>}
</section>;
