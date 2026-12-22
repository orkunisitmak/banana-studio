import { submitOnEnter } from './submitOnEnter';
import { H3_MAX_MODE_OPTIONS } from '../lib/video/h3Max';
import { H3_MAX_OUTPUT_RATES } from '../lib/video/h3MaxPricing';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Loader2, BarChart3, RefreshCw, ShieldCheck, Plus, Trash2, Settings, Cpu, Video, ExternalLink, ChevronDown } from 'lucide-react';
import { AdminUserSummary, VideoQuality, getEvoLinkVideoPricing } from '../types';
import {
  getAdminUsageSummary,
  getAuthorizedEmails,
  addAuthorizedEmail,
  removeAuthorizedEmail,
  resetUsageLogs,
  getProviderUsageSummary,
  AuthorizedEmail,
  ProviderUsageSummary,
} from '../services/authService';
import { TextModelSettings } from './TextModelSettings';
import { ProviderRoutingSettings } from './ProviderRoutingSettings';
import { SpendingLimitSettings } from './SpendingLimitSettings';
import { AdminModelUsage, AdminProviderUsage } from './AdminModelUsage';
import { AdminUsageFilter } from './AdminUsageFilter';
import { AdminUsagePeriod, resolveAdminUsageRange } from '../lib/admin/adminUsageRange';
import { formatUsageUsd } from '../lib/admin/adminUsage';
import { AdminSpendOverview } from './AdminSpendOverview';

const sections = [
  { id: 'usage', label: 'Usage', title: 'Usage overview', icon: BarChart3 },
  { id: 'access', label: 'Access', title: 'Member access', icon: ShieldCheck },
  { id: 'ai', label: 'AI settings', title: 'AI settings', icon: Cpu },
  { id: 'settings', label: 'Settings', title: 'Settings', icon: Settings },
] as const;
export type AdminTab = typeof sections[number]['id'];

interface AdminPanelProps {
  activeTab: AdminTab | null;
  onTabChange: (tab: AdminTab) => void;
  onClose: () => void;
  onViewUserGallery: (user: AdminUserSummary) => void;
  onBillingReconciled?: () => void | Promise<void>;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ activeTab, onTabChange, onClose, onViewUserGallery, onBillingReconciled }) => {
  const isOpen = activeTab !== null;
  const loadsAdminData = activeTab === 'usage' || activeTab === 'access';
  const billingReconciledRef = useRef(onBillingReconciled);
  billingReconciledRef.current = onBillingReconciled;
  const [isLoading, setIsLoading] = useState(true);
  const [userSummaries, setUserSummaries] = useState<AdminUserSummary[]>([]);
  const [usagePeriod, setUsagePeriod] = useState<AdminUsagePeriod>({ preset: 'all' });
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [usageError, setUsageError] = useState<string | null>(null);
  // Re-resolve relative periods when reopening or refreshing after midnight.
  const usageRange = useMemo(() => resolveAdminUsageRange(usagePeriod), [usagePeriod, refreshVersion, isOpen]);
  const [providerUsage, setProviderUsage] = useState<ProviderUsageSummary | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [resetMessage, setResetMessage] = useState('');

  const [authorizedEmails, setAuthorizedEmails] = useState<AuthorizedEmail[]>([]);
  const [newEmail, setNewEmail] = useState('');
  const [isAddingEmail, setIsAddingEmail] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const loadAccessData = async () => {
    const emails = await getAuthorizedEmails();
    setAuthorizedEmails(emails);
  };

  const loadData = () => setRefreshVersion(previous => previous + 1);

  useEffect(() => {
    if (!loadsAdminData) return;
    let current = true;
    setIsLoading(true);
    if (activeTab === 'usage') setUsageError(null);
    else setAccessError(null);
    const load = async () => {
      try {
        if (activeTab === 'usage') {
          // Reconcile exact accepted H3 request costs before reading per-user
          // aggregates. Parallel reads could display the pre-refresh estimates.
          try {
            const usage = await getProviderUsageSummary();
            if (current) setProviderUsage(usage);
            // Server reconciliation continues if the report closes mid-refresh.
            // Notify the current workspace even when this report is obsolete.
            try { void Promise.resolve(billingReconciledRef.current?.()).catch(() => {}); }
            catch { /* Gallery refresh cannot invalidate a successful report. */ }
          } catch (error) {
            console.warn('Provider reconciliation unavailable:', error);
            if (current) setProviderUsage(null);
          }
          if (!current) return;
          const summaries = await getAdminUsageSummary(usageRange);
          if (current) setUserSummaries(summaries.sort((a, b) => b.total_cost - a.total_cost));
        } else {
          const emails = await getAuthorizedEmails();
          if (current) setAuthorizedEmails(emails);
        }
      } catch (error) {
        if (!current) return;
        if (activeTab === 'usage') setUsageError(error instanceof Error ? error.message : 'Could not load usage. Try again.');
        else setAccessError('Could not load authorized users. Try again.');
      } finally {
        if (current) setIsLoading(false);
      }
    };
    void load();
    // A slow response from an old period/tab must never replace the current report.
    return () => { current = false; };
  }, [loadsAdminData, activeTab, usageRange, refreshVersion]);

  const handleAddEmail = async () => {
    if (isAddingEmail) return;
    const email = newEmail.toLowerCase().trim();
    if (!email || !email.includes('@')) return;
    if (authorizedEmails.some(e => e.email === email)) {
      setAccessError('This email is already authorized.');
      return;
    }

    setIsAddingEmail(true);
    setAccessError(null);
    try {
      await addAuthorizedEmail(email);
      setNewEmail('');
      await loadAccessData();
    } catch (e: any) {
      setAccessError(e.message || 'Failed to add email.');
    } finally {
      setIsAddingEmail(false);
    }
  };

  const handleRemoveEmail = async (entry: AuthorizedEmail) => {
    setRemovingId(entry.id);
    setAccessError(null);
    try {
      await removeAuthorizedEmail(entry.id);
      setAuthorizedEmails(prev => prev.filter(e => e.id !== entry.id));
    } catch (e: any) {
      setAccessError(e.message || 'Failed to remove email.');
    } finally {
      setRemovingId(null);
    }
  };

  useEffect(() => {
    const element = dialog.current;
    if (!isOpen || !element) return;
    element.showModal();
    element.querySelector<HTMLElement>('#admin-dashboard-title')?.focus({ preventScroll: true });
    return () => element.close();
  }, [isOpen]);

  if (!isOpen) return null;

  const resetLogs = async () => {
    if (!window.confirm('Delete all app usage logs for every date? Provider billing history will remain available. This cannot be undone.')) return;
    setIsResetting(true);
    setResetMessage('');
    try {
      const count = await resetUsageLogs();
      setResetMessage(count === 1 ? '1 usage log deleted.' : `${count.toLocaleString()} usage logs deleted.`);
      loadData();
    } catch (error) {
      setResetMessage(error instanceof Error ? error.message : 'Could not reset usage logs.');
    } finally {
      setIsResetting(false);
    }
  };

  const iconButton = 'inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-violet-400';
  const loading = loadsAdminData && isLoading;

  return (
    <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby="admin-dashboard-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-auto h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-[#12171e] p-0 text-gray-100 backdrop:bg-black/75 backdrop:backdrop-blur-sm md:h-[min(800px,90dvh)] md:w-[min(1040px,94vw)] md:rounded-2xl md:border md:border-white/10 md:shadow-2xl">
      <div className="flex h-full min-w-0 flex-col md:flex-row">
        <div className="shrink-0 border-b border-white/10 bg-[#10141a] pt-[env(safe-area-inset-top)] md:flex md:w-48 md:flex-col md:border-b-0 md:border-r md:pt-0">
          <div className="flex items-center justify-between gap-2 px-4 py-1.5 md:px-5 md:pb-7 md:pt-7">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-lime-300 text-gray-950"><ShieldCheck aria-hidden="true" className="size-[18px]" /></span>
              <div>
                <span className="hidden text-xs font-medium text-gray-400 md:block">Banana</span>
                <h2 id="admin-dashboard-title" tabIndex={-1} className="whitespace-nowrap rounded text-sm font-semibold focus-visible:outline-lime-300">Admin dashboard</h2>
              </div>
            </div>
            <button type="button" aria-label="Close admin dashboard" onClick={onClose} className={iconButton + ' md:hidden'}><X className="size-[18px]" /></button>
          </div>
          <nav aria-label="Admin sections" className="flex gap-1 px-2 pb-2 md:flex-col md:px-3">
            {sections.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={activeTab === id}
              onClick={() => onTabChange(id)} className={`flex min-h-11 flex-auto items-center justify-center gap-2 whitespace-nowrap rounded-lg px-1 text-sm font-medium sm:px-3 md:justify-start ${activeTab === id ? 'bg-white/[.09] text-white' : 'text-gray-400 hover:bg-white/5 hover:text-gray-200'}`}>
              <Icon className={`hidden size-4 sm:block ${activeTab === id ? 'text-lime-300' : ''}`} aria-hidden="true" />{label}
            </button>)}
          </nav>
          <button type="button" onClick={onClose} className="mx-3 mb-3 mt-auto hidden min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-gray-400 hover:bg-white/5 hover:text-white md:flex" aria-label="Close admin dashboard">
            <X className="size-4" />Close
          </button>
        </div>

        <div key={activeTab} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 sm:px-7 md:p-8">
          <header className="mb-5 flex flex-wrap items-center gap-1.5">
            <h3 className={`mr-auto text-xl font-semibold tracking-tight sm:text-3xl ${activeTab === 'usage' ? 'max-[379px]:basis-full' : ''}`}>
              {sections.find(section => section.id === activeTab)?.title}
            </h3>
            {activeTab === 'usage' && <AdminUsageFilter period={usagePeriod} range={usageRange} onChange={setUsagePeriod} />}
            {activeTab !== 'ai' && <button type="button" aria-label={activeTab === 'settings' ? 'Refresh monthly spending' : 'Refresh admin data'} title="Refresh" onClick={loadData} disabled={loading} className={iconButton}>
              <RefreshCw aria-hidden="true" className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`} />
            </button>}
          </header>

          {loading ? <p role="status" className="flex items-center gap-2 py-10 text-sm text-gray-400"><Loader2 className="size-4 motion-safe:animate-spin" />Loading {activeTab === 'usage' ? 'usage' : 'members'}…</p>
          : activeTab === 'usage' ? usageError ? <div role="alert" className="py-5 text-sm text-amber-200">{usageError}<button onClick={loadData} className="ml-3 min-h-11 underline">Retry usage</button></div>
          : <>
            <AdminSpendOverview users={userSummaries} />
            <details className="group/report mb-6 border-b border-white/10">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-sm text-gray-300 hover:text-white [&::-webkit-details-marker]:hidden">
                Provider billing <ChevronDown className="size-4 text-gray-400 group-open/report:rotate-180" />
              </summary>
              <AdminProviderUsage usage={providerUsage} />
            </details>
            <section aria-labelledby="admin-members-title">
              <h4 id="admin-members-title" className="mb-3 text-lg font-semibold tracking-tight">Usage by member</h4>
              {userSummaries.length === 0 ? <p className="py-5 text-sm text-gray-400">No authorized members yet.</p> : <>
                {userSummaries.every(user => user.total_requests === 0) && <p role="status" className="mb-3 text-sm text-gray-400">No usage logged in this time range.</p>}
                <div className="divide-y divide-white/[.07]">
                  <div aria-hidden="true" className={memberGrid + ' min-h-8 border-y border-white/10 text-xs text-gray-400'}>
                    <span>Member</span><span className="text-right">Requests</span><span className="text-right">Spend</span>
                  </div>
                  {userSummaries.map(user => <MemberUsage key={user.user_id} user={user} onViewGallery={onViewUserGallery} />)}
                </div>
              </>}
            </section>
          </> : activeTab === 'access' ? <>
            <div className="mb-6">
              <label htmlFor="admin-email" className="mb-2 block text-sm text-gray-300">Grant access by email</label>
              <div className="flex gap-2">
                <input id="admin-email" type="email" aria-label="Email to authorize" required autoCapitalize="none" autoCorrect="off" value={newEmail}
                  onKeyDown={submitOnEnter(handleAddEmail)}
                  onChange={event => { setNewEmail(event.target.value); setAccessError(null); }} placeholder="name@example.com"
                  className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-black/15 px-3 text-base text-white placeholder:text-gray-500 focus:outline-violet-400 sm:text-sm" />
                <button type="button" onClick={handleAddEmail} disabled={isAddingEmail || !newEmail.trim()} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-lime-300 px-3 text-sm font-semibold text-gray-950 hover:bg-lime-200 disabled:opacity-40">
                  {isAddingEmail ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Plus className="size-4" />}Add
                </button>
              </div>
            </div>
            {accessError && <p role="alert" className="mb-3 text-sm text-amber-200">{accessError} <button type="button" onClick={loadData} className="underline">Refresh list</button></p>}
            <h4 className="mb-2 text-base font-semibold">Authorized emails</h4>
            {authorizedEmails.length === 0 && !accessError ? <p className="py-5 text-sm text-gray-400">No authorized emails yet.</p> :
              <ul className="divide-y divide-white/[.07] border-y border-white/10">{authorizedEmails.map(entry => <li key={entry.id} className="flex min-h-14 items-center justify-between gap-3">
                <div className="min-w-0 break-all text-sm">
                  {entry.email}{!entry.is_active && <span className="ml-2 text-xs text-amber-300">Inactive</span>}
                  <p className="text-xs text-gray-400">Added {new Date(entry.created_at).toLocaleDateString()}</p>
                </div>
                <button type="button" aria-label={`Remove access for ${entry.email}`} title="Remove access" disabled={removingId === entry.id}
                  onClick={() => handleRemoveEmail(entry)} className={iconButton + ' hover:text-red-300'}>
                  {removingId === entry.id ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Trash2 className="size-4" />}
                </button>
              </li>)}</ul>}
          </> : activeTab === 'ai' ? <div className="max-w-2xl">
            <TextModelSettings />
            <ProviderRoutingSettings />
          </div> : <div className="max-w-2xl">
            <SpendingLimitSettings admin refreshKey={refreshVersion} />
            <AdminPricing />
            <details className="group/reset border-t border-white/10">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-sm font-medium text-gray-300 [&::-webkit-details-marker]:hidden">Usage history<ChevronDown className="size-4 group-open/reset:rotate-180" /></summary>
              <p className="mb-3 text-sm text-gray-400">Clear all app usage logs across all dates. Provider billing history is kept.</p>
              <button disabled={isResetting} onClick={resetLogs} className="min-h-11 rounded-lg border border-red-400/30 px-3 text-sm text-red-300 hover:bg-red-400/10">{isResetting ? 'Resetting…' : 'Reset all usage logs'}</button>
              {resetMessage && <p role="status" className="mt-2 text-sm text-gray-300">{resetMessage}</p>}
            </details>
          </div>}
        </div>
      </div>
    </dialog>
  );
};

// All member rows share the same grid so costs stay aligned at phone widths.
const memberGrid = 'grid grid-cols-[minmax(0,1fr)_3.75rem_5rem_1rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_6.5rem_1rem] sm:gap-4';

const MemberUsage: React.FC<{ user: AdminUserSummary; onViewGallery: (user: AdminUserSummary) => void }> = ({ user, onViewGallery }) => {
  const [expanded, setExpanded] = useState(false);
  const name = user.display_name || user.email;
  const rows = user.model_usage || [];
  const { total_requests: requests, unknown_cost_requests: unknown } = user;
  return <details className="group/member" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className={memberGrid + ' min-h-14 cursor-pointer list-none py-2 text-sm hover:bg-white/[.025] [&::-webkit-details-marker]:hidden'}>
      <span className="flex min-w-0 items-center gap-2.5">
        {user.avatar_url ? <img className="hidden size-8 shrink-0 rounded-full object-cover sm:block" src={user.avatar_url} alt="" /> :
          <span aria-hidden="true" className="hidden size-8 shrink-0 place-items-center rounded-full bg-violet-400/10 text-xs font-semibold text-violet-200 sm:grid">{name.slice(0, 1).toUpperCase()}</span>}
        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{name}</span>
      </span>
      <span className="break-words text-right tabular-nums text-gray-400"><span className="sr-only">Requests </span>{requests.toLocaleString()}</span>
      <span className="break-words text-right text-xs tabular-nums sm:text-sm"><span className="sr-only">Logged spend </span>{unknown > 0 && unknown < requests && <span className="text-amber-200" title="Some requests have no recorded cost"><span aria-hidden="true">≥</span><span className="sr-only">At least </span></span>}{requests > 0 && unknown === requests ? 'Unpriced' : formatUsageUsd(user.total_cost)}</span>
      <ChevronDown aria-hidden="true" className="size-4 text-gray-400 group-open/member:rotate-180" />
    </summary>
    {expanded && <div className="mb-3 rounded-lg bg-black/20 px-3 py-3 sm:px-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {user.display_name && <span className="break-all text-xs text-gray-400">{user.email}</span>}
        <button type="button" aria-label={`Open ${name}'s gallery`} onClick={() => onViewGallery(user)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-lime-300">Open gallery <ExternalLink className="size-3.5" /></button>
      </div>
      <AdminModelUsage rows={rows} label={`${name} model usage`} />
    </div>}
  </details>;
};

function AdminPricing() {
  const seedance25Rates = (['480p', '720p', '1080p'] as VideoQuality[]).map(quality => ({
    quality,
    rate: getEvoLinkVideoPricing('seedance-2.5', quality),
  }));

  return <>
    <div className="mb-6">
      <div className="flex items-center gap-2 mb-1">
        <Video className="w-4 h-4 text-amber-400" />
        <h3 className="text-sm font-semibold text-white">Seedance 2.5 Relaxed Pricing</h3>
      </div>
      <p className="text-xs text-gray-500 mb-4">
        Includes EvoLink’s 10% relaxed-channel surcharge for content_filter:false. Provider safety and input-review policies still apply; real-person editing is not guaranteed. Accepted tasks replace estimates with provider-reserved credits.
      </p>

      <div className="overflow-hidden rounded-xl border border-gray-800 bg-gray-900/40">
        <div className="grid grid-cols-[0.65fr_1fr_1fr] sm:grid-cols-3 gap-2 border-b border-gray-800 px-3 sm:px-4 py-2 text-xs font-medium text-gray-400">
          <span>Quality</span>
          <span>Generate</span>
          <span>Video input</span>
        </div>
        {seedance25Rates.map(({ quality, rate }) => (
          <div key={quality} className="grid grid-cols-[0.65fr_1fr_1fr] sm:grid-cols-3 gap-2 border-b border-gray-800/60 px-3 sm:px-4 py-3 text-xs last:border-b-0">
            <span className="font-semibold text-white">{quality}</span>
            <span className="text-gray-300">${rate.noVideoInput.toFixed(3)}/s · {rate.credits.noVideoInput.toFixed(2)} cr</span>
            <span className="text-gray-300">${rate.withVideoInput.toFixed(3)}/s · {rate.credits.withVideoInput.toFixed(2)} cr</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[10px] leading-relaxed text-gray-500">
        Video-reference, Edit, and Extend billing: (max total input seconds, output seconds) + output seconds.
      </p>
    </div>

    <div className="mb-6">
      <div className="flex items-center gap-2 mb-1">
        <Video className="w-4 h-4 text-cyan-400" />
        <h3 className="text-sm font-semibold text-white">MiniMax H3 fal.ai Pricing</h3>
      </div>
      <p className="text-xs text-gray-500 mb-4">
        Published regular output rates by action; promotions may reduce actual charges. Reference processing may add cost. Lip Sync over 15s has a 1.2× output multiplier. Actual provider billing takes precedence.
      </p>
      <p className="mb-2 text-xs font-semibold text-cyan-300">
        H3 Max regular output rates
      </p>
      <div className="overflow-hidden rounded-xl border border-gray-800 bg-gray-900/40">
        {H3_MAX_MODE_OPTIONS.map(({value, label}) => (
          <div key={value} className="border-b border-gray-800/60 px-4 py-3 text-xs last:border-b-0">
            <span className="font-semibold text-white">{label}</span>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-gray-300">
              {Object.entries(H3_MAX_OUTPUT_RATES[value]).map(([quality, rate]) => <span key={quality}>{quality} · ${rate.toFixed(3)}/s</span>)}
            </div>
          </div>
        ))}
      </div>
    </div>
  </>;
}
