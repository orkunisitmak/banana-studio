import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import React, { useEffect, useState } from 'react';
import { ChevronDown, Cpu, Loader2 } from 'lucide-react';
import { GEMINI_NEON_MODEL, GEMINI_TEXT_MODEL, TEXT_MODEL_OPTIONS, type TextModelId } from '../types';
import { getTextFeatureSelection, getTextModel, getOpenAIReasoningEffort, getGeminiThinkingLevel, GEMINI_THINKING_LEVELS, TEXT_FEATURES, type GeminiThinkingLevel, type FeatureModels } from '../lib/prompts/textModels';
import { PROVIDER_LABELS, resolveProvider } from '../lib/providers';
import { useAvailability, useProviderPreferences } from './ProviderRoutingSettings';
import { DEFAULT_OPENAI_REASONING, isOpenAITextModel, OPENAI_REASONING_EFFORTS, type OpenAIReasoningEffort } from '../lib/prompts/openaiText';
import { DEFAULT_OPENROUTER_REASONING, OPENROUTER_TEXT_MODEL, OPENROUTER_REASONING_EFFORTS } from '../lib/prompts/openrouterText';
import { loadTextPreferences, saveTextPreferences, type SavedTextPreferences, type TextPreferenceScope } from '../services/textPreferencesService';

const FEATURE_LABELS = { enhance: 'Enhance image prompt', video_enhance: 'Enhance video prompt', brainstorm: 'Brainstorm', variation: 'Prompt variations' };
const choiceGrid = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-2.5';
const levelSelect = 'pr-field mt-2 block min-h-11 w-full min-w-0 max-w-full cursor-pointer px-3 py-2 text-base [color-scheme:dark] sm:text-sm';
const action = 'inline-flex min-h-11 min-w-0 items-center justify-center gap-2 px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50';

export const TextModelSettings: React.FC = () => {
  const [selectedModel, setSelectedModel] = useState(getTextModel);
  const [featureModels, setFeatureModels] = useState<FeatureModels>({});
  const local = isLocalWorkspace();
  const [routeReload, setRouteReload] = useState(0);
  const settings = useProviderPreferences(routeReload);
  const availability = useAvailability(routeReload);
  const loadingRoutes = settings.loading || availability.loading;
  const routeError = settings.error || availability.error;
  const modelOptions = TEXT_MODEL_OPTIONS.map(option => {
    const choice = settings.preferences[option.value];
    if (!loadingRoutes && !routeError && choice !== 'off') {
      try {
        const provider = resolveProvider(option.value, choice, availability.available);
        return { ...option, ready: true, off: false, provider: PROVIDER_LABELS[provider] };
      } catch { /* Keep unconfigured models visible but unavailable. */ }
    }
    return { ...option, ready: false, off: choice === 'off', provider: '' };
  });
  const selections = TEXT_FEATURES.map(feature => ({ feature, ...getTextFeatureSelection(feature, featureModels) }));
  const readyOption = (model: string) => modelOptions.find(option => option.value === model && option.ready);
  const canSave = !loadingRoutes && !routeError && !!readyOption(selectedModel)
    && selections.every(({ model }) => !model || readyOption(model));
  const usesSharedEffort = (model: TextModelId) => selectedModel === model
    || selections.some(selection => selection.model === model && !selection.fixedHigh);
  const usesOpus = usesSharedEffort(OPENROUTER_TEXT_MODEL);
  const gptModels = TEXT_MODEL_OPTIONS.filter(option => isOpenAITextModel(option.value) && usesSharedEffort(option.value));
  const usesGPT = gptModels.length > 0;
  const reasoningLabel = usesOpus ? (usesGPT ? 'GPT and Opus reasoning' : 'Opus 5.5 thinking')
    : gptModels.length === 1 ? `${gptModels[0].label} reasoning` : 'GPT reasoning';
  const [reasoningEffort, setReasoningEffort] = useState(getOpenAIReasoningEffort);
  const [thinkingLevel, setThinkingLevel] = useState(getGeminiThinkingLevel);
  const [saved, setSaved] = useState<SavedTextPreferences | null>(null);
  const [busy, setBusy] = useState<'loading' | TextPreferenceScope | null>('loading');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  const apply = (value: SavedTextPreferences) => {
    setSaved(value); setSelectedModel(value.model); setThinkingLevel(value.thinkingLevel); setReasoningEffort(value.reasoningEffort);
    setFeatureModels(value.featureModels ?? {});
  };
  useEffect(() => {
    let active = true;
    setBusy('loading'); setError('');
    loadTextPreferences().then(value => { if (active) apply(value); })
      .catch(error => { if (active) setError(error instanceof Error ? error.message : 'Unable to load settings.'); })
      .finally(() => { if (active) setBusy(null); });
    return () => { active = false; };
  }, [reload]);
  const save = async (scope: TextPreferenceScope) => {
    if (!saved || busy || !canSave || (scope === 'all' && (local || !saved.canSaveAll))) return;
    setBusy(scope); setError(''); setMessage('');
    try {
      apply(await saveTextPreferences(scope, { model: selectedModel, thinkingLevel, reasoningEffort, featureModels }));
      setMessage(local ? 'Saved on this computer. New requests will use these settings.' : scope === 'all' ? 'Saved for all users. New requests will use these settings.' : 'Saved for your account on all devices.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to save settings.'); }
    finally { setBusy(null); }
  };
  const changed = () => { setMessage(''); setError(''); };

  const loading = busy === 'loading' || loadingRoutes;
  const usesGemini = usesSharedEffort(GEMINI_TEXT_MODEL) || usesSharedEffort(GEMINI_NEON_MODEL);

  return (
    <fieldset className="mb-7 min-w-0 [overflow-wrap:anywhere]" disabled={!!busy || loadingRoutes} aria-busy={!!busy || loadingRoutes}>
      <legend className="pr-title mb-2 flex max-w-full items-center gap-2 text-lg">
        <Cpu className="size-5 shrink-0 text-royal-300" aria-hidden="true" />
        AI Text Model
      </legend>
      <p className="mb-4 text-sm leading-relaxed text-[var(--pr-muted)]">
        Choose a shared model or override it for individual tasks. Prompt Enhancer (image and video) and Brainstorm default to GPT-6.3 Astra with High reasoning. YouTube footage analysis always uses native Gemini Hydrogen.
      </p>
      {loading ? (
        <p role="status" className="pr-panel flex items-center gap-2 p-4 text-sm text-[var(--pr-muted)]">
          <Loader2 aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />Loading saved settings&hellip;
        </p>
      ) : !saved || routeError ? (
        <div className="pr-panel space-y-3 p-4">
          <p role="alert" className="text-sm text-red-200">{error || routeError}</p>
          <button type="button" onClick={() => {
            if (!saved) setReload(value => value + 1);
            if (routeError) setRouteReload(value => value + 1);
          }} className={`pr-secondary ${action}`}>Retry</button>
        </div>
      ) : <>
        <fieldset className="min-w-0">
          <legend className="pr-label mb-2">Shared model</legend>
          <div className={choiceGrid}>
            {modelOptions.filter(option => !option.off || option.value === selectedModel).map(option => {
              const selected = selectedModel === option.value;
              return (
                <label key={option.value} className={`flex min-w-0 items-start gap-2.5 rounded-2xl border p-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--pr-focus)] motion-safe:transition-colors ${
                  !option.ready
                    ? `cursor-not-allowed bg-[var(--pr-field)] ${selected ? 'border-amber-300/70' : 'border-[var(--pr-line)]'}`
                    : selected
                      ? 'cursor-pointer border-royal-300/70 bg-gradient-to-br from-royal-600/35 to-royal-900/30'
                      : 'cursor-pointer border-[var(--pr-line)] bg-royal-950/40 hover:border-royal-300/60 hover:bg-royal-800/20'
                }`}>
                  <input type="radio" name="text-model" value={option.value} disabled={!option.ready}
                    checked={selected} onChange={() => { setSelectedModel(option.value); changed(); }}
                    className="mt-0.5 size-4 shrink-0 accent-royal-300 [color-scheme:dark]" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{option.label}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                      {selected && <span className="pr-chip px-2 py-0.5 text-royal-200">Selected</span>}
                      {option.ready ? <span className="text-royal-300">{option.provider}</span>
                        : <span className="text-amber-200">{option.off ? 'Model turned off' : 'Provider unavailable'}</span>}
                    </span>
                    <span className="mt-2 block text-xs leading-relaxed text-[var(--pr-muted)]">{option.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <fieldset className="mt-5 min-w-0">
          <legend className="pr-label mb-2">Text model by feature</legend>
          <div className={choiceGrid}>
            {selections.map(({ feature, model, defaultModel, fixedHigh }) => {
              const selected = modelOptions.find(option => option.value === model);
              return (
                <label key={feature} className="flex min-w-0 flex-col justify-between text-sm font-medium">
                  {FEATURE_LABELS[feature]}
                  <span className="pr-field relative mt-2 flex min-h-11 items-center justify-between gap-2 px-3 py-2 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--pr-focus)]">
                    <span aria-hidden="true" className="min-w-0">
                      {selected?.label ?? 'Use default text model'}
                      {fixedHigh && <span className="block text-xs text-royal-300">High (default)</span>}
                      {selected && !selected.ready && <span className="block text-xs text-amber-200">{selected.off ? 'Model turned off' : 'Provider unavailable'}</span>}
                    </span>
                    <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-royal-300" />
                    <select aria-label={FEATURE_LABELS[feature]} value={model ?? ''}
                      className="absolute inset-0 h-full w-full min-w-0 cursor-pointer text-base opacity-0 [color-scheme:dark]"
                      onChange={event => {
                        const option = readyOption(event.target.value);
                        if (event.target.value && !option) return;
                        const next = { ...featureModels };
                        if (option && option.value !== defaultModel) next[feature] = option.value; else delete next[feature];
                        setFeatureModels(next); changed();
                      }}>
                      {!defaultModel && <option value="">Use default text model</option>}
                      {modelOptions.map(option => (!option.off || option.value === model) && (
                        <option key={option.value} value={option.value} disabled={!option.ready}>
                          {option.label}{option.value === defaultModel && ' · High (default)'}{option.off ? ' · Model turned off' : !option.ready && ' · Provider unavailable'}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className={`mt-5 ${choiceGrid}`}>
          {usesGemini && (
            <label className="block min-w-0 text-sm font-medium">
              Gemini thinking
              <select aria-label="Gemini thinking" value={thinkingLevel}
                onChange={event => { setThinkingLevel(event.target.value as GeminiThinkingLevel); changed(); }}
                className={levelSelect}>
                {GEMINI_THINKING_LEVELS.map(value => <option key={value} value={value}>{({ LOW: 'Low', MEDIUM: 'Medium · Default', HIGH: 'High' })[value]}</option>)}
              </select>
              <span className="mt-2 block text-xs font-normal leading-relaxed text-[var(--pr-muted)]">Higher thinking gives complex briefs more reasoning time.</span>
            </label>
          )}
          {(usesGPT || usesOpus) && (
            <label className="block min-w-0 text-sm font-medium">
              {reasoningLabel}
              <select aria-label={reasoningLabel} value={reasoningEffort}
                onChange={event => { setReasoningEffort(event.target.value as OpenAIReasoningEffort); changed(); }}
                className={levelSelect}>
                {(usesOpus ? OPENROUTER_REASONING_EFFORTS : OPENAI_REASONING_EFFORTS).map(value => <option key={value} value={value}>{({ low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' })[value]}{!(usesOpus && usesGPT) && value === (usesOpus ? DEFAULT_OPENROUTER_REASONING : DEFAULT_OPENAI_REASONING) ? ' · Default' : ''}</option>)}
              </select>
              <span className="mt-2 block text-xs font-normal leading-relaxed text-[var(--pr-muted)]">Lower levels respond faster. Prompt Enhancer (image and video) and Brainstorm always use High with GPT-6.3 Astra, regardless of this setting.</span>
            </label>
          )}
        </div>
        <div className="pr-panel mt-5 space-y-3 p-3 sm:p-4">
          <p className="text-sm text-[var(--pr-muted)]">{local ? 'Settings are saved on this computer.' : `Currently using ${saved.source === 'personal' ? 'your personal settings' : 'settings saved for all users'}.`}</p>
          {!canSave && <p role="status" className="text-sm text-amber-200">Choose enabled models with configured providers before saving.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!!busy || !canSave} onClick={() => void save('me')} className={`pr-primary grow ${action}`}>
              {busy === 'me' && <Loader2 aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />}{local ? 'Save on this computer' : 'Save for me'}
            </button>
            {!local && saved.canSaveAll && <button type="button" disabled={!!busy || !canSave} onClick={() => void save('all')} className={`pr-secondary grow ${action}`}>
              {busy === 'all' && <Loader2 aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />}Save for all
            </button>}
          </div>
          {!local && saved.canSaveAll && <p className="text-xs leading-relaxed text-[var(--pr-muted)]">Save for me affects only your account. Save for all replaces everyone’s current choices, including personal settings. A later personal save can override it.</p>}
          {message && <p role="status" className="text-sm text-green-200">{message}</p>}
          {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
        </div>
      </>}
    </fieldset>
  );
};
