import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HardDrive, Loader2 } from 'lucide-react';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import {
  formatStorageBytes,
  parseStorageQuotaGiBInput,
  storageQuotaShare,
  type StorageQuotaStatus,
} from '../lib/references/mediaUploadLimits';
import {
  loadStorageQuotaStatus,
  loadWorkspaceStorageQuota,
  saveAccountStorageQuota,
  saveWorkspaceStorageQuota,
  type AccountStorageQuota,
  type StorageQuotaMode,
} from '../services/storageQuotaService';

const SOURCE_LABELS: Record<StorageQuotaStatus['source'], string> = {
  none: 'No storage quota is set.',
  workspace: 'Workspace default storage quota.',
  account: 'Storage quota set for this account.',
  exempt: 'This account is exempt from the workspace storage quota.',
};

export function StorageMeter({ status, compact = false }: { status: StorageQuotaStatus; compact?: boolean }) {
  const share = storageQuotaShare(status);
  const blocked = status.blocked || (share != null && share >= 1);
  const tone = share == null ? 'bg-sky-500' : blocked ? 'bg-red-500' : share >= 0.8 ? 'bg-amber-400' : 'bg-emerald-500';
  const label = status.limitBytes == null
    ? `${formatStorageBytes(status.usedBytes)} used`
    : `${formatStorageBytes(status.usedBytes)} of ${formatStorageBytes(status.limitBytes)} used`;
  return <div className={compact ? 'min-w-0' : 'min-w-0 space-y-1.5'}>
    <p className={`text-xs ${blocked ? 'text-red-300' : 'text-gray-300'}`}>{label}</p>
    {share != null && <div role="meter" aria-label="Storage usage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-valuetext={label}
      className={`${compact ? 'mt-1 h-1 w-24' : 'h-1.5 w-full'} overflow-hidden rounded-full bg-white/10`}>
      <div className={`h-full ${tone}`} style={{ width: `${Math.round(share * 100)}%` }} />
    </div>}
  </div>;
}

const bytesToGiBText = (value: number | null) =>
  value == null ? '' : String(Number((value / 1024 ** 3).toFixed(2)));

function QuotaForm({ initial, busy, onSave, allowEmpty, label }: {
  initial: number | null;
  busy: boolean;
  onSave: (value: number | null) => void;
  allowEmpty: boolean;
  label: string;
}) {
  const [text, setText] = useState(bytesToGiBText(initial));
  useEffect(() => setText(bytesToGiBText(initial)), [initial]);
  const parsed = parseStorageQuotaGiBInput(text);
  const invalid = parsed === undefined || (!allowEmpty && parsed === null);
  return <form className="flex min-w-0 items-start gap-2" onSubmit={event => { event.preventDefault(); if (!invalid) onSave(parsed ?? null); }}>
    <label className="min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <input inputMode="decimal" value={text} onChange={event => setText(event.target.value)} placeholder={allowEmpty ? 'No limit' : 'Limit in GB'} aria-invalid={invalid}
        className="w-full rounded-lg border border-gray-800 bg-gray-950 px-3 py-2 text-base text-white placeholder:text-gray-600 sm:text-sm focus:border-violet-500 focus:outline-none" />
    </label>
    <button type="submit" disabled={busy || invalid} className="flex shrink-0 items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-40">
      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Save
    </button>
  </form>;
}

function AccountStorageRow({ account, onSaved }: { account: AccountStorageQuota; onSaved: () => void }) {
  const initialMode: StorageQuotaMode = account.source === 'account' ? 'limit' : account.source === 'exempt' ? 'exempt' : 'inherit';
  const [mode, setMode] = useState<StorageQuotaMode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setMode(initialMode), [initialMode]);
  const save = async (limitBytes: number | null) => {
    setBusy(true); setError('');
    try { await saveAccountStorageQuota(account.userId, mode, limitBytes); onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The storage quota could not be saved.'); }
    finally { setBusy(false); }
  };
  const name = account.displayName || account.email || 'Account';
  return <li className="space-y-2 rounded-xl border border-gray-800 bg-gray-900/40 p-3">
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0"><p className="truncate text-sm text-white">{name}{account.role === 'admin' && <span className="ml-2 text-[10px] uppercase text-violet-300">Admin</span>}</p>
        {account.displayName && account.email && <p className="truncate text-xs text-gray-500">{account.email}</p>}</div>
      <StorageMeter status={account} compact />
    </div>
    <div className="flex min-w-0 flex-wrap items-start gap-2">
      <select value={mode} onChange={event => setMode(event.target.value as StorageQuotaMode)} aria-label={`Storage quota for ${name}`}
        className="rounded-lg border border-gray-800 bg-gray-950 px-2 py-2 text-base text-gray-200 sm:text-xs">
        <option value="inherit">Workspace default</option>
        <option value="limit">Custom quota</option>
        <option value="exempt">No quota</option>
      </select>
      {mode === 'limit'
        ? <div className="min-w-[12rem] flex-1"><QuotaForm initial={account.source === 'account' ? account.limitBytes : null} busy={busy} allowEmpty={false} label={`Storage quota for ${name}`} onSave={save} /></div>
        : mode !== initialMode && <button type="button" disabled={busy} onClick={() => void save(null)} className="rounded-lg bg-violet-600 px-3 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-40">Save</button>}
    </div>
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
  </li>;
}

export function StorageQuotaSettings({ admin = false, refreshKey = 0 }: { admin?: boolean; refreshKey?: number }) {
  const local = isLocalWorkspace();
  const [status, setStatus] = useState<StorageQuotaStatus | null>(null);
  const [accounts, setAccounts] = useState<AccountStorageQuota[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const [own, list] = await Promise.all([
        loadStorageQuotaStatus(),
        admin && !local ? loadWorkspaceStorageQuota() : Promise.resolve([]),
      ]);
      if (request !== latest.current) return;
      setStatus(own); setAccounts(list); setError('');
    } catch (cause) {
      if (request !== latest.current) return;
      setError(cause instanceof Error ? cause.message : 'Storage usage could not be loaded.');
    }
  }, [admin, local]);
  useEffect(() => {
    void reload();
    return () => { latest.current++; };
  }, [reload, refreshKey]);
  const saveDefault = async (limitBytes: number | null) => {
    setBusy(true); setError(''); setMessage('');
    try {
      await saveWorkspaceStorageQuota(limitBytes); await reload();
      setMessage(limitBytes == null
        ? 'The storage quota was removed.'
        : local
          ? `New uploads stop once local media reaches ${formatStorageBytes(limitBytes)}.`
          : `Members without their own quota stop uploading at ${formatStorageBytes(limitBytes)}.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The storage quota could not be saved.'); }
    finally { setBusy(false); }
  };
  const editable = local || admin;
  return <fieldset className="mb-6 min-w-0" aria-busy={!status && !error}>
    <legend className="mb-1 flex items-center gap-2 text-sm font-semibold text-white"><HardDrive className="h-4 w-4 text-sky-400" aria-hidden="true" />Storage quota</legend>
    <p className="mb-4 text-xs text-gray-500">
      Combined size of uploaded references, templates and archived generation media. Direct uploads over 500 MB or disallowed file types are rejected by storage; once the quota is reached, new uploads stop until media is removed or the quota is raised.
    </p>
    {!status && !error && <p role="status" className="flex items-center gap-2 text-xs text-gray-400"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading…</p>}
    {status && <div className="mb-4 space-y-1"><StorageMeter status={status} />{!local && <p className="text-xs text-gray-500">{SOURCE_LABELS[status.source]}</p>}</div>}
    {status && editable && <div className="mb-4">
      <p className="mb-2 text-xs font-medium text-gray-300">{local ? 'Local storage quota (GB)' : 'Workspace default per member (GB)'}</p>
      <QuotaForm initial={local ? status.limitBytes : status.workspaceLimitBytes} busy={busy} allowEmpty label={local ? 'Local storage quota in GB' : 'Workspace default storage quota in GB'} onSave={value => void saveDefault(value)} />
      <p className="mt-1.5 text-xs text-gray-600">Leave empty for no quota.</p>
    </div>}
    {admin && !local && accounts.length > 0 && <div>
      <p className="mb-2 text-xs font-medium text-gray-300">Accounts</p>
      <ul className="space-y-2">{accounts.map(account => <React.Fragment key={account.userId}><AccountStorageRow account={account} onSaved={() => void reload()} /></React.Fragment>)}</ul>
    </div>}
    {message && <p role="status" className="mt-3 text-xs text-emerald-300">{message}</p>}
    {error && <p role="alert" className="mt-3 text-xs text-red-300">{error}</p>}
  </fieldset>;
}
