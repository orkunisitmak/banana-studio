import React, { useEffect, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { MODEL_ROUTES, PROVIDER_LABELS, resolveProvider, type AIProvider, type ProviderAvailability, type ProviderChoice, type ProviderSettings } from '../lib/providers';
import { getProviderAvailability, readProviderSettings, saveProviderPreference, saveWorkspaceProviderPolicy } from '../services/providerRouting';
import { Dropdown } from './ControlDropdown';
import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import { IMAGE_MODEL_OPTIONS, VIDEO_MODEL_OPTIONS, TEXT_MODEL_OPTIONS } from '../types';

const EVENT = 'banana-provider-routes-changed';
const groups = [
  { title: 'Image models', options: IMAGE_MODEL_OPTIONS },
  { title: 'Video models', options: VIDEO_MODEL_OPTIONS },
  { title: 'Text models', options: TEXT_MODEL_OPTIONS },
];
const MODELS: Record<string, string> = Object.fromEntries(
  groups.flatMap(group => group.options.map(({ value, label }) => [value, label])),
);
type RouteChoice = ProviderChoice | 'inherit';
interface SettingsSnapshot extends ProviderSettings { loading: boolean; userId?: string; error?: string }
const emptySettings: ProviderSettings = {preferences:{},personal:{},policy:{},canManage:false};
interface AvailabilitySnapshot { available: ProviderAvailability; error?: string; loading: boolean }
interface ModelRoute extends AvailabilitySnapshot { model:string; choice:ProviderChoice; personal:ProviderChoice; policy?:ProviderChoice; provider?:AIProvider; userId?:string }
export function useProviderPreferences(reload = 0): SettingsSnapshot {
  const [state,setState] = useState<SettingsSnapshot>({ ...emptySettings,loading:true });
  useEffect(() => {
    if (reload) setState({ ...emptySettings, loading: true });
    let active = true, revision = 0;
    const refresh = async () => {
      const version = ++revision;
      try {
        const settings = await readProviderSettings();
        if (active && version === revision) setState({ ...settings,loading:false });
      } catch (error) {
        if (active && version === revision) setState({ ...emptySettings, loading: false, error: error instanceof Error ? error.message : 'Provider preferences could not be loaded.' });
      }
    };
    void refresh(); window.addEventListener(EVENT,refresh); window.addEventListener('focus',refresh);
    return () => { active = false; window.removeEventListener(EVENT,refresh); window.removeEventListener('focus',refresh); };
  },[reload]);
  return state;
}
export function useAvailability(reload = 0) {
  const [state,setState] = useState<AvailabilitySnapshot>({ available: {}, loading: true });
  useEffect(() => {
    if (reload) setState({ available: {}, loading: true });
    let controller: AbortController;
    const refresh = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      getProviderAvailability(signal).then(available => {
        if (!signal.aborted) setState({ available, loading: false });
      }, error => {
        if (!signal.aborted) setState({ available: {}, loading: false, error: error instanceof Error ? error.message : 'Provider availability could not be checked.' });
      });
    };
    refresh(); window.addEventListener('focus',refresh);
    return () => { controller.abort(); window.removeEventListener('focus',refresh); };
  },[reload]);
  return state;
}
function modelRoute(model: string, settings: SettingsSnapshot, availability: AvailabilitySnapshot): ModelRoute {
  const { available } = availability;
  const choice: ProviderChoice = settings.preferences[model] ?? MODEL_ROUTES[model]?.[0] ?? 'auto';
  let provider: AIProvider | undefined, error = settings.error || availability.error;
  if (choice !== 'off' && choice !== 'auto') provider = choice;
  if (!settings.loading && !error) {
    try { provider = resolveProvider(model, choice, available); }
    catch (failure) { error = (failure as Error).message; }
  }
  return { model, choice, available, provider, error, loading: settings.loading || availability.loading,
    userId: settings.userId, policy: settings.policy[model], personal: settings.personal[model] ?? MODEL_ROUTES[model]?.[0] ?? 'auto' };
}
export function useProviderWorkspace(model: string) {
  const settings = useProviderPreferences(), availability = useAvailability();
  return { settings,route:modelRoute(model,settings,availability) };
}
export function useProviderRoute(model: string) {
  return useProviderWorkspace(model).route;
}
interface ControlProps { model:string; route?:ModelRoute; compact?:boolean; showError?:boolean }
export function ProviderRouteControl({model,route,...props}: ControlProps) {
  return route ? <RouteControl key={`${route.userId}:${route.model}`} route={route} {...props} /> : <ConnectedRouteControl model={model} {...props} />;
}
function ConnectedRouteControl({model,...props}: Omit<ControlProps,'route'>) {
  const route = useProviderRoute(model);
  return <RouteControl key={`${route.userId}:${model}`} route={route} {...props} />;
}

const RouteControl: React.FC<{ route: ModelRoute; compact?: boolean; showError?: boolean; workspace?: boolean }> = ({ route, compact = false, showError = true, workspace = false }) => {
  const { model, userId, policy, personal, available } = route;
  const label = MODELS[model] || model;
  const value: RouteChoice = workspace ? policy ?? 'inherit' : personal;
  const [saved, setSaved] = useState<RouteChoice>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const disabled = saving || route.loading || !userId;
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(undefined), 2500);
    return () => window.clearTimeout(timer);
  }, [saved]);
  const save = async (next: RouteChoice) => {
    if (!userId || saving || route.loading) return;
    setSaving(true);
    setSaved(undefined);
    setError('');
    try {
      if (workspace) await saveWorkspaceProviderPolicy(model, next === 'inherit' ? null : next, userId);
      else if (next !== 'inherit') await saveProviderPreference(model, next, userId);
      setSaved(next);
      window.dispatchEvent(new Event(EVENT));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Provider preferences could not be saved.');
    } finally { setSaving(false); }
  };

  const providers = MODEL_ROUTES[model] || [];
  const effective = workspace ? value : route.choice;
  const needsKey = effective === 'auto' ? !route.provider : effective !== 'inherit' && effective !== 'off' && !available[effective];
  const policyLabel = policy === 'off' ? 'Off' : policy && policy !== 'auto' ? PROVIDER_LABELS[policy] : '';
  const options = [
    workspace ? { value: 'inherit', label: 'Let people choose' }
      : { value: 'auto', label: `Auto${route.provider && route.choice === 'auto' ? ` · ${PROVIDER_LABELS[route.provider]}` : ''}` },
    { value: 'off', label: 'Off' },
    ...providers.map(provider => ({ value: provider, label: `${PROVIDER_LABELS[provider]}${available[provider] ? '' : ' · key needed'}` })),
  ];
  return <div className={compact ? 'flex min-w-0 flex-wrap items-center gap-2 text-xs' :
    'min-w-0 space-y-2 rounded-2xl border border-[var(--pr-line)] bg-royal-950/40 p-3 text-sm focus-within:border-royal-300/60'} aria-busy={saving}>
    {compact ? <>
      <span className="pr-label">Provider</span>
      <Dropdown label="Provider" value={value} options={options} onSelect={next => void save(next)} disabled={disabled} compact />
    </> : <>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="min-w-0 font-medium">{label}</span>
        {!route.loading && (needsKey ? <span className="text-xs text-amber-200">Key needed</span>
          : effective === 'off' ? <span className="pr-chip px-2 py-0.5 text-xs">Off</span>
          : effective !== 'inherit' && <span className="inline-flex items-center gap-1.5 text-xs text-royal-200">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-royal-300" />Ready
          </span>)}
      </div>
      <label className="pr-field relative flex min-h-11 min-w-0 items-center justify-between gap-2 px-3 py-2 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--pr-focus)]">
        <span aria-hidden="true" className="min-w-0">{options.find(option => option.value === value)?.label}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-royal-300" />
        <select aria-label={`${label} ${workspace ? 'workspace policy' : 'provider'}`} value={value} disabled={disabled}
          className="absolute inset-0 h-full w-full min-w-0 cursor-pointer text-base opacity-0 [color-scheme:dark] disabled:cursor-not-allowed"
          onChange={event => void save(event.target.value as RouteChoice)}>
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
    </>}
    {!workspace && policyLabel && <span className="block text-xs leading-relaxed text-[var(--pr-muted)]">Workspace policy: {policyLabel}{value === 'off' && policy !== 'off' ? ' · personally turned off' : ''}</span>}
    {saving && <span role="status" className="inline-flex items-center gap-1.5 text-xs text-royal-200">
      <Loader2 aria-hidden="true" className="size-3.5 shrink-0 motion-safe:animate-spin" />Saving&hellip;
    </span>}
    {saved === value && <span role="status" className="block text-xs text-green-200">Saved.</span>}
    {error && <span role="alert" className="block text-xs leading-relaxed text-red-200">{error}</span>}
    {!error && !saving && !route.loading && showError && route.error && <span role="status" className="block text-xs leading-relaxed text-amber-200">{route.error}</span>}
  </div>;
}

export function ProviderRoutingSettings() {
  const [reload, setReload] = useState(0);
  const settings = useProviderPreferences(reload);
  const availability = useAvailability(reload);
  const loading = settings.loading || availability.loading;
  const error = settings.error || availability.error;
  const local = isLocalWorkspace();
  const routes = (workspace: boolean) => groups.map(({ title, options }) => (
    <fieldset key={title} className="min-w-0">
      <legend className="pr-label mb-2">{title}</legend>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-start gap-2.5">
        {options.map(({ value }) => (
          <RouteControl key={`${settings.userId}:${value}`} workspace={workspace} route={modelRoute(value, settings, availability)} showError={false} />
        ))}
      </div>
    </fieldset>
  ));

  return <section className="min-w-0 space-y-5 border-t border-[var(--pr-line)] pt-5 [overflow-wrap:anywhere]" aria-labelledby="provider-routing-title" aria-busy={loading}>
    <div>
      <h3 id="provider-routing-title" className="pr-title text-lg">Provider routing</h3>
      <p className="mt-2 text-sm leading-relaxed text-[var(--pr-muted)]">Choose where each model runs. Off prevents new requests; a running request keeps its original provider. Auto uses the first configured provider in the list. {local ? 'These choices stay in this desktop workspace.' : 'These choices are saved to your account.'}</p>
    </div>
    {loading ? <p role="status" className="pr-panel flex items-center gap-2 p-4 text-sm text-[var(--pr-muted)]">
      <Loader2 aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />Loading providers&hellip;
    </p> : error ? <div className="pr-panel space-y-3 p-4">
      <p role="alert" className="text-sm text-red-200">{error}</p>
      <button type="button" className="pr-secondary min-h-11 px-4 py-2 text-sm font-medium" onClick={() => setReload(value => value + 1)}>Retry</button>
    </div> : <>
      {routes(false)}
      {settings.canManage && !local && <details className="pr-panel group/policy p-3 sm:p-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
          Workspace policy <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-royal-300 group-open/policy:rotate-180" />
        </summary>
        <div className="mt-2 space-y-5">
          <p className="text-sm leading-relaxed text-[var(--pr-muted)]">Apply a provider or turn a model off for everyone. Let people choose restores their saved routes. A personal Off still blocks new requests.</p>
          {routes(true)}
        </div>
      </details>}
      <p className="text-xs leading-relaxed text-[var(--pr-muted)]">Models default to fal.ai, except MAGI-2 on EvoLink. Muse Video 2 runs only on fal.ai. Seedance 2.5 Relaxed is available through EvoLink. YouTube lookup uses a separate YouTube Data API key.</p>
    </>}
  </section>;
}
