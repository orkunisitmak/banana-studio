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
  <span className="font-medium text-royal-100">{money(row.total_cost, row.requests, row.unknown_cost_requests)}</span>
  {row.unknown_cost_requests > 0 && <span className="mt-1 block text-xs leading-4 text-royal-300">+ {row.unknown_cost_requests.toLocaleString()} unknown cost</span>}
</>;

export const AdminModelUsage = ({ rows, label = 'Model usage' }: { rows: AdminModelUsageSummary[]; label?: string }) => {
  if (!rows.length) return <p className="py-3 text-xs text-[color:var(--pr-muted)]">No model usage logged.</p>;
  return <div role="region" aria-label={label} className="min-w-0">
    <table aria-label={label} className="w-full table-fixed border-separate border-spacing-0 text-left text-xs leading-5 tabular-nums [overflow-wrap:anywhere]">
      <thead className="sticky top-0 text-royal-200"><tr>
        <th scope="col" className="rounded-l-xl bg-[var(--pr-panel)] px-2 py-2 font-medium sm:px-3">Model</th>
        <th scope="col" className="w-16 bg-[var(--pr-panel)] py-2 text-right font-medium sm:w-1/5">Requests</th>
        <th scope="col" className="w-[36%] rounded-r-xl bg-[var(--pr-panel)] px-2 py-2 text-right font-medium sm:w-[30%] sm:px-3">Logged USD</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.model} className="align-top even:bg-royal-400/5">
        <th scope="row" className="rounded-l-xl px-2 py-2.5 text-left font-medium sm:px-3">{row.model}
          <span className="mt-0.5 block font-normal leading-4 text-[color:var(--pr-muted)]">{activityBreakdown(row)}</span>
        </th>
        <td className="py-2.5 text-right">{row.requests.toLocaleString()}</td>
        <td className="rounded-r-xl px-2 py-2.5 text-right sm:px-3"><ModelCost row={row} /></td>
      </tr>)}</tbody>
    </table>
  </div>;
};

const ProviderReport = ({ title, period, amount, children }: {
  title: string; period?: string; amount: string; children: React.ReactNode;
}) => <section className="pr-panel min-w-0 p-3 sm:p-4">
  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
    <h4 className="text-sm font-medium text-royal-200">{title}</h4>
    <span className="ml-auto text-right text-lg font-medium tracking-tight">{amount}</span>
  </div>
  {period && <p className="text-[color:var(--pr-muted)]">{period}</p>}
  {children}
</section>;

const ProviderCharges = ({ title, note, children }: {
  title: string; note: string; children: React.ReactNode;
}) => <details className="mt-3 rounded-xl border border-[var(--pr-line)] bg-[var(--pr-field)]">
  <summary className="min-h-11 cursor-pointer rounded-xl px-3 py-3 font-medium text-royal-100 marker:text-royal-300 hover:bg-royal-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--pr-focus)]">{title}</summary>
  <div className="px-3 pb-1">
    <p className="mb-2 text-[color:var(--pr-muted)]">{note}</p>
    <dl className="divide-y divide-[var(--pr-line)] border-t border-[var(--pr-line)]">{children}</dl>
  </div>
</details>;

const chargeRow = 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5';

export const AdminProviderUsage = ({ usage }: { usage: ProviderUsageSummary | null }) => <section className="mb-3 min-w-0 space-y-3 text-xs leading-5 tabular-nums [overflow-wrap:anywhere]" aria-label="Provider account reports">
  <div className="text-[color:var(--pr-muted)]">
    <p>Each provider uses its own reporting period, independent of the time range above.</p>
    <p>Provider amounts are not added to or substituted for the app totals.</p>
  </div>
  {!usage?.fal && !usage?.evolink && !usage?.openai && <p className="rounded-xl border border-dashed border-[var(--pr-line)] p-3 text-[color:var(--pr-muted)]">Provider account data is unavailable.</p>}
  {usage?.fal && <ProviderReport
    title={usage.fal.scope === 'workspace_endpoints' ? 'fal.ai · workspace' : 'fal.ai'}
    period={usage.fal.start ? `${usage.fal.start} — ${usage.fal.end || 'present'}` : 'Provider reporting period'}
    amount={money(usage.fal.actualCostUsd)}
  >
    <p className="mt-2 text-[color:var(--pr-muted)]">Workspace charges for app endpoints: images {money(usage.fal.imageActualCostUsd)} · video {money(usage.fal.videoActualCostUsd)} · text {money(usage.fal.textActualCostUsd)}. Text models share one fal endpoint.</p>
    {usage.fal.byEndpoint.length > 0 && <ProviderCharges
      title={`Model / endpoint charges · ${usage.fal.byEndpoint.length}`}
      note="Provider quantity uses the endpoint’s billing unit; it is not a request count."
    >
      {usage.fal.byEndpoint.map(row => <div key={JSON.stringify([row.endpoint, row.unit])} className={chargeRow}>
        <dt className="min-w-0 flex-1 basis-36">{row.endpoint}</dt>
        <dd className="ml-auto min-w-0 text-right">
          <span className="font-medium text-royal-100">{money(row.costUsd)}</span>
          <span className="block text-[color:var(--pr-muted)]">{row.quantity == null
            ? `Quantity unavailable${row.unit ? ` (${row.unit})` : ''}`
            : `${quantity.format(row.quantity)} ${row.unit || 'units (unspecified)'}`}</span>
        </dd>
      </div>)}
    </ProviderCharges>}
  </ProviderReport>}
  {usage?.openai && <ProviderReport
    title={`OpenAI · ${usage.openai.scope === 'project' ? 'project' : 'organization'}`}
    period={`${usage.openai.start} — ${usage.openai.end}`}
    amount={money(usage.openai.actualCostUsd)}
  >
    {usage.openai.byLineItem.length > 0 && <ProviderCharges
      title={`Model / line item charges · ${usage.openai.byLineItem.length}`}
      note={`Daily OpenAI cost buckets; the latest charges can appear with a delay.${usage.openai.scope === 'organization' ? ' Includes every project in the organization.' : ''}`}
    >
      {usage.openai.byLineItem.map(row => <div key={row.lineItem} className={chargeRow}>
        <dt className="min-w-0 flex-1 basis-36">{row.lineItem}</dt>
        <dd className="ml-auto min-w-0 text-right font-medium text-royal-100">{money(row.costUsd)}</dd>
      </div>)}
    </ProviderCharges>}
  </ProviderReport>}
  {usage?.evolink && <ProviderReport
    title="EvoLink · account totals"
    amount={usage.evolink.usedUsdApprox == null ? 'Unknown' : `≈ ${money(usage.evolink.usedUsdApprox)}`}
  >
    <p className="mt-1 text-[color:var(--pr-muted)]">These credits cover the entire EvoLink account, not an individual model.</p>
    <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-[var(--pr-line)] pt-2 text-royal-100">
      <span>{usage.evolink.usedCredits == null ? 'Used credits unavailable' : `${quantity.format(usage.evolink.usedCredits)} used credits`}</span>
      {usage.evolink.remainingCredits != null && <span>{quantity.format(usage.evolink.remainingCredits)} credits remaining{usage.evolink.remainingUsdApprox != null ? ` (≈ ${money(usage.evolink.remainingUsdApprox)})` : ''}</span>}
    </div>
  </ProviderReport>}
  {!!usage?.warnings?.length && <p className="rounded-xl border border-royal-300/30 bg-royal-500/10 p-3 text-royal-100">{usage.warnings.join(' ')}</p>}
</section>;
