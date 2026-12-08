import React, { useCallback, useEffect, useState } from 'react';
import { Check, Download, HardDrive, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { ComfyRecommendation, LocalHardware, LocalRuntime, ModelFit, RatedComfyModel, RatedModel, Recommendation } from '../lib/localModels/catalog';

export const LOCAL_MODEL_EVENT = 'banana-local-model-changed';

interface InstalledModel { id: string; sizeGb: number | null; vision: boolean; missing?: boolean }
interface RuntimeStatus { label: string; running: boolean; models: InstalledModel[] }
interface LocalConfig { runtime: LocalRuntime; model: string; vision: boolean }
interface LocalSystem { hardware: LocalHardware; recommendation: Recommendation; runtimes: Record<LocalRuntime, RuntimeStatus>; config: LocalConfig | null; diskFreeGb: number | null }
interface PullState { model: string; percent: number | null; status: string }

interface ComfyStatus { running: boolean; origin: string | null; version: string; device: { name: string; vramGb: number } | null }
interface ComfyDownload { state: 'downloading' | 'done' | 'failed'; file: string; completed: number; total: number; error: string }
type ComfyEntry = RatedComfyModel & { installed: boolean };
interface ComfyState {
  comfy: ComfyStatus;
  recommendation: Omit<ComfyRecommendation, 'models'> & { models: ComfyEntry[] };
  config: { origin: string | null; image: string | null; video: string | null };
  downloads: Record<string, ComfyDownload>;
  diskFreeGb: number | null;
}

const FIT_LABELS: Record<ModelFit, string> = { recommended: 'Recommended for this computer', fast: 'Runs well', slow: 'Runs slowly', 'too-large': 'Too large for this computer' };
const FIT_STYLES: Record<ModelFit, string> = {
  recommended: 'border-green-400/40 bg-green-500/10 text-green-300', fast: 'border-sky-400/30 bg-sky-500/10 text-sky-300',
  slow: 'border-amber-400/30 bg-amber-500/10 text-amber-300', 'too-large': 'border-gray-700 bg-gray-800/60 text-gray-500',
};
const ACCELERATOR_LABELS = { gpu: 'Graphics card', unified: 'Apple Silicon GPU', cpu: 'Processor only' };
const PRIMARY = 'rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50';
const OUTLINE = 'flex items-center gap-1 rounded-lg border border-violet-400/40 px-3 py-1.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/10 disabled:opacity-50';
const round = (value: number) => Math.round(value * 10) / 10;
const comfyGb = (model: RatedComfyModel) => round(model.files.reduce((sum, file) => sum + file.gb, 0));

const readError = async (response: Response) => {
  try { return (await response.json())?.error || `Request failed (${response.status}).`; } catch { return `Request failed (${response.status}).`; }
};

const Badge = ({ fit }: { fit: ModelFit }) => <span className={`ml-2 inline-block rounded-full border px-2 py-0.5 text-[11px] font-normal ${FIT_STYLES[fit]}`}>{FIT_LABELS[fit]}</span>;
const InUse = () => <span className="flex items-center gap-1 text-xs text-violet-300"><Check className="h-3.5 w-3.5" />In use</span>;
const Progress = ({ percent, label }: { percent: number | null; label: string }) => (
  <div className="mt-2" role="status">
    <div className="h-1.5 overflow-hidden rounded-full bg-gray-800"><div className="h-full bg-violet-500 transition-all" style={{ width: `${Math.max(2, percent ?? 2)}%` }} /></div>
    <p className="mt-1 text-xs text-gray-400">{label}</p>
  </div>
);

/** Free local models: text through Ollama or LM Studio, images and video
 * through ComfyUI. Banana Studio reads this computer's hardware, suggests one
 * model per job, and downloads only what the person chooses. */
export function LocalModelsSettings() {
  const [system, setSystem] = useState<LocalSystem | null>(null);
  const [comfyState, setComfyState] = useState<ComfyState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [pull, setPull] = useState<PullState | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadComfy = useCallback(async () => {
    try {
      const response = await fetch('/api/local-comfy', { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(await readError(response));
      setComfyState(await response.json());
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'ComfyUI could not be checked.'); }
  }, []);
  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [response] = await Promise.all([fetch('/api/local-system', { cache: 'no-store', signal: AbortSignal.timeout(20_000) }), loadComfy()]);
      if (!response.ok) throw new Error(await readError(response));
      setSystem(await response.json());
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Local models could not be checked.'); }
    finally { setLoading(false); }
  }, [loadComfy]);
  useEffect(() => { void refresh(); }, [refresh]);

  const comfyDownloads: ComfyDownload[] = comfyState ? Object.values(comfyState.downloads) : [];
  const comfyDownloading = comfyDownloads.some(item => item.state === 'downloading');
  useEffect(() => {
    if (!comfyDownloading) return;
    const timer = setInterval(() => void loadComfy(), 1500);
    return () => clearInterval(timer);
  }, [comfyDownloading, loadComfy]);

  const chooseText = async (runtime: LocalRuntime, model: string) => {
    setBusy(`${runtime}:${model}`); setError(''); setMessage('');
    try {
      const response = await fetch('/api/local-config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runtime, model }) });
      if (!response.ok) throw new Error(await readError(response));
      const { config } = await response.json();
      setSystem(current => current && { ...current, config });
      setMessage(`${model} is ready. Choose “Local model” in AI Text Model to use it.`);
      window.dispatchEvent(new Event(LOCAL_MODEL_EVENT));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The model could not be selected.'); }
    finally { setBusy(''); }
  };

  const downloadText = async (model: string) => {
    setPull({ model, percent: null, status: 'Starting download…' }); setError(''); setMessage('');
    try {
      const response = await fetch('/api/local-pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) });
      if (!response.ok || !response.body) throw new Error(await readError(response));
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let buffer = '', done = false, finished = false;
      while (!done) {
        const chunk = await reader.read(); done = chunk.done;
        buffer += decoder.decode(chunk.value, { stream: !done });
        const lines = buffer.split('\n'); buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === 'error') throw new Error(event.error);
          if (event.type === 'done') finished = true;
          if (event.type === 'progress') setPull({ model, status: event.status, percent: event.total ? Math.round(event.completed / event.total * 100) : null });
        }
      }
      if (!finished) throw new Error('The download did not finish.');
      setPull(null);
      await refresh();
      await chooseText('ollama', model);
    } catch (failure) {
      setPull(null);
      setError(failure instanceof Error ? failure.message : 'The download failed.');
    }
  };

  const postComfy = async (body: Record<string, unknown>, key: string) => {
    setBusy(key); setError(''); setMessage('');
    try {
      const response = await fetch('/api/local-comfy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readError(response));
      if (body.action === 'select') window.dispatchEvent(new Event(LOCAL_MODEL_EVENT));
      await loadComfy();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The request failed.'); }
    finally { setBusy(''); }
  };

  const ollama = system?.runtimes.ollama, lmstudio = system?.runtimes.lmstudio;
  const usable = new Set(ollama?.models.filter(model => !model.missing).map(model => model.id));
  const catalogTags = new Set(system?.recommendation.models.map(model => model.tag));
  const extraModels: { runtime: LocalRuntime; model: InstalledModel }[] = [
    ...(ollama?.models.filter(model => !catalogTags.has(model.id)).map(model => ({ runtime: 'ollama' as const, model })) ?? []),
    ...(lmstudio?.models.map(model => ({ runtime: 'lmstudio' as const, model })) ?? []),
  ];
  const textActive = (runtime: LocalRuntime, model: string) => system?.config?.runtime === runtime && system.config.model === model;
  const budget = system?.recommendation.budget;
  const comfy = comfyState?.comfy;
  const comfyModels = comfyState?.recommendation.models ?? [];
  const locked = !!busy || !!pull;

  const textAction = (model: RatedModel) => {
    if (textActive('ollama', model.tag)) return <InUse />;
    if (usable.has(model.tag)) return <button type="button" onClick={() => void chooseText('ollama', model.tag)} disabled={locked} className={PRIMARY}>
      {busy === `ollama:${model.tag}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Use'}</button>;
    if (!ollama?.running || model.fit === 'too-large') return null;
    return <button type="button" onClick={() => void downloadText(model.tag)} disabled={locked} className={OUTLINE}><Download className="h-3.5 w-3.5" />Download {model.downloadGb} GB</button>;
  };
  const comfyAction = (model: ComfyEntry) => {
    const inUse = comfyState?.config[model.kind] === model.id, download = comfyState?.downloads[model.id];
    if (inUse) return <button type="button" onClick={() => void postComfy({ action: 'select', kind: model.kind, model: null }, `off:${model.id}`)} disabled={locked}
      className={OUTLINE}><Check className="h-3.5 w-3.5" />In use · Stop using</button>;
    if (model.installed) return <button type="button" onClick={() => void postComfy({ action: 'select', kind: model.kind, model: model.id }, `use:${model.id}`)} disabled={locked}
      className={PRIMARY}>{busy === `use:${model.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Use'}</button>;
    if (!comfy?.running || model.fit === 'too-large' || download?.state === 'downloading') return null;
    return <button type="button" onClick={() => void postComfy({ action: 'download', model: model.id }, `dl:${model.id}`)} disabled={locked || comfyDownloading}
      className={OUTLINE}><Download className="h-3.5 w-3.5" />Download {comfyGb(model)} GB</button>;
  };
  const comfyProgress = (model: ComfyEntry) => {
    const download = comfyState?.downloads[model.id];
    if (download?.state === 'downloading') return <Progress percent={Math.round(download.completed / download.total * 100)}
      label={`${download.file} · ${(download.completed / 1024 ** 3).toFixed(1)} / ${(download.total / 1024 ** 3).toFixed(1)} GB`} />;
    if (download?.state === 'failed') return <p role="alert" className="mt-2 text-xs text-red-300">{download.error}</p>;
    return null;
  };
  const textProgress = (tag: string) => pull?.model === tag
    ? <Progress percent={pull.percent} label={`${pull.status}${pull.percent != null ? ` · ${pull.percent}%` : ''}`} /> : null;

  // One suggestion per job. Only what is still missing counts toward the total.
  const suggestedText = system?.recommendation.models.find(model => model.tag === system.recommendation.recommended);
  const suggestedImage = comfyModels.find(model => model.id === comfyState?.recommendation.image);
  const suggestedVideo = comfyModels.find(model => model.id === comfyState?.recommendation.video);
  const textReady = !!suggestedText && usable.has(suggestedText.tag);
  const missingTextGb = suggestedText && !textReady ? suggestedText.downloadGb : 0;
  const missingComfyGb = [suggestedImage, suggestedVideo].reduce((sum, model) => sum + (model && !model.installed ? comfyGb(model) : 0), 0);
  const freeGb = [system?.diskFreeGb, comfyState?.diskFreeGb].filter((value): value is number => typeof value === 'number');
  const tightSpace = freeGb.length > 0 && Math.min(...freeGb) < missingTextGb + missingComfyGb + 10;

  return (
    <fieldset className="min-w-0 mb-6" aria-busy={loading || locked}>
      <legend className="flex items-center gap-2 mb-1 text-sm font-semibold text-white">
        <HardDrive className="w-4 h-4 text-violet-400" aria-hidden="true" />
        Local models
      </legend>
      <p className="text-xs text-gray-500 mb-4">
        Free models that run on this computer. Banana Studio reads your hardware, suggests what will run well, and downloads only what you choose. Prompts, references and results stay on this computer.
      </p>

      {loading && !system && <p role="status" className="flex items-center gap-2 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Checking this computer…</p>}

      {system && budget && <>
        <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-4 text-sm">
          <p className="text-gray-200">{budget.summary}</p>
          <p className="mt-1 text-xs text-gray-400">
            Runs on: {ACCELERATOR_LABELS[budget.accelerator]} · about {budget.fastGb} GB for models at full speed
            {budget.maxGb > budget.fastGb ? `, up to ${budget.maxGb} GB more slowly` : ''}.
          </p>
        </div>

        <section aria-labelledby="local-suggested" className="mt-3 rounded-xl border border-violet-500/30 bg-violet-600/[0.06] p-4">
          <h3 id="local-suggested" className="flex items-center gap-2 text-sm font-semibold text-white"><Sparkles className="h-4 w-4 text-violet-300" aria-hidden="true" />Suggested for this computer</h3>
          <p className="mt-1 text-xs text-gray-400">One model per job is enough. Download only the jobs you want to run for free.</p>
          <ul className="mt-3 space-y-3">
            {suggestedText && <li>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wide text-gray-500">Prompts and Brainstorm</p>
                  <p className="text-sm font-medium text-white">{suggestedText.label} <span className="text-xs font-normal text-gray-400">· {suggestedText.downloadGb} GB</span></p>
                  <p className="text-xs text-gray-400">{suggestedText.description}</p>
                </div>
                {ollama?.running ? textAction(suggestedText) : <span className="text-xs text-amber-300">Needs Ollama</span>}
              </div>
              {textProgress(suggestedText.tag)}
            </li>}
            {([['Images and area edits', suggestedImage, false], ['Short video clips', suggestedVideo, true]] as const).map(([job, model, optional]) => model && <li key={model.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wide text-gray-500">{job}{optional ? ' · optional' : ''}</p>
                  <p className="text-sm font-medium text-white">{model.label} <span className="text-xs font-normal text-gray-400">· {comfyGb(model)} GB</span></p>
                  <p className="text-xs text-gray-400">{model.description}</p>
                </div>
                {comfy?.running ? comfyAction(model) : <span className="text-xs text-amber-300">Needs ComfyUI</span>}
              </div>
              {comfyProgress(model)}
            </li>)}
          </ul>
          <p className={`mt-3 text-xs ${tightSpace ? 'text-amber-300' : 'text-gray-400'}`}>
            {missingTextGb + missingComfyGb > 0 ? `Still to download for everything: ${round(missingTextGb + missingComfyGb)} GB` : 'Everything suggested is installed.'}
            {freeGb.length > 0 ? ` · ${Math.min(...freeGb)} GB free on disk` : ''}
            {tightSpace ? '. Free some space first or skip video.' : ''}
          </p>
        </section>

        <h3 className="mt-6 text-sm font-semibold text-white">Text · Ollama or LM Studio</h3>
        <p className="mt-1 text-xs text-gray-400">
          Ollama: {ollama?.running ? <span className="text-green-300">running</span> : <span className="text-amber-300">not running</span>}
          {' · '}LM Studio: {lmstudio?.running ? <span className="text-green-300">running</span> : <span className="text-gray-500">not running</span>}
        </p>
        {!ollama?.running && !lmstudio?.running && <p className="mt-2 text-xs leading-relaxed text-amber-200">
          Install the free Ollama app from ollama.com/download (or LM Studio from lmstudio.ai), start it, then press Check again. Models then download from this list.
        </p>}
        <details className="mt-2 group">
          <summary className="cursor-pointer text-xs text-violet-300 hover:text-violet-200">Compare all {system.recommendation.models.length} text models</summary>
          <ul className="mt-2 space-y-2">
            {system.recommendation.models.map(model => (
              <li key={model.tag} className={`rounded-xl border p-3 ${textActive('ollama', model.tag) ? 'border-violet-500/50 bg-violet-600/10' : 'border-gray-800 bg-gray-900/40'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">{model.label}<Badge fit={model.fit} /></p>
                    <p className="mt-1 text-xs text-gray-400">{model.description}</p>
                    <p className="mt-1 text-xs text-gray-500">
                      {model.downloadGb} GB download · needs about {model.memoryGb} GB · {model.vision ? 'reads reference images' : 'text only'}
                      {lmstudio?.running && !ollama?.running ? ` · in LM Studio search “${model.search}”` : ''}
                    </p>
                  </div>
                  {textAction(model)}
                </div>
                {textProgress(model.tag)}
              </li>
            ))}
          </ul>
        </details>

        {extraModels.length > 0 && <div className="mt-3">
          <p className="mb-2 text-xs font-semibold text-gray-300">Other installed models</p>
          <ul className="space-y-2">
            {extraModels.map(({ runtime, model }) => (
              <li key={`${runtime}:${model.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-800 bg-gray-900/40 p-3">
                <span className="min-w-0 break-all text-sm text-gray-200">{model.id}
                  <span className="ml-2 text-xs text-gray-500">{system.runtimes[runtime].label}{model.sizeGb ? ` · ${model.sizeGb} GB` : ''}{model.vision ? ' · reads images' : ''}</span>
                </span>
                {model.missing ? <span className="text-xs text-amber-300">Files missing · run “ollama pull {model.id}” again</span>
                  : textActive(runtime, model.id) ? <InUse />
                  : <button type="button" onClick={() => void chooseText(runtime, model.id)} disabled={locked} className="rounded-lg border border-gray-700 px-3 py-1.5 text-xs text-white hover:border-violet-400 disabled:opacity-50">Use</button>}
              </li>
            ))}
          </ul>
        </div>}
      </>}

      {comfyState && <div className="mt-6">
        <h3 className="text-sm font-semibold text-white">Images and video · ComfyUI</h3>
        <p className="mt-1 text-xs text-gray-400">
          ComfyUI: {comfy?.running ? <span className="text-green-300">running{comfy.version ? ` · v${comfy.version}` : ''}{comfy.device?.name ? ` · ${comfy.device.name}` : ''}</span> : <span className="text-amber-300">not running</span>}
        </p>
        {!comfy?.running && <p className="mt-2 text-xs leading-relaxed text-amber-200">
          Install the free ComfyUI Desktop app from comfy.org/download (or run ComfyUI on port 8188), start it, then press Check again. Banana Studio downloads the model files into ComfyUI's folders for you.
        </p>}
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-violet-300 hover:text-violet-200">Compare all {comfyModels.length} image and video models</summary>
          <ul className="mt-2 space-y-2">
            {comfyModels.map(model => (
              <li key={model.id} className={`rounded-xl border p-3 ${comfyState.config[model.kind] === model.id ? 'border-violet-500/50 bg-violet-600/10' : 'border-gray-800 bg-gray-900/40'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">{model.label}
                      <span className="ml-2 text-[11px] font-normal uppercase text-gray-500">{model.kind}</span><Badge fit={model.fit} />
                    </p>
                    <p className="mt-1 text-xs text-gray-400">{model.description}</p>
                    <p className="mt-1 text-xs text-gray-500">{comfyGb(model)} GB download · best with {model.memoryGb} GB graphics memory · {model.license}</p>
                  </div>
                  {comfyAction(model)}
                </div>
                {comfyProgress(model)}
              </li>
            ))}
          </ul>
        </details>
        {(comfyState.config.image || comfyState.config.video) && <p className="mt-3 text-xs text-gray-400">
          Choose “Local image (ComfyUI)” or “Local video (ComfyUI)” in the model menu to generate.
        </p>}
      </div>}

      <button type="button" onClick={() => void refresh()} disabled={loading}
        className="mt-4 flex items-center gap-2 rounded-xl border border-gray-700 px-4 py-2.5 text-sm text-white hover:border-gray-500 disabled:opacity-50">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Check again
      </button>
      {message && <p role="status" className="mt-3 text-sm text-green-300">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
    </fieldset>
  );
}
