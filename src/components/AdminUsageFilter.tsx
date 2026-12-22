import React, { useState } from 'react';
import { CalendarRange, ChevronDown } from 'lucide-react';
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
  const fieldClass = 'pr-field block min-h-11 w-full min-w-0 max-w-full px-2 py-2 text-base [color-scheme:dark] aria-invalid:border-amber-300 sm:px-3 sm:text-sm';
  return <>
    <div className="relative w-full min-w-0 sm:w-52">
      <label htmlFor="admin-usage-period" className="sr-only">Time range</label>
      <CalendarRange aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-royal-300" />
      <select id="admin-usage-period" value={preset} className="pr-field min-h-11 w-full min-w-0 appearance-none rounded-full pl-10 pr-9 text-base [color-scheme:dark] sm:text-sm"
        onChange={event => {
          const next = event.target.value as AdminUsagePreset;
          setPreset(next);
          if (next !== 'custom') onChange({ preset: next });
        }}>
        {ADMIN_USAGE_PRESETS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-[var(--pr-muted)]" />
    </div>
    {preset === 'custom' && <form aria-label="Custom time range" onSubmit={event => {
      event.preventDefault();
      if (!dateError) onChange({ preset, from, to });
    }} className="pr-panel grid w-full min-w-0 grid-cols-1 items-end gap-3 p-3 min-[390px]:grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:p-4">
      <div className="min-w-0">
        <label htmlFor="admin-usage-from" className="pr-label mb-1.5 block">Start date</label>
        <input id="admin-usage-from" type="date" required value={from} onChange={event => setFrom(event.target.value)} className={fieldClass} aria-invalid={!!dateError} aria-describedby={dateError ? 'admin-usage-date-error' : undefined} />
      </div>
      <div className="min-w-0">
        <label htmlFor="admin-usage-to" className="pr-label mb-1.5 block">End date</label>
        <input id="admin-usage-to" type="date" required value={to} onChange={event => setTo(event.target.value)} className={fieldClass} aria-invalid={!!dateError} aria-describedby={dateError ? 'admin-usage-date-error' : undefined} />
      </div>
      <button type="submit" disabled={!!dateError} className="pr-primary min-h-11 px-6 text-sm font-medium disabled:opacity-50 min-[390px]:col-span-2 sm:col-span-1">Apply</button>
      {dateError && <p id="admin-usage-date-error" role="alert" className="col-span-full text-sm text-amber-200">{dateError}</p>}
      <p role="status" className="col-span-full text-xs leading-relaxed text-[var(--pr-muted)]">Showing {describeAdminUsageRange(range)} · {Intl.DateTimeFormat().resolvedOptions().timeZone}. Dates include the full end day.</p>
    </form>}
  </>;
};
