import { isLocalWorkspace } from '../lib/config/runtimeConfig';
import React, { useEffect, useState } from 'react';
import { Cpu, Loader2 } from 'lucide-react';
import { GEMINI_NEON_MODEL, GEMINI_TEXT_MODEL, TEXT_MODEL_OPTIONS, type TextModelId } from '../types';
import { getTextFeatureSelection, getTextModel, getOpenAIReasoningEffort, getGeminiThinkingLevel, GEMINI_THINKING_LEVELS, TEXT_FEATURES, type GeminiThinkingLevel, type FeatureModels } from '../lib/prompts/textModels';
import { resolveProvider } from '../lib/providers';
import { useAvailability, useProviderPreferences } from './ProviderRoutingSettings';
import { DEFAULT_OPENAI_REASONING, isOpenAITextModel, OPENAI_REASONING_EFFORTS, type OpenAIReasoningEffort } from '../lib/prompts/openaiText';
import { DEFAULT_OPENROUTER_REASONING, OPENROUTER_TEXT_MODEL, OPENROUTER_REASONING_EFFORTS } from '../lib/prompts/openrouterText';
import { loadTextPreferences, saveTextPreferences, type SavedTextPreferences, type TextPreferenceScope } from '../services/textPreferencesService';
import { t, type TranslationKey } from '../lib/i18n/locale';

const FEATURE_LABELS: Record<string, TranslationKey> = {
  enhance: 'settings.textModel.feature.enhance',
  video_enhance: 'settings.textModel.feature.video_enhance',
  brainstorm: 'settings.textModel.feature.brainstorm',
  variation: 'settings.textModel.feature.variation',
};

export const TextModelSettings: React.FC = () => {
  const [selectedModel, setSelectedModel] = useState(getTextModel);
  const [featureModels, setFeatureModels] = useState<FeatureModels>({});
  const settings = useProviderPreferences();
  const availability = useAvailability();
  const modelOptions = TEXT_MODEL_OPTIONS.map(option => {
    const choice = settings.preferences[option.value];
    try {
      resolveProvider(option.value, choice, availability.available);
      return { ...option, ready: true, off: false };
    } catch { return { ...option, ready: false, off: choice === 'off' }; }
  });
  const selections = TEXT_FEATURES.map(feature => ({ feature, ...getTextFeatureSelection(feature, featureModels) }));
  const readyOption = (model: string) => modelOptions.find(option => option.value === model && option.ready);
  const canSave = !settings.loading && !settings.error && !availability.error && !!readyOption(selectedModel)
    && selections.every(({ model }) => !model || readyOption(model));
  const usesSharedEffort = (model: TextModelId) => selectedModel === model
    || selections.some(selection => selection.model === model && !selection.fixedHigh);
  const usesOpus = usesSharedEffort(OPENROUTER_TEXT_MODEL);
  const gptModels = TEXT_MODEL_OPTIONS.filter(option => isOpenAITextModel(option.value) && usesSharedEffort(option.value));
  const usesGPT = gptModels.length > 0;
  const reasoningLabel = usesOpus ? (usesGPT ? t('settings.textModel.gptAndOpus') : t('settings.textModel.opus'))
    : gptModels.length === 1 ? `${gptModels[0].label} ${t('settings.textModel.gptReasoning')}` : t('settings.textModel.gptReasoning');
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
      .catch(error => { if (active) setError(error instanceof Error ? error.message : t('settings.textModel.loadError')); })
      .finally(() => { if (active) setBusy(null); });
    return () => { active = false; };
  }, [reload]);
  const save = async (scope: TextPreferenceScope) => {
    if (!canSave) return;
    setBusy(scope); setError(''); setMessage('');
    try {
      apply(await saveTextPreferences(scope, { model: selectedModel, thinkingLevel, reasoningEffort, featureModels }));
      setMessage(isLocalWorkspace() ? t('settings.textModel.savedComputer') : scope === 'all' ? t('settings.textModel.savedAll') : t('settings.textModel.savedAccount'));
    } catch (error) { setError(error instanceof Error ? error.message : t('settings.textModel.saveError')); }
    finally { setBusy(null); }
  };
  const changed = () => { setMessage(''); setError(''); };

  return (
    <fieldset className="min-w-0 mb-6" disabled={!!busy} aria-busy={!!busy}>
      <legend className="flex items-center gap-2 mb-1 text-sm font-semibold text-white">
        <Cpu className="w-4 h-4 text-violet-400" aria-hidden="true" />
        {t('settings.textModel.title')}
      </legend>
      <p className="text-xs text-gray-500 mb-4">
        {t('settings.textModel.description')}
      </p>
      <div className="space-y-2">
        {modelOptions.filter(option => !option.off).map(option => (
          <label key={option.value} className={`flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors focus-within:ring-2 focus-within:ring-violet-400 ${
            selectedModel === option.value
              ? 'bg-violet-600/10 border-violet-500/50 text-white'
              : 'bg-gray-900/50 border-gray-800 text-gray-400 hover:border-gray-700 hover:text-gray-200'
          }`}>
            <input
              type="radio" name="text-model" value={option.value} disabled={!option.ready}
              checked={selectedModel === option.value}
              onChange={() => { setSelectedModel(option.value); changed(); }}
              className="mt-1 h-3.5 w-3.5 shrink-0 accent-violet-500"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="mt-1 block text-xs leading-relaxed text-gray-400">{option.description}{!option.ready && ` · ${t('settings.textModel.providerUnavailable')}`}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {selections.map(({ feature, model, defaultModel }) => (
          <label key={feature} className="block text-sm text-gray-300">{t(FEATURE_LABELS[feature] ?? 'settings.textModel.feature.enhance')}
            <select value={model ?? ''} className="mt-2 block w-full rounded-xl border border-gray-700 bg-gray-900 p-3 text-base text-white sm:text-sm"
              onChange={event => {
                const option = readyOption(event.target.value);
                if (event.target.value && !option) return;
                const next = { ...featureModels };
                if (option && option.value !== defaultModel) next[feature] = option.value; else delete next[feature];
                setFeatureModels(next); changed();
              }}>
              {!defaultModel && <option value="">{t('settings.textModel.useDefault')}</option>}
              {modelOptions.map(option => (!option.off || option.value === model) && (
                <option key={option.value} value={option.value} disabled={!option.ready}>
                  {option.label}{option.value === defaultModel && ` · ${t('settings.textModel.defaultHigh')}`}{option.off ? ` · ${t('settings.textModel.turnedOff')}` : !option.ready && ` · ${t('settings.textModel.providerUnavailable')}`}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {saved && !canSave && !settings.loading && <p role="status" className="mt-3 text-sm text-amber-300">{settings.error || availability.error || t('settings.textModel.pickEnabled')}</p>}
      {(usesSharedEffort(GEMINI_TEXT_MODEL) || usesSharedEffort(GEMINI_NEON_MODEL)) && (
        <label className="mt-4 block text-sm text-gray-300">
          {t('settings.textModel.thinking')}
          <select aria-label={t('settings.textModel.thinking')} value={thinkingLevel}
            onChange={event => { setThinkingLevel(event.target.value as GeminiThinkingLevel); changed(); }}
            className="mt-2 block w-full rounded-xl border border-gray-700 bg-gray-900 p-3 text-base sm:text-sm text-white outline-none focus:border-violet-400">
            {GEMINI_THINKING_LEVELS.map(value => <option key={value} value={value}>{({ LOW: 'Low', MEDIUM: 'Medium · Default', HIGH: 'High' })[value]}</option>)}
          </select>
          <span className="mt-2 block text-xs leading-relaxed text-gray-500">{t('settings.textModel.thinkingHelp')}</span>
        </label>
      )}
      {(usesGPT || usesOpus) && (
        <label className="mt-4 block text-sm text-gray-300">
          {reasoningLabel}
          <select aria-label={reasoningLabel} value={reasoningEffort}
            onChange={event => { setReasoningEffort(event.target.value as OpenAIReasoningEffort); changed(); }}
            className="mt-2 block w-full rounded-xl border border-gray-700 bg-gray-900 p-3 text-base sm:text-sm text-white outline-none focus:border-violet-400">
            {(usesOpus ? OPENROUTER_REASONING_EFFORTS : OPENAI_REASONING_EFFORTS).map(value => <option key={value} value={value}>{({ low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' })[value]}{!(usesOpus && usesGPT) && value === (usesOpus ? DEFAULT_OPENROUTER_REASONING : DEFAULT_OPENAI_REASONING) ? ' · Default' : ''}</option>)}
          </select>
          <span className="mt-2 block text-xs leading-relaxed text-gray-500">{t('settings.textModel.reasoningHelp')}</span>
        </label>
      )}
      {saved && <p className="mt-4 text-xs text-gray-400">{isLocalWorkspace() ? t('settings.textModel.savedHere') : saved.source === 'personal' ? t('settings.textModel.usingPersonal') : t('settings.textModel.usingAll')}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={!saved || !!busy || !canSave} onClick={() => void save('me')}
          className="flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
          {busy === 'me' && <Loader2 className="h-4 w-4 animate-spin" />}{isLocalWorkspace() ? t('settings.textModel.saveComputer') : t('settings.textModel.saveMe')}
        </button>
        {!isLocalWorkspace() && saved?.canSaveAll && <button type="button" disabled={!!busy || !canSave} onClick={() => void save('all')}
          className="flex items-center justify-center gap-2 rounded-xl border border-violet-400/40 px-4 py-2.5 text-sm font-semibold text-violet-200 hover:bg-violet-500/10 disabled:opacity-50">
          {busy === 'all' && <Loader2 className="h-4 w-4 animate-spin" />}{t('settings.textModel.saveAll')}
        </button>}
        {!saved && !busy && <button type="button" onClick={() => setReload(value => value + 1)} className="rounded-xl border border-gray-700 px-4 py-2.5 text-sm text-white">{t('common.retry')}</button>}
      </div>
      {!isLocalWorkspace() && saved?.canSaveAll && <p className="mt-2 text-xs leading-relaxed text-gray-500">{t('settings.textModel.saveAllHelp')}</p>}
      {busy === 'loading' && <p role="status" className="mt-3 text-sm text-gray-400">{t('settings.textModel.loading')}</p>}
      {message && <p role="status" className="mt-3 text-sm text-green-300">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
    </fieldset>
  );
};
