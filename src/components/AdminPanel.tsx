import { submitOnEnter } from './submitOnEnter';
import { H3_MAX_MODE_OPTIONS } from '../lib/video/h3Max';
import { H3_MAX_OUTPUT_RATES } from '../lib/video/h3MaxPricing';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Loader2, BarChart3, RefreshCw, ShieldCheck, Plus, Trash2, Settings, Cpu, Video, ExternalLink, ChevronDown } from 'lucide-react';
import { AdminUserSummary, VideoQuality, getEvoLinkVideoPricing } from '../types';
import {
  getAdminUsageSummary,
  getAuthorizedEmails,
  getSession,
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
  const [ownEmail, setOwnEmail] = useState('');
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
          const [emails, session] = await Promise.all([getAuthorizedEmails(), getSession()]);
          if (current) {
            setOwnEmail(session?.user.email?.trim().toLowerCase() ?? '');
            setAuthorizedEmails(emails);
          }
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
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
      setAccessError('Enter a valid email address.');
      return;
    }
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

  // Access rules let only an active admin add emails back, so removing yourself could not be undone here.
  const isOwnEntry = (entry: AuthorizedEmail) => entry.email.trim().toLowerCase() === ownEmail;

  const handleRemoveEmail = async (entry: AuthorizedEmail) => {
    if (!window.confirm(`Remove access for ${entry.email}? They will no longer be able to open this workspace.`)) return;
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
    const opener = document.activeElement;
    element.showModal();
    element.querySelector<HTMLElement>('#admin-dashboard-title')?.focus({ preventScroll: true });
    // React has already removed the dialog, so the browser cannot restore focus itself.
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const resetLogs = async () => {
    if (!window.confirm("Delete all app usage logs for every date? This also resets this month's spending for every limit. Provider billing history will remain available. This cannot be undone.")) return;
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

  const iconButton = 'pr-icon inline-flex size-11 shrink-0 items-center justify-center disabled:opacity-50';
  const loading = loadsAdminData && isLoading;

  return (
    <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby="admin-dashboard-title"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="pr-shell fixed inset-0 m-auto h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 p-0 [color-scheme:dark] [overflow-wrap:anywhere] backdrop:bg-royal-950/80 md:h-[min(900px,92dvh)] md:w-[min(1120px,94vw)] md:rounded-[var(--pr-radius)] md:border md:border-[var(--pr-line)] md:shadow-2xl">
      <div className="flex h-full min-w-0 flex-col pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <div className="sticky top-0 z-10 grid max-h-[55dvh] shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 overflow-y-auto overscroll-contain border-b border-[var(--pr-line)] bg-royal-950/25 px-3 pb-3 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full border border-royal-300/30 bg-royal-500/20 text-royal-200">
              <ShieldCheck aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <span className="pr-label hidden md:block">Banana</span>
              <h2 id="admin-dashboard-title" tabIndex={-1} className="pr-title rounded text-lg focus-visible:outline-[var(--pr-focus)]">Admin dashboard</h2>
            </div>
          </div>
          <nav aria-label="Admin sections" className="col-span-full row-start-2 flex min-w-0 flex-wrap gap-0.5 rounded-[1.75rem] border border-[var(--pr-line)] border-t-white/35 bg-gradient-to-br from-white/10 via-royal-950/40 to-royal-400/10 p-1 shadow-inner sm:justify-self-center lg:col-span-1 lg:col-start-2 lg:row-start-1">
            {sections.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={activeTab === id}
              onClick={() => onTabChange(id)} className={`inline-flex min-h-11 min-w-0 flex-auto items-center justify-center gap-1.5 rounded-full px-1.5 text-xs font-medium min-[380px]:px-2 min-[380px]:text-sm sm:px-4 ${activeTab === id ? 'pr-primary' : 'text-[var(--pr-muted)] hover:bg-white/10 hover:text-white'}`}>
              <Icon className="hidden size-4 shrink-0 sm:block" aria-hidden="true" />{label}
            </button>)}
          </nav>
          <button type="button" aria-label="Close admin dashboard" title="Close" onClick={onClose} className={iconButton + ' col-start-2 row-start-1 justify-self-end lg:col-start-3'}>
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

        <div key={activeTab} role="region" aria-labelledby="admin-section-title" tabIndex={0}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain scroll-py-4 px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 focus-visible:-outline-offset-2 sm:px-6 sm:pt-6 lg:px-8">
          <header className="mb-[var(--pr-gap)] flex flex-wrap items-center gap-2.5">
            <h3 id="admin-section-title" className="pr-title min-w-0 flex-1 text-2xl sm:text-3xl">
              {sections.find(section => section.id === activeTab)?.title}
            </h3>
            {activeTab !== 'ai' && <button type="button" aria-label={activeTab === 'settings' ? 'Refresh monthly spending' : 'Refresh admin data'} title="Refresh" onClick={loadData} disabled={loading} className={iconButton}>
              <RefreshCw aria-hidden="true" className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`} />
            </button>}
            {activeTab === 'usage' && <AdminUsageFilter period={usagePeriod} range={usageRange} onChange={setUsagePeriod} />}
          </header>

          {loading ? <p role="status" className="pr-empty flex min-h-40 items-center justify-center gap-2 p-5 text-sm text-[var(--pr-muted)]">
            <Loader2 aria-hidden="true" className="size-5 shrink-0 text-royal-300 motion-safe:animate-spin" />Loading {activeTab === 'usage' ? 'usage' : 'members'}…
          </p> : activeTab === 'usage' ? usageError ? <div role="alert" className="pr-panel flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-amber-200">
            <span className="min-w-0">{usageError}</span>
            <button type="button" onClick={loadData} className="pr-secondary min-h-11 px-4">Retry usage</button>
          </div> : <div className="grid grid-cols-1 gap-[var(--pr-gap)]">
            <AdminSpendOverview users={userSummaries} />
            <details className="pr-panel group/report min-w-0 px-3 sm:px-5">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 text-sm font-medium hover:text-royal-200 [&::-webkit-details-marker]:hidden">
                <BarChart3 aria-hidden="true" className="size-4 shrink-0 text-royal-300" />Provider billing
                <ChevronDown aria-hidden="true" className="ml-auto size-4 shrink-0 text-[var(--pr-muted)] group-open/report:rotate-180" />
              </summary>
              <AdminProviderUsage usage={providerUsage} />
            </details>
            <section aria-labelledby="admin-members-title" className="pr-panel min-w-0 px-3 py-4 sm:px-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h4 id="admin-members-title" className="pr-title text-lg">Usage by member</h4>
                <span className="pr-chip px-2.5 py-1 text-xs tabular-nums">{userSummaries.length.toLocaleString()}</span>
              </div>
              {userSummaries.length === 0 ? <p className="pr-empty p-5 text-center text-sm text-[var(--pr-muted)]">No authorized members yet.</p> : <>
                {userSummaries.every(user => user.total_requests === 0) && <p role="status" className="mb-3 rounded-2xl bg-royal-400/10 px-3 py-2.5 text-sm text-royal-200">No usage logged in this time range.</p>}
                <div className="divide-y divide-[var(--pr-line)]">
                  <div aria-hidden="true" className={memberGrid + ' hidden min-h-9 text-xs text-[var(--pr-muted)] sm:grid'}>
                    <span>Member</span><span className="text-right">Requests</span><span className="text-right">Spend</span>
                  </div>
                  {userSummaries.map(user => <MemberUsage key={user.user_id} user={user} onViewGallery={onViewUserGallery} />)}
                </div>
              </>}
            </section>
          </div> : activeTab === 'access' ? <div className="grid grid-cols-1 items-start gap-[var(--pr-gap)] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <div className="pr-panel min-w-0 p-4 sm:p-5">
              <label htmlFor="admin-email" className="pr-title mb-3 block text-lg">Grant access by email</label>
              <div className="flex flex-col gap-2 min-[380px]:flex-row">
                <input id="admin-email" type="email" aria-label="Email to authorize" required autoCapitalize="none" autoCorrect="off" value={newEmail}
                  onKeyDown={submitOnEnter(handleAddEmail)}
                  onChange={event => { setNewEmail(event.target.value); setAccessError(null); }} placeholder="name@example.com"
                  className="pr-field min-h-11 min-w-0 px-3 text-base min-[380px]:flex-1 sm:text-sm" />
                <button type="button" onClick={handleAddEmail} disabled={isAddingEmail || !newEmail.trim()} className="pr-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-4 text-sm font-semibold disabled:opacity-50">
                  {isAddingEmail ? <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : <Plus aria-hidden="true" className="size-4" />}Add
                </button>
              </div>
              {accessError && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-amber-200">
                <span className="min-w-0">{accessError}</span>
                <button type="button" onClick={loadData} className="pr-secondary min-h-11 px-4">Refresh list</button>
              </div>}
            </div>
            <section aria-labelledby="admin-emails-title" className="pr-panel min-w-0 p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h4 id="admin-emails-title" className="pr-title text-lg">Authorized emails</h4>
                {!accessError && <span className="pr-chip px-2.5 py-1 text-xs tabular-nums">{authorizedEmails.length.toLocaleString()}</span>}
              </div>
              {authorizedEmails.length === 0 && !accessError ? <p className="pr-empty p-5 text-center text-sm text-[var(--pr-muted)]">No authorized emails yet.</p> :
                <ul className="divide-y divide-[var(--pr-line)]">{authorizedEmails.map(entry => <li key={entry.id} className="flex min-h-16 items-center justify-between gap-3 py-2">
                  <div className="min-w-0 text-sm">
                    {entry.email}{!entry.is_active && <span className="ml-2 inline-block rounded-full bg-amber-400/10 px-2 py-0.5 text-xs text-amber-200">Inactive</span>}
                    <p className="mt-1 text-xs text-[var(--pr-muted)]">Added {new Date(entry.created_at).toLocaleDateString()}</p>
                  </div>
                  <button type="button" aria-label={isOwnEntry(entry) ? `You cannot remove your own access (${entry.email})` : `Remove access for ${entry.email}`}
                    title={isOwnEntry(entry) ? 'You cannot remove your own access' : 'Remove access'} disabled={isOwnEntry(entry) || removingId === entry.id}
                    onClick={() => handleRemoveEmail(entry)} className={iconButton + ' hover:border-red-300/40 hover:bg-red-500/10 hover:text-red-200'}>
                    {removingId === entry.id ? <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : <Trash2 aria-hidden="true" className="size-4" />}
                  </button>
                </li>)}</ul>}
            </section>
          </div> : activeTab === 'ai' ? <div className="grid min-w-0 grid-cols-1 gap-[var(--pr-gap)]">
            <TextModelSettings />
            <ProviderRoutingSettings />
          </div> : <div className="grid min-w-0 grid-cols-1 gap-[var(--pr-gap)]">
            <SpendingLimitSettings admin refreshKey={refreshVersion} />
            <AdminPricing />
            <details className="pr-panel group/reset min-w-0 px-4 sm:px-5">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <Trash2 aria-hidden="true" className="size-4 shrink-0 text-red-300" />Usage history
                <ChevronDown aria-hidden="true" className="ml-auto size-4 shrink-0 text-[var(--pr-muted)] group-open/reset:rotate-180" />
              </summary>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300/20 bg-red-500/5 p-3 sm:p-4">
                <p className="min-w-0 flex-[1_1_20rem] text-sm leading-relaxed text-[var(--pr-muted)]">Clear all app usage logs across all dates. This also resets this month's spending for every limit. Provider billing history is kept.</p>
                <button type="button" disabled={isResetting} onClick={resetLogs} className="min-h-11 rounded-full border border-red-300/40 bg-red-500/10 px-4 text-sm font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-50">{isResetting ? 'Resetting…' : 'Reset all usage logs'}</button>
                {resetMessage && <p role="status" className="w-full text-sm">{resetMessage}</p>}
              </div>
            </details>
          </div>}
        </div>
      </div>
    </dialog>
  );
};

// At phone widths the name gets its own line above the two labeled metrics.
const memberGrid = 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1rem] items-center gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_1rem] sm:gap-x-4';

const MemberUsage: React.FC<{ user: AdminUserSummary; onViewGallery: (user: AdminUserSummary) => void }> = ({ user, onViewGallery }) => {
  const [expanded, setExpanded] = useState(false);
  const name = user.display_name || user.email;
  const rows = user.model_usage || [];
  const { total_requests: requests, unknown_cost_requests: unknown } = user;
  return <details className="group/member" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className={memberGrid + ' grid min-h-16 cursor-pointer list-none rounded-xl py-3 text-sm hover:bg-royal-300/5 [&::-webkit-details-marker]:hidden'}>
      <span className="col-span-2 flex min-w-0 items-center gap-2.5 sm:col-span-1">
        {user.avatar_url ? <img className="size-8 shrink-0 rounded-full object-cover ring-1 ring-royal-300/30" src={user.avatar_url} alt="" /> :
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-royal-400/15 text-xs font-semibold text-royal-200 ring-1 ring-royal-300/20">{name.slice(0, 1).toUpperCase()}</span>}
        <span className="min-w-0 font-medium">{name}</span>
      </span>
      <span className="min-w-0 tabular-nums sm:text-right"><span className="block text-xs text-[var(--pr-muted)] sm:sr-only">Requests </span>{requests.toLocaleString()}</span>
      <span className="min-w-0 tabular-nums sm:text-right"><span className="block text-xs text-[var(--pr-muted)] sm:sr-only">Logged spend </span>{unknown > 0 && unknown < requests && <span className="text-amber-200" title="Some requests have no recorded cost"><span aria-hidden="true">≥</span><span className="sr-only">At least </span></span>}{requests > 0 && unknown === requests ? 'Unpriced' : formatUsageUsd(user.total_cost)}</span>
      <ChevronDown aria-hidden="true" className="col-start-3 row-start-1 size-4 text-[var(--pr-muted)] group-open/member:rotate-180 sm:col-start-4" />
    </summary>
    {expanded && <div className="mb-3 min-w-0 rounded-2xl border border-[var(--pr-line)] bg-royal-950/40 p-2.5 sm:p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {user.display_name && <span className="min-w-0 text-xs text-[var(--pr-muted)]">{user.email}</span>}
        <button type="button" aria-label={`Open ${name}'s gallery`} onClick={() => onViewGallery(user)} className="pr-secondary ml-auto inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm font-medium">Open gallery <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" /></button>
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

  const rateRow = 'grid grid-cols-[minmax(0,0.75fr)_repeat(2,minmax(0,1fr))] gap-2 px-2.5 py-3 text-xs sm:px-4';
  return <div className="grid grid-cols-1 gap-[var(--pr-gap)] lg:grid-cols-2">
    <section className="pr-panel min-w-0 p-3 sm:p-5">
      <h4 className="pr-title flex items-center gap-2 text-lg">
        <Video aria-hidden="true" className="size-4 shrink-0 text-royal-300" />Seedance 2.5 Relaxed Pricing
      </h4>
      <p className="mb-4 mt-2 text-xs leading-relaxed text-[var(--pr-muted)]">
        Includes EvoLink’s 10% relaxed-channel surcharge for content_filter:false. Provider safety and input-review policies still apply; real-person editing is not guaranteed. Accepted tasks replace estimates with provider-reserved credits.
      </p>
      <div className="divide-y divide-[var(--pr-line)] rounded-2xl border border-[var(--pr-line)] bg-royal-950/40">
        <div className={rateRow + ' font-medium text-royal-200'}>
          <span>Quality</span>
          <span>Generate</span>
          <span>Video input</span>
        </div>
        {seedance25Rates.map(({ quality, rate }) => (
          <div key={quality} className={rateRow + ' tabular-nums'}>
            <span className="font-semibold">{quality}</span>
            <span>${rate.noVideoInput.toFixed(3)}/s · {rate.credits.noVideoInput.toFixed(2)} cr</span>
            <span>${rate.withVideoInput.toFixed(3)}/s · {rate.credits.withVideoInput.toFixed(2)} cr</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--pr-muted)]">
        Video-reference, Edit, and Extend billing: (max total input seconds, output seconds) + output seconds.
      </p>
    </section>
    <section className="pr-panel min-w-0 p-3 sm:p-5">
      <h4 className="pr-title flex items-center gap-2 text-lg">
        <Video aria-hidden="true" className="size-4 shrink-0 text-royal-300" />MiniMax H3 fal.ai Pricing
      </h4>
      <p className="mb-4 mt-2 text-xs leading-relaxed text-[var(--pr-muted)]">
        Published regular output rates by action; promotions may reduce actual charges. Reference processing may add cost. Lip Sync over 15s has a 1.2× output multiplier. Actual provider billing takes precedence.
      </p>
      <p className="mb-2 text-xs font-semibold text-royal-200">H3 Max regular output rates</p>
      <div className="divide-y divide-[var(--pr-line)] rounded-2xl border border-[var(--pr-line)] bg-royal-950/40">
        {H3_MAX_MODE_OPTIONS.map(({value, label}) => (
          <div key={value} className="px-3 py-3 text-xs sm:px-4">
            <span className="font-semibold">{label}</span>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-[var(--pr-muted)]">
              {Object.entries(H3_MAX_OUTPUT_RATES[value]).map(([quality, rate]) => <span key={quality}>{quality} · ${rate.toFixed(3)}/s</span>)}
            </div>
          </div>
        ))}
      </div>
    </section>
  </div>;
}
