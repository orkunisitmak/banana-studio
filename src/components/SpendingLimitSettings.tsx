import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Wallet } from 'lucide-react';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import { SPENDING_CHANGED_EVENT } from '../lib/admin/spendingEvents';
import { formatUsd } from '../lib/shared/formatUsd';
import {
  loadSpendingStatus, loadWorkspaceSpending, parseLimitInput, saveAccountLimit, saveWorkspaceLimit, spendingShare,
  type AccountLimitMode, type AccountSpending, type SpendingStatus,
} from '../services/spendingService';

const SOURCE_LABELS: Record<SpendingStatus['source'], string> = {
  none: 'No limit is set.',
  workspace: 'Workspace default limit.',
  account: 'Limit set for this account.',
  exempt: 'This account is exempt from the workspace limit.',
  admin: 'Admins are not limited by the workspace default.',
};

export function SpendingMeter({ status, compact = false }: { status: SpendingStatus; compact?: boolean }) {
  const share = spendingShare(status);
  const blocked = status.blocked || (share != null && share >= 1);
  const percent = share == null ? null : Math.round(share * 100);
  const tone = blocked ? 'bg-red-400' : share != null && share >= 0.8 ? 'bg-amber-400' : 'bg-gradient-to-r from-royal-600 to-royal-300';
  const label = status.limitUsd == null ? `${formatUsd(status.spentUsd)} this month` : `${formatUsd(status.spentUsd)} of ${formatUsd(status.limitUsd)} this month`;
  const unknown = status.unknownCostRequests;
  const unknownNote = unknown > 0 && (compact
    ? `Includes ${unknown} estimated`
    : `Includes ${unknown === 1 ? '1 generation' : `${unknown} generations`} counted at an estimate.`);
  // Held amounts matter only against a limit; an unlimited account sees its spend as before.
  const held = status.limitUsd != null && status.reservedRequests > 0 && (compact
    ? `${formatUsd(status.reservedUsd)} held`
    : `${formatUsd(status.reservedUsd)} held for ${status.reservedRequests === 1 ? '1 queued or running generation' : `${status.reservedRequests} queued or running generations`}.`);
  return <div className="min-w-0 tabular-nums [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <p className={`font-medium ${compact ? 'text-xs leading-[14px]' : 'text-base leading-snug'} ${blocked ? 'text-red-200' : 'text-white'}`}>{label}</p>
      {!compact && blocked && <span className="rounded-full bg-red-400/15 px-2.5 py-1 text-xs font-medium text-red-200">Limit reached</span>}
    </div>
    {percent != null && <div role="meter" aria-label="Monthly spending" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={label}
      className={`${compact ? 'mt-0.5 h-1' : 'mt-2.5 h-2'} w-full overflow-hidden rounded-full bg-white/10`}>
      <div className={`h-full rounded-full motion-safe:transition-[width] ${tone}`} style={{ width: `${percent}%` }} />
    </div>}
    {held && <p className={`text-royal-200 ${compact ? 'text-[11px] leading-[14px]' : 'mt-2 text-xs leading-relaxed'}`}>{held}</p>}
    {unknownNote && <p className={`text-amber-200 ${compact ? 'text-[11px] leading-[14px]' : 'mt-2 text-xs leading-relaxed'}`}>{unknownNote}</p>}
  </div>;
}

/** Own status for the header; refreshes after usage, on focus and every minute. */
export function useSpendingStatus(enabled: boolean) {
  const [status, setStatus] = useState<SpendingStatus | null>(null);
  useEffect(() => {
    if (!enabled) { setStatus(null); return; }
    let active = true, seq = 0;
    const refresh = () => { const id = ++seq; loadSpendingStatus().then(value => { if (active && id === seq) setStatus(value); }).catch(() => { /* The meter stays hidden; the server still enforces the limit. */ }); };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener(SPENDING_CHANGED_EVENT, refresh);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener(SPENDING_CHANGED_EVENT, refresh); window.removeEventListener('focus', refresh); };
  }, [enabled]);
  return status;
}

const limitText = (value: number | null) => value == null ? '' : String(value);
const saveButton = 'pr-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-2 px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const spendingError = 'rounded-xl border border-red-300/20 bg-red-400/10 px-3 py-2.5 text-sm leading-snug text-red-200 [overflow-wrap:anywhere]';

function LimitForm({ initial, busy, onSave, allowEmpty, label }: { initial: number | null; busy: boolean; onSave: (value: number | null) => void; allowEmpty: boolean; label: string }) {
  const [text, setText] = useState(limitText(initial));
  useEffect(() => setText(limitText(initial)), [initial]);
  const parsed = parseLimitInput(text);
  const invalid = parsed === undefined || (!allowEmpty && parsed === null);
  const errorId = React.useId();
  return <form className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2" onSubmit={event => { event.preventDefault(); if (!invalid) onSave(parsed ?? null); }}>
    <label className="min-w-0">
      <span className="sr-only">{label}</span>
      <input inputMode="decimal" value={text} onChange={event => setText(event.target.value)} placeholder={allowEmpty ? 'No limit' : 'Amount in USD'} aria-invalid={invalid}
        aria-describedby={parsed === undefined ? errorId : undefined}
        className={`pr-field min-h-11 w-full min-w-0 rounded-xl px-3 py-2 text-base tabular-nums md:text-sm ${parsed === undefined ? 'ring-1 ring-red-300/70' : ''}`} />
    </label>
    <button type="submit" disabled={busy || invalid} className={saveButton}>
      {busy && <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />}Save
    </button>
    {parsed === undefined && <p id={errorId} className="col-span-2 text-xs leading-relaxed text-red-200">Enter $0 to $1,000,000 with up to two decimal places.</p>}
  </form>;
}

const AccountRow: React.FC<{ account: AccountSpending; onSaved: () => void }> = ({ account, onSaved }) => {
  const initialMode: AccountLimitMode = account.source === 'account' ? 'limit' : account.source === 'exempt' ? 'exempt' : 'inherit';
  const [mode, setMode] = useState<AccountLimitMode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setMode(initialMode), [initialMode]);
  const save = async (limit: number | null) => {
    setBusy(true); setError('');
    try { await saveAccountLimit(account.userId, mode, limit); onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The limit could not be saved.'); }
    finally { setBusy(false); }
  };
  const name = account.displayName || account.email || 'Account';
  return <li className="min-w-0 space-y-3 rounded-2xl border border-[var(--pr-line)] bg-royal-400/[0.06] p-3 sm:p-4">
    <div className="grid min-w-0 items-center gap-2 sm:grid-cols-2 sm:gap-4">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">
          <span className="min-w-0">{name}</span>
          {account.role === 'admin' && <span className="pr-chip px-2 py-0.5 text-xs text-royal-200">Admin</span>}
        </p>
        {account.displayName && account.email && <p className="mt-0.5 text-xs text-[var(--pr-muted)]">{account.email}</p>}
      </div>
      <SpendingMeter status={account} compact />
    </div>
    <div className="flex min-w-0 flex-wrap items-start gap-2">
      <select value={mode} onChange={event => setMode(event.target.value as AccountLimitMode)} aria-label={`Spending limit for ${name}`}
        className="pr-field min-h-11 min-w-0 max-w-full flex-[1_1_15rem] rounded-xl px-2 py-2 text-base [color-scheme:dark] md:text-sm">
        <option value="inherit">{account.role === 'admin' ? 'Default (unlimited for admins)' : 'Workspace default'}</option>
        <option value="limit">Custom limit</option>
        <option value="exempt">No limit</option>
      </select>
      {mode === 'limit'
        ? <div className="min-w-0 flex-[1_1_15rem]"><LimitForm initial={account.source === 'account' ? account.limitUsd : null} busy={busy} allowEmpty={false} label={`Monthly limit for ${name}`} onSave={save} /></div>
        : mode !== initialMode && <button type="button" disabled={busy} onClick={() => void save(null)} className={saveButton}>
          {busy && <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />}Save
        </button>}
    </div>
    {error && <p role="alert" className={spendingError}>{error}</p>}
  </li>;
}

/**
 * Monthly spending. Desktop: the person's own budget. Hosted members see
 * their status; the admin variant also edits the default and each account.
 */
export function SpendingLimitSettings({ admin = false, refreshKey = 0 }: { admin?: boolean; refreshKey?: number }) {
  const local = isLocalWorkspace();
  const [status, setStatus] = useState<SpendingStatus | null>(null);
  const [accounts, setAccounts] = useState<AccountSpending[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  // Only the latest load may update the view: an older, slower response must
  // never put back a limit that was changed after it started.
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [own, list] = await Promise.all([loadSpendingStatus(), admin && !local ? loadWorkspaceSpending() : Promise.resolve([])]);
      if (request !== latest.current) return;
      setStatus(own); setAccounts(list); setError('');
    } catch (cause) {
      if (request !== latest.current) return;
      setError(cause instanceof Error ? cause.message : 'Spending could not be loaded.');
    }
  }, [admin, local]);
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener(SPENDING_CHANGED_EVENT, refresh);
    return () => { window.removeEventListener(SPENDING_CHANGED_EVENT, refresh); latest.current++; };
  }, [reload]);
  // refreshKey lets a parent's refresh button (the admin dashboard) reload too.
  useEffect(() => { void reload(); }, [reload, refreshKey]);
  const saveDefault = async (limit: number | null) => {
    setBusy(true); setError(''); setMessage('');
    try {
      await saveWorkspaceLimit(limit); await reload();
      setMessage(limit == null ? 'The monthly limit was removed.' : local ? `New generations stop once this month's spend reaches ${formatUsd(limit)}.` : `Members without their own limit stop at ${formatUsd(limit)} a month.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The limit could not be saved.'); }
    finally { setBusy(false); }
  };
  const editable = local || admin;
  return <fieldset className="mb-6 min-w-0" aria-busy={!status && !error}>
    <legend className="mb-2 flex items-center gap-2 text-lg font-semibold tracking-tight text-white">
      <Wallet className="size-5 shrink-0 text-royal-300" aria-hidden="true" />Monthly spending
    </legend>
    <p className="mb-4 text-sm leading-relaxed text-[var(--pr-muted)]">
      Estimated provider cost of generations this calendar month (UTC). Queued and running generations count at their expected cost until they finish. Once the limit is reached, new generations stop; tasks that were already accepted still finish. Providers bill you separately, so their totals can differ slightly.
    </p>
    <div className="space-y-4">
      {!status && !error && <p role="status" className="flex items-center gap-2 rounded-2xl border border-[var(--pr-line)] bg-royal-500/10 p-4 text-sm text-royal-200">
        <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />Loading…
      </p>}
      {status && <div className="space-y-2 rounded-2xl border border-[var(--pr-line)] bg-gradient-to-br from-royal-500/20 to-royal-900/10 p-4">
        {admin && !local && <p className="pr-label">Your spending</p>}
        <SpendingMeter status={status} />
        {!local && <p className="text-sm text-[var(--pr-muted)]">{SOURCE_LABELS[status.source]}</p>}
      </div>}
      {status && editable && <div>
        <p className="mb-2 text-sm font-medium text-white">{local ? 'Monthly budget (USD)' : 'Workspace default per member (USD)'}</p>
        <LimitForm initial={local ? status.limitUsd : status.workspaceLimitUsd} busy={busy} allowEmpty label={local ? 'Monthly budget in USD' : 'Workspace default monthly limit in USD'} onSave={value => void saveDefault(value)} />
        <p className="mt-2 text-xs text-[var(--pr-muted)]">Leave empty for no limit.</p>
      </div>}
      {message && <p role="status" className="rounded-xl border border-emerald-300/20 bg-emerald-400/10 px-3 py-2.5 text-sm text-emerald-200">{message}</p>}
      {error && <p role="alert" className={spendingError}>{error}</p>}
      {admin && !local && accounts.length > 0 && <div className="border-t border-[var(--pr-line)] pt-4">
        <h4 className="mb-3 text-base font-semibold text-white">Accounts</h4>
        <ul className="space-y-3">{accounts.map(account => <AccountRow key={account.userId} account={account} onSaved={() => void reload()} />)}</ul>
      </div>}
    </div>
  </fieldset>;
}
