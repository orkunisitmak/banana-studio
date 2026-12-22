import React, { useState } from 'react';
import {
  ADMIN_USAGE_PRESETS, AdminUsagePeriod, AdminUsagePreset, AdminUsageRange,
  describeAdminUsageRange, localDateInput, resolveAdminUsageRange,
} from '../lib/admin/adminUsageRange';

export const AdminUsageFilter = ({ period, range, onChange }: {
  period: AdminUsagePeriod;
  range?: AdminUsageRange;
  onChange: (period: AdminUsagePeriod) => void;
}) => {
  const [preset, setPreset] = useState<AdminUsagePreset>(period.preset);
  const [from, setFrom] = useState(() => period.preset === 'custom' ? period.from
    : localDateInput(new Date(resolveAdminUsageRange({ preset: '30d' })!.start)));
  const [to, setTo] = useState(() => period.preset === 'custom' ? period.to : localDateInput(new Date()));
  let dateError = '';
  if (preset === 'custom') {
    try { resolveAdminUsageRange({ preset, from, to }); }
    catch (error) { dateError = (error as Error).message; }
  }
  const fieldClass = 'min-h-11 w-full min-w-0 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-base text-white focus-visible:outline-violet-400 sm:text-sm [color-scheme:dark]';
  return <>
    <label htmlFor="admin-usage-period" className="sr-only">Time range</label>
    <select id="admin-usage-period" value={preset} className="min-h-11 flex-1 rounded-lg border border-white/15 bg-[#191f26] px-2 text-sm text-gray-200 [color-scheme:dark] min-[379px]:max-w-[9rem] min-[379px]:flex-none sm:px-3"
      onChange={event => {
        const next = event.target.value as AdminUsagePreset;
        setPreset(next);
        if (next !== 'custom') onChange({ preset: next });
      }}>
      {ADMIN_USAGE_PRESETS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    {preset === 'custom' && <form aria-label="Custom time range" onSubmit={event => {
      event.preventDefault();
      if (!dateError) onChange({ preset, from, to });
    }} className="order-last mt-2 grid w-full grid-cols-1 items-end min-[390px]:grid-cols-2 gap-2 rounded-lg bg-white/[.035] p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <label htmlFor="admin-usage-from" className="mb-1 block text-xs text-gray-300">Start date</label>
        <input id="admin-usage-from" type="date" required value={from} onChange={event => setFrom(event.target.value)} className={fieldClass} aria-invalid={!!dateError} aria-describedby={dateError ? 'admin-usage-date-error' : undefined} />
      </div>
      <div className="min-w-0">
        <label htmlFor="admin-usage-to" className="mb-1 block text-xs text-gray-300">End date</label>
        <input id="admin-usage-to" type="date" required value={to} onChange={event => setTo(event.target.value)} className={fieldClass} aria-invalid={!!dateError} aria-describedby={dateError ? 'admin-usage-date-error' : undefined} />
      </div>
      <button type="submit" disabled={!!dateError} className="min-h-11 rounded-lg border border-white/20 px-4 text-sm font-medium text-white hover:bg-white/5 disabled:opacity-40">Apply</button>
      {dateError && <p id="admin-usage-date-error" role="alert" className="col-span-full text-xs text-amber-200">{dateError}</p>}
      <p role="status" className="col-span-full text-xs text-gray-400">Showing {describeAdminUsageRange(range)} · {Intl.DateTimeFormat().resolvedOptions().timeZone}. Dates include the full end day.</p>
    </form>}
  </>;
};
