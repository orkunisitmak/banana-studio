import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleCheck, Clapperboard, Cpu, Download, ExternalLink, FolderOpen, HardDrive, ImageIcon, Loader2, MessageSquareText, Play, RefreshCw, Sparkles, Square, Trash2, Wand2 } from 'lucide-react';
import { notifyLocal, pokeLocalActivity, postRuntime, useLocalActivity, type LocalRuntime as EngineState, type RuntimeId } from '../lib/localModels/localActivity';
import { DownloadProgress, LOCAL_DOWNLOAD_EVENT, postDownloads, useDownloadFinished, useLocalDownloads, type LocalDownload } from './LocalDownloads';
import type { ComfyRecommendation, LocalHardware, LocalRuntime, ModelFit, RatedComfyModel, RatedModel, Recommendation } from '../lib/localModels/catalog';
import type { DiffusionProfile } from '../lib/localModels/profiles';
import { LocalModelHub } from './LocalModelHub';

export const LOCAL_MODEL_EVENT = 'banana-local-model-changed';

interface InstalledModel { id: string; sizeGb: number | null; vision: boolean; missing?: boolean; alwaysThinks?: boolean; instead?: string | null }
interface RuntimeStatus { label: string; running: boolean; models: InstalledModel[] }
interface LocalConfig { runtime: LocalRuntime; model: string; vision: boolean }
interface LocalSystem { hardware: LocalHardware; recommendation: Recommendation; runtimes: Record<LocalRuntime, RuntimeStatus>; config: LocalConfig | null; diskFreeGb: number | null }

interface ComfyStatus { running: boolean; origin: string | null; version: string; device: { name: string; vramGb: number } | null }
type ComfyEntry = RatedComfyModel & { installed: boolean };
/** An image model installed from Hugging Face, with the profile read from its card. */
interface CustomEntry { id: string; kind: 'image'; repo: string; filename: string; label: string; gb: number | null; license: string; profile: DiffusionProfile; summary: string; installed: boolean; fit: ModelFit }
interface ComfyState {
  comfy: ComfyStatus;
  recommendation: Omit<ComfyRecommendation, 'models'> & { models: ComfyEntry[] };
  custom: CustomEntry[];
  config: { origin: string | null; image: string | null; video: string | null };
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
const ENGINE_STATUS: Record<EngineState['status'], [string, string]> = {
  running: ['Running', 'bg-green-500/15 text-green-300 border-green-400/30'], starting: ['Starting…', 'bg-violet-500/15 text-violet-200 border-violet-400/30'],
  installing: ['Installing…', 'bg-violet-500/15 text-violet-200 border-violet-400/30'], stopped: ['Stopped', 'bg-gray-800 text-gray-300 border-gray-700'],
  'not-installed': ['Not installed', 'bg-gray-800 text-gray-400 border-gray-700'], failed: ['Needs attention', 'bg-red-500/15 text-red-300 border-red-400/30'],
};
const ENGINE_SOURCE = { managed: 'installed by Banana Studio', system: 'installed app', desktop: 'ComfyUI Desktop app', folder: 'found on this computer' };
const ENGINE_ROLE: Record<RuntimeId, { title: string; text: string; icon: typeof Cpu }> = {
  ollama: { title: 'Text engine', text: 'Runs Enhance, Brainstorm and Variation.', icon: MessageSquareText },
  comfyui: { title: 'Image and video engine', text: 'Runs local images, area edits and video.', icon: ImageIcon },
};
const SectionTitle = ({ index, title, text, aside }: { index: number; title: string; text: string; aside?: React.ReactNode }) => (
  <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-300/80">Step {index}</p>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="mt-0.5 text-xs text-gray-400">{text}</p>
    </div>
    {aside}
  </div>
);
const BIG = 'flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold disabled:opacity-50';
const OFF_KEY = 'banana-local-off-';
const turnedOff = (kind: string) => { try { return localStorage.getItem(`${OFF_KEY}${kind}`) === '1'; } catch { return false; } };
const CARD = 'flex flex-col rounded-2xl border bg-[#0f141b] p-4 transition-colors';
const DELETE = 'flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50';

/** Free local models: text through Ollama or LM Studio, images and video
 * through ComfyUI. Banana Studio reads this computer's hardware, suggests one
 * model per job, and downloads only what the person chooses. */
export function LocalModelsSettings() {
  const [system, setSystem] = useState<LocalSystem | null>(null);
  const [comfyState, setComfyState] = useState<ComfyState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const { downloads } = useLocalDownloads();
  const { runtimes, platform } = useLocalActivity();
  const [folder, setFolder] = useState('');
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

  const job = (type: LocalDownload['type'], id: string) => downloads.find(item => item.key === `${type}:${id}`);
  const downloading = (type: LocalDownload['type']) => downloads.some(item => item.type === type && item.state === 'downloading');
  // A finished download is installed, and the first one of its kind is already selected.
  useDownloadFinished(downloads, finished => {
    if (finished.state !== 'done') return;
    void refresh();
    window.dispatchEvent(new Event(LOCAL_MODEL_EVENT));
  });
  // When an engine comes up, its models can be listed and chosen.
  const ollamaStatus = runtimes?.ollama.status, comfyStatus = runtimes?.comfyui.status;
  useEffect(() => { if (ollamaStatus === 'running' || comfyStatus === 'running') void refresh(); }, [ollamaStatus, comfyStatus, refresh]);

  const engineAction = async (runtime: RuntimeId, action: string, value?: unknown) => {
    setBusy(`${action}:${runtime}`); setError(''); setMessage('');
    try {
      await postRuntime({ action, runtime, value });
      if (action === 'folder') { setFolder(''); notifyLocal({ type: 'success', title: value ? 'ComfyUI folder saved' : 'ComfyUI folder removed', message: value ? 'Press Start to run it.' : undefined }); }
      if (action === 'start') notifyLocal({ type: 'info', title: `Starting ${runtime === 'ollama' ? 'Ollama' : 'ComfyUI'}…`, message: runtime === 'comfyui' ? 'The first start can take a few minutes.' : undefined });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The request failed.'); }
    finally { setBusy(''); }
  };

  const chooseText = async (runtime: LocalRuntime, model: string) => {
    setBusy(`${runtime}:${model}`); setError(''); setMessage('');
    try {
      const response = await fetch('/api/local-config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runtime, model }) });
      if (!response.ok) throw new Error(await readError(response));
      const { config } = await response.json();
      setSystem(current => current && { ...current, config });
      setMessage(`${model} is ready. Enhance, Brainstorm and Variation use it when no paid key is set.`);
      notifyLocal({ type: 'success', title: `${model} selected`, message: 'Enhance, Brainstorm and Variation now run on this computer.' });
      window.dispatchEvent(new Event(LOCAL_MODEL_EVENT));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The model could not be selected.'); }
    finally { setBusy(''); }
  };

  const downloadText = async (model: string) => {
    setBusy(`pull:${model}`); setError(''); setMessage('');
    try {
      const response = await fetch('/api/local-pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) });
      if (!response.ok) throw new Error(await readError(response));
      window.dispatchEvent(new Event(LOCAL_DOWNLOAD_EVENT));
      setMessage('The download continues in the background. You can close this window; progress shows in the top bar.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The download could not start.'); }
    finally { setBusy(''); }
  };

  const removeModel = async (type: 'text' | 'comfy', model: string, label: string, sizeGb: number | null) => {
    if (!window.confirm(`Delete ${label}${sizeGb ? ` (${sizeGb} GB)` : ''} from this computer? You can download it again later.`)) return;
    setBusy(`delete:${model}`); setError(''); setMessage('');
    try {
      await postDownloads({ action: 'delete', type, model });
      setMessage(`${label} was deleted.`);
      notifyLocal({ type: 'info', title: `${label} deleted`, message: sizeGb ? `${sizeGb} GB freed.` : undefined });
      window.dispatchEvent(new Event(LOCAL_MODEL_EVENT));
      await refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The model could not be deleted.'); }
    finally { setBusy(''); }
  };

  const postComfy = async (body: Record<string, unknown>, key: string) => {
    setBusy(key); setError(''); setMessage('');
    try {
      const response = await fetch('/api/local-comfy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(await readError(response));
      if (body.action === 'select') {
        // Remember an explicit "Stop using" so the panel does not pick the model again.
        try { if (body.model) localStorage.removeItem(`${OFF_KEY}${body.kind}`); else localStorage.setItem(`${OFF_KEY}${body.kind}`, '1'); } catch { /* Storage unavailable. */ }
        window.dispatchEvent(new Event(LOCAL_MODEL_EVENT));
        const name = comfyState?.recommendation.models.find(model => model.id === body.model)?.label ?? comfyState?.custom.find(model => model.id === body.model)?.label;
        notifyLocal(body.model ? { type: 'success', title: `${name ?? 'Model'} selected`, message: `Choose “Local ${body.kind} (ComfyUI)” in the model menu.` } : { type: 'info', title: `Local ${body.kind} model turned off` });
      }
      if (body.action === 'download') {
        window.dispatchEvent(new Event(LOCAL_DOWNLOAD_EVENT));
        setMessage('The download continues in the background. You can close this window; progress shows in the top bar.');
      }
      await loadComfy();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The request failed.'); }
    finally { setBusy(''); }
  };
  // The hub hands over models it installed or the user picked there.
  const pickHubText = (model: string) => chooseText('ollama', model);
  const pickHubImage = (model: string) => postComfy({ action: 'select', kind: 'image', model }, `use:${model}`);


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
  const locked = !!busy;

  const textDelete = (id: string, label: string, sizeGb: number | null) => ollama?.models.some(model => model.id === id)
    ? <button type="button" onClick={() => void removeModel('text', id, label, sizeGb)} disabled={locked} title={`Delete ${label}`} aria-label={`Delete ${label}`} className={DELETE}>
      {busy === `delete:${id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}</button> : null;
  const textAction = (model: RatedModel) => {
    if (job('text', model.tag)?.state === 'downloading') return null;
    const remove = textDelete(model.tag, model.label, model.downloadGb);
    if (textActive('ollama', model.tag)) return <span className="flex items-center gap-1"><InUse />{remove}</span>;
    if (usable.has(model.tag)) return <span className="flex items-center gap-1"><button type="button" onClick={() => void chooseText('ollama', model.tag)} disabled={locked} className={PRIMARY}>
      {busy === `ollama:${model.tag}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Use'}</button>{remove}</span>;
    if (!ollama?.running || model.fit === 'too-large') return remove;
    return <span className="flex items-center gap-1"><button type="button" onClick={() => void downloadText(model.tag)} disabled={locked || downloading('text')} className={OUTLINE}>
      <Download className="h-3.5 w-3.5" />{ollama.models.some(item => item.id === model.tag) ? 'Repair' : `Download ${model.downloadGb} GB`}</button>{remove}</span>;
  };
  const comfyAction = (model: ComfyEntry) => {
    const inUse = comfyState?.config[model.kind] === model.id;
    if (job('comfy', model.id)?.state === 'downloading') return null;
    const remove = model.installed ? <button type="button" onClick={() => void removeModel('comfy', model.id, model.label, comfyGb(model))} disabled={locked}
      title={`Delete ${model.label}`} aria-label={`Delete ${model.label}`} className={DELETE}>
      {busy === `delete:${model.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}</button> : null;
    if (inUse) return <span className="flex items-center gap-1"><button type="button" onClick={() => void postComfy({ action: 'select', kind: model.kind, model: null }, `off:${model.id}`)} disabled={locked}
      className={OUTLINE}><Check className="h-3.5 w-3.5" />In use · Stop using</button>{remove}</span>;
    if (model.installed) return <span className="flex items-center gap-1"><button type="button" onClick={() => void postComfy({ action: 'select', kind: model.kind, model: model.id }, `use:${model.id}`)} disabled={locked}
      className={PRIMARY}>{busy === `use:${model.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Use'}</button>{remove}</span>;
    if (!comfy?.running || model.fit === 'too-large') return null;
    return <button type="button" onClick={() => void postComfy({ action: 'download', model: model.id }, `dl:${model.id}`)} disabled={locked || downloading('comfy')}
      className={OUTLINE}><Download className="h-3.5 w-3.5" />Download {comfyGb(model)} GB</button>;
  };
  const comfyProgress = (model: { id: string }) => {
    const download = job('comfy', model.id);
    return download && !(download.state === 'done') ? <DownloadProgress job={download} /> : null;
  };
  const reprofile = async (model: CustomEntry) => {
    setBusy(`card:${model.id}`); setError(''); setMessage('');
    try {
      const response = await fetch('/api/local-hub', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reprofile', model: model.id }) });
      if (!response.ok) throw new Error(await readError(response));
      notifyLocal({ type: 'success', title: `${model.label}: model card read`, message: 'Prompts now follow its recommended style and settings.' });
      window.dispatchEvent(new Event(LOCAL_MODEL_EVENT));
      await loadComfy();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The model card could not be read.'); }
    finally { setBusy(''); }
  };
  const customAction = (model: CustomEntry) => {
    if (job('comfy', model.id)?.state === 'downloading') return null;
    const inUse = comfyState?.config.image === model.id;
    const remove = <button type="button" onClick={() => void removeModel('comfy', model.id, model.label, model.gb)} disabled={locked}
      title={`Delete ${model.label}`} aria-label={`Delete ${model.label}`} className={DELETE}>
      {busy === `delete:${model.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}</button>;
    if (inUse) return <span className="flex items-center gap-1"><button type="button" onClick={() => void postComfy({ action: 'select', kind: 'image', model: null }, `off:${model.id}`)} disabled={locked}
      className={OUTLINE}><Check className="h-3.5 w-3.5" />In use · Stop using</button>{remove}</span>;
    if (model.installed) return <span className="flex items-center gap-1"><button type="button" onClick={() => void postComfy({ action: 'select', kind: 'image', model: model.id }, `use:${model.id}`)} disabled={locked}
      className={PRIMARY}>{busy === `use:${model.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Use'}</button>{remove}</span>;
    return comfy?.running ? <span className="flex items-center gap-1"><span className="text-xs text-amber-300">File missing</span>{remove}</span> : null;
  };
  const profileLine = (model: CustomEntry) => <p className="mt-1 text-xs text-gray-500">{model.summary}
    {' · '}{model.profile.source === 'card' ? <span className="text-green-300/80">settings read from the model card</span>
      : <><span className="text-amber-300/80">default settings</span>{system?.config && <button type="button" onClick={() => void reprofile(model)} disabled={locked}
        className="ml-2 text-violet-300 hover:text-violet-200 disabled:opacity-50">{busy === `card:${model.id}` ? 'Reading…' : 'Read model card'}</button>}</>}</p>;
  const textProgress = (tag: string) => {
    const download = job('text', tag);
    return download && download.state !== 'done' ? <DownloadProgress job={download} /> : null;
  };

  // One suggestion per job. Only what is still missing counts toward the total.
  const suggestedText = system?.recommendation.models.find(model => model.tag === system.recommendation.recommended);
  const suggestedImage = comfyModels.find(model => model.id === comfyState?.recommendation.image);
  const suggestedVideo = comfyModels.find(model => model.id === comfyState?.recommendation.video);
  const activeCustom = comfyState?.custom.find(model => model.id === comfyState.config.image);
  // A text model chosen outside the suggestion (for example from Hugging Face) is shown as the one in use.
  const otherText = system?.config && system.config.model !== suggestedText?.tag ? system.config : null;
  const textReady = !!suggestedText && usable.has(suggestedText.tag);
  const missingTextGb = suggestedText && !textReady ? suggestedText.downloadGb : 0;
  const missingComfyGb = [suggestedImage, suggestedVideo].reduce((sum, model) => sum + (model && !model.installed ? comfyGb(model) : 0), 0);
  const freeGb = [system?.diskFreeGb, comfyState?.diskFreeGb].filter((value): value is number => typeof value === 'number');
  const tightSpace = freeGb.length > 0 && Math.min(...freeGb) < missingTextGb + missingComfyGb + 10;

  const engineCard = (runtime: EngineState) => {
    const role = ENGINE_ROLE[runtime.id], Icon = role.icon, [statusLabel, statusStyle] = ENGINE_STATUS[runtime.status];
    const install = job('runtime', runtime.id);
    const pending = (action: string) => busy === `${action}:${runtime.id}`;
    const border = runtime.status === 'running' ? 'border-green-500/30' : runtime.status === 'failed' ? 'border-red-500/40' : runtime.status === 'starting' || runtime.status === 'installing' ? 'border-violet-500/40' : 'border-white/[0.08]';
    return <li key={runtime.id} className={`${CARD} ${border}`}>
      <div className="flex items-start justify-between gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${runtime.status === 'running' ? 'bg-green-500/15 text-green-300' : 'bg-violet-500/15 text-violet-200'}`}><Icon className="h-5 w-5" aria-hidden="true" /></span>
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${statusStyle}`}>
          {(runtime.status === 'starting' || runtime.status === 'installing') ? <Loader2 className="h-3 w-3 animate-spin" /> : <span className={`h-1.5 w-1.5 rounded-full ${runtime.status === 'running' ? 'bg-green-400' : runtime.status === 'failed' ? 'bg-red-400' : 'bg-gray-500'}`} />}
          {statusLabel}</span>
      </div>
      <p className="mt-3 text-sm font-semibold text-white">{role.title}</p>
      <p className="text-xs text-gray-500">{runtime.label}{runtime.source ? ` · ${runtime.external ? 'started outside Banana Studio' : ENGINE_SOURCE[runtime.source]}` : ''}</p>
      <p className="mt-2 text-xs leading-relaxed text-gray-400">{role.text}</p>
      {runtime.folder && <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-gray-500" title={runtime.folder}><FolderOpen className="h-3 w-3 shrink-0" />{runtime.folder}</p>}
      {runtime.status === 'starting' && runtime.id === 'comfyui' && <p className="mt-2 text-xs text-violet-200/80">The first start can take a few minutes while it loads.</p>}
      {runtime.status === 'not-installed' && <p className="mt-2 text-xs text-gray-500">{runtime.canInstall
        ? `Downloads the official ${runtime.label} release (${runtime.installGb} GB) into Banana Studio's own folder. Nothing else on this computer changes.`
        : runtime.id === 'comfyui' ? 'Automatic install needs Windows with an NVIDIA graphics card. Install the free ComfyUI Desktop app, then press Check again; Banana Studio starts it for you.' : 'Install the free app, then press Check again.'}</p>}
      {runtime.status === 'failed' && runtime.error && <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-2 text-[11px] leading-relaxed text-red-200">{runtime.error}</pre>}
      {install && install.state !== 'done' && <DownloadProgress job={install} />}
      <div className="mt-auto pt-4">
        {runtime.status === 'not-installed' && (runtime.canInstall
          ? <button type="button" onClick={() => void engineAction(runtime.id, 'install')} disabled={locked} className={`${BIG} bg-violet-600 text-white hover:bg-violet-500`}>
            {pending('install') ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Download className="h-4 w-4" />Install {runtime.label}</>}</button>
          : <a href={runtime.downloadPage} target="_blank" rel="noreferrer" className={`${BIG} border border-violet-400/40 text-violet-100 hover:bg-violet-500/10`}><ExternalLink className="h-4 w-4" />Get {runtime.label}</a>)}
        {(runtime.status === 'stopped' || runtime.status === 'failed') && <button type="button" onClick={() => void engineAction(runtime.id, 'start')} disabled={locked} className={`${BIG} bg-violet-600 text-white hover:bg-violet-500`}>
          {pending('start') ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Play className="h-4 w-4" />{runtime.status === 'failed' ? 'Try again' : 'Start'}</>}</button>}
        {runtime.status === 'running' && (runtime.managedByApp
          ? <button type="button" onClick={() => void engineAction(runtime.id, 'stop')} disabled={locked} className={`${BIG} border border-white/10 text-gray-200 hover:bg-white/5`}><Square className="h-3.5 w-3.5" />Stop</button>
          : <p className={`${BIG} cursor-default bg-green-500/10 text-green-300`}><CircleCheck className="h-4 w-4" />Ready</p>)}
        {(runtime.status === 'starting' || runtime.status === 'installing') && <p className={`${BIG} cursor-default bg-violet-500/10 text-violet-200`}><Loader2 className="h-4 w-4 animate-spin" />{runtime.status === 'starting' ? 'Starting…' : 'Installing…'}</p>}
        {runtime.source && <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-xs text-gray-400">
          <input type="checkbox" checked={runtime.autoStart} disabled={locked} onChange={event => void engineAction(runtime.id, 'autostart', event.target.checked)} className="accent-violet-500" />
          Start with Banana Studio</label>}
        {runtime.id === 'comfyui' && platform === 'win32' && runtime.status !== 'installing' && runtime.status !== 'running' && <details className="mt-2">
          <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-300">Already have ComfyUI portable?</summary>
          {runtime.folder ? <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-400">Using your folder.
            <button type="button" onClick={() => void engineAction('comfyui', 'folder', null)} disabled={locked} className="text-violet-300 hover:text-violet-200">Stop using it</button></p>
            : <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); if (folder.trim()) void engineAction('comfyui', 'folder', folder.trim()); }}>
              <input value={folder} onChange={event => setFolder(event.target.value)} placeholder="C:\ComfyUI_windows_portable" aria-label="ComfyUI portable folder"
                className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-white placeholder:text-gray-600 focus:border-violet-400 focus:outline-none" />
              <button type="submit" disabled={locked || !folder.trim()} className={OUTLINE}>Use</button>
            </form>}
        </details>}
      </div>
    </li>;
  };

  const jobCard = (key: string, title: string, Icon: typeof Cpu, engineUp: boolean, engineName: string, optional: boolean, content: { label: string; gb: number; description: string; fit: ModelFit; action: React.ReactNode; progress: React.ReactNode; ready: boolean } | null) =>
    <li key={key} className={`${CARD} ${content?.ready ? 'border-green-500/30' : 'border-white/[0.08]'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400"><Icon className="h-4 w-4 text-violet-300" aria-hidden="true" />{title}</span>
        {optional && <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-gray-400">Optional</span>}
      </div>
      {content ? <>
        <p className="mt-3 text-sm font-semibold text-white">{content.label}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">{content.gb} GB<Badge fit={content.fit} /></p>
        <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-gray-400">{content.description}</p>
        {content.progress}
        <div className="mt-auto flex items-center justify-between gap-2 pt-4">
          {engineUp ? content.action : <span className="text-xs text-amber-300/90">Start the {engineName} first</span>}
        </div>
      </> : <p className="mt-3 text-xs text-gray-500">This computer does not have enough graphics memory for this job.</p>}
    </li>;

  // Suggested models that are already installed are used at once; nothing to click.
  const autoPicked = useRef(new Set<string>());
  useEffect(() => {
    if (busy) return;
    const pick = (key: string, run: () => Promise<void>) => { if (autoPicked.current.has(key)) return; autoPicked.current.add(key); void run(); };
    if (system && !system.config && suggestedText && textReady && ollama?.running) pick('text', () => chooseText('ollama', suggestedText.tag));
    for (const model of [suggestedImage, suggestedVideo]) if (model && model.installed && comfy?.running && comfyState && !comfyState.config[model.kind] && !turnedOff(model.kind))
      pick(model.kind, () => postComfy({ action: 'select', kind: model.kind, model: model.id }, `use:${model.id}`));
  });

  const enginesReady = !!runtimes && runtimes.ollama.status === 'running' && runtimes.comfyui.status === 'running';
  const allSet = !!system?.config && !!comfyState?.config.image;
  const runningCount = runtimes ? Object.values(runtimes).filter(item => item.status === 'running').length : 0;
  const readyJobs = [!!system?.config, !!comfyState?.config.image, !!comfyState?.config.video].filter(Boolean).length;
  const steps = [
    { title: 'Engines', text: `${runningCount} of 2 running`, done: enginesReady },
    { title: 'Models', text: `${readyJobs} of ${suggestedVideo ? 3 : 2} ready`, done: allSet },
    { title: 'Create', text: allSet && enginesReady ? 'Ready for free' : 'Waiting', done: allSet && enginesReady },
  ];
  const gpu = system?.hardware.gpus.find(item => item.vendor !== 'intel') ?? system?.hardware.gpus[0];

  return (
    <div className="min-w-0" aria-busy={loading || locked}>
      <header className="relative overflow-hidden border-b border-white/[0.06] bg-[radial-gradient(ellipse_at_top_left,rgba(139,92,246,0.25),transparent_60%)] px-6 pb-5 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pr-10">
          <div className="flex gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-500/20 text-violet-200"><Wand2 className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <h2 id="local-ai-title" className="text-lg font-semibold text-white">Free AI on this computer</h2>
              <p className="mt-0.5 max-w-md text-xs leading-relaxed text-gray-400">Text, images and video without API keys or costs. Prompts, references and results never leave this computer.</p>
            </div>
          </div>
          {system && <div className="rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2 text-xs">
            <p className="flex items-center gap-1.5 font-medium text-gray-200"><HardDrive className="h-3.5 w-3.5 text-violet-300" />{gpu?.name ?? ACCELERATOR_LABELS[budget?.accelerator ?? 'cpu']}</p>
            <p className="mt-0.5 text-gray-500">{gpu?.vramGb ? `${gpu.vramGb} GB graphics memory · ` : ''}{system.hardware.ramGb} GB RAM</p>
          </div>}
        </div>
        <ol className="mt-5 grid grid-cols-3 gap-2">
          {steps.map((step, index) => <li key={step.title} className="min-w-0">
            <div className={`h-1 rounded-full ${step.done ? 'bg-green-400' : index === steps.findIndex(item => !item.done) ? 'bg-violet-400' : 'bg-white/10'}`} />
            <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-white">{step.done ? <Check className="h-3.5 w-3.5 text-green-400" /> : <span className="text-gray-500">{index + 1}</span>}{step.title}</p>
            <p className="truncate text-[11px] text-gray-500">{step.text}</p>
          </li>)}
        </ol>
      </header>

      <div className="space-y-8 px-6 py-6">
        {loading && !system && <p role="status" className="flex items-center gap-2 text-sm text-gray-400"><Loader2 className="h-4 w-4 animate-spin" />Checking this computer…</p>}

        {runtimes && <section aria-label="Engines">
          <SectionTitle index={1} title="Engines" text="Two free programs run the models. Install them once; Banana Studio starts them when it opens and stops them when it closes." />
          <ul className="grid gap-3 sm:grid-cols-2">{engineCard(runtimes.ollama)}{engineCard(runtimes.comfyui)}</ul>
        </section>}

        {system && budget && <section aria-label="Models">
          <SectionTitle index={2} title="Models for this computer" text="Picked for your graphics card and memory. One model per job is enough; download only what you want."
            aside={<p className={`text-xs ${tightSpace ? 'text-amber-300' : 'text-gray-500'}`}>
              {!ollama?.running || !comfy?.running ? 'Start the engines to see what is installed'
                : missingTextGb + missingComfyGb > 0 ? `${round(missingTextGb + missingComfyGb)} GB left to download` : 'All suggested models installed'}
              {freeGb.length > 0 ? ` · ${Math.min(...freeGb)} GB free` : ''}</p>} />
          <ul className="grid gap-3 md:grid-cols-3">
            {otherText ? jobCard('text', 'Prompt director', MessageSquareText, !!ollama?.running || otherText.runtime === 'lmstudio', 'text engine', false, {
              label: otherText.model.replace(/^hf\.co\//, ''), gb: system?.runtimes[otherText.runtime].models.find(model => model.id === otherText.model)?.sizeGb ?? 0,
              description: 'Writes every prompt for your local image and video models, and reads the model cards of models you install.', fit: 'fast',
              action: <InUse />, progress: null, ready: true })
            : jobCard('text', 'Prompt director', MessageSquareText, !!ollama?.running, 'text engine', false, suggestedText ? {
              label: suggestedText.label, gb: suggestedText.downloadGb, description: suggestedText.description, fit: suggestedText.fit,
              action: textAction(suggestedText), progress: textProgress(suggestedText.tag), ready: textActive('ollama', suggestedText.tag) } : null)}
            {activeCustom ? jobCard('image', 'Images & area edits', ImageIcon, !!comfy?.running, 'image engine', false, {
              label: activeCustom.label, gb: activeCustom.gb ?? 0, description: activeCustom.profile.notes, fit: activeCustom.fit,
              action: customAction(activeCustom), progress: comfyProgress(activeCustom), ready: true })
            : jobCard('image', 'Images & area edits', ImageIcon, !!comfy?.running, 'image engine', false, suggestedImage ? {
              label: suggestedImage.label, gb: comfyGb(suggestedImage), description: suggestedImage.description, fit: suggestedImage.fit,
              action: comfyAction(suggestedImage), progress: comfyProgress(suggestedImage), ready: comfyState?.config.image === suggestedImage.id } : null)}
            {jobCard('video', 'Short video clips', Clapperboard, !!comfy?.running, 'image engine', true, suggestedVideo ? {
              label: suggestedVideo.label, gb: comfyGb(suggestedVideo), description: suggestedVideo.description, fit: suggestedVideo.fit,
              action: comfyAction(suggestedVideo), progress: comfyProgress(suggestedVideo), ready: comfyState?.config.video === suggestedVideo.id } : null)}
          </ul>
          {tightSpace && <p className="mt-2 text-xs text-amber-300">Disk space is tight. Free some space first or skip video.</p>}
        </section>}

        {system && <LocalModelHub textEngine={!!ollama?.running} imageEngine={!!comfy?.running}
          installedText={(ollama?.models ?? []).filter(model => !model.missing).map(model => ({ id: model.id, label: model.id.replace(/^hf\.co\//, ''), gb: model.sizeGb ?? null }))}
          installedImage={(comfyState?.custom ?? []).filter(model => model.installed).map(model => ({ id: model.id, label: model.label, gb: model.gb }))}
          activeText={system.config?.runtime === 'ollama' ? system.config.model : null} activeImage={comfyState?.config.image ?? null}
          onUseText={pickHubText} onUseImage={pickHubImage} />}

        {system && <section aria-label="Create" className={`flex flex-wrap items-center gap-4 rounded-2xl border p-4 ${allSet && enginesReady ? 'border-green-500/30 bg-green-500/[0.06]' : 'border-white/[0.08] bg-white/[0.02]'}`}>
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${allSet && enginesReady ? 'bg-green-500/15 text-green-300' : 'bg-white/5 text-gray-400'}`}><Sparkles className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-300/80">Step 3</p>
            <p className="text-sm font-semibold text-white">{allSet && enginesReady ? 'Ready to create for free' : 'Create for free'}</p>
            <p className="mt-0.5 text-xs text-gray-400">{allSet && enginesReady
              ? 'Choose “Local image (ComfyUI)” or “Local video (ComfyUI)” in the model menu. Enhance and Brainstorm use the local text model automatically. Generations show “Free · this computer”.'
              : 'Once an engine and its model are ready, choose the local models in the model menu. Paid providers stay available.'}</p>
          </div>
        </section>}

        {system && <details className="group rounded-2xl border border-white/[0.06] bg-white/[0.01] p-4">
          <summary className="cursor-pointer text-sm font-medium text-gray-300 hover:text-white">All models and advanced options</summary>
          <div className="mt-4">
            <h4 className="text-sm font-semibold text-white">Text · Ollama or LM Studio</h4>
            <p className="mt-1 text-xs text-gray-400">
              Ollama: {ollama?.running ? <span className="text-green-300">running</span> : <span className="text-amber-300">not running</span>}
              {' · '}LM Studio: {lmstudio?.running ? <span className="text-green-300">running</span> : <span className="text-gray-500">not running</span>}
            </p>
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

            {extraModels.length > 0 && <div className="mt-3">
              <p className="mb-2 text-xs font-semibold text-gray-300">Other installed models</p>
              <ul className="space-y-2">
                {extraModels.map(({ runtime, model }) => (
                  <li key={`${runtime}:${model.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-800 bg-gray-900/40 p-3">
                    <span className="min-w-0 break-all text-sm text-gray-200">{model.id}
                      <span className="ml-2 text-xs text-gray-500">{system.runtimes[runtime].label}{model.sizeGb ? ` · ${model.sizeGb} GB` : ''}{model.vision ? ' · reads images' : ''}</span>
                    </span>
                    <span className="flex items-center gap-1">
                      {model.missing ? <span className="text-xs text-amber-300">Files missing · delete it, or download it again</span>
                        : model.alwaysThinks ? <span className="text-xs text-amber-300" title="This build reasons before every answer and ignores the setting that turns it off.">Always thinks · very slow, often writes no prompt{model.instead ? ` · download ${model.instead} instead` : ''}</span>
                        : textActive(runtime, model.id) ? <InUse />
                        : <button type="button" onClick={() => void chooseText(runtime, model.id)} disabled={locked} className="rounded-lg border border-gray-700 px-3 py-1.5 text-xs text-white hover:border-violet-400 disabled:opacity-50">Use</button>}
                      {runtime === 'ollama' && textDelete(model.id, model.id, model.sizeGb)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>}

            {comfyState && <>
              <h4 className="mt-6 text-sm font-semibold text-white">Images and video · ComfyUI</h4>
              <p className="mt-1 text-xs text-gray-400">
                ComfyUI: {comfy?.running ? <span className="text-green-300">running{comfy.version ? ` · v${comfy.version}` : ''}{comfy.device?.name ? ` · ${comfy.device.name}` : ''}</span> : <span className="text-amber-300">not running</span>}
              </p>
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
              {comfyState.custom.length > 0 && <>
                <p className="mb-2 mt-4 text-xs font-semibold text-gray-300">From Hugging Face</p>
                <ul className="space-y-2">
                  {comfyState.custom.map(model => (
                    <li key={model.id} className={`rounded-xl border p-3 ${comfyState.config.image === model.id ? 'border-violet-500/50 bg-violet-600/10' : 'border-gray-800 bg-gray-900/40'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white">{model.label}<span className="ml-2 text-[11px] font-normal uppercase text-gray-500">image</span></p>
                          <p className="mt-1 text-xs text-gray-400">{model.profile.notes}</p>
                          {profileLine(model)}
                          <p className="mt-1 break-all text-[11px] text-gray-600">{model.repo} · {model.filename}{model.gb ? ` · ${model.gb} GB` : ''}{model.license ? ` · ${model.license}` : ''}</p>
                        </div>
                        {customAction(model)}
                      </div>
                    </li>
                  ))}
                </ul>
              </>}
            </>}
          </div>
        </details>}
      </div>

      <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-[#161b22]/95 px-6 py-3 backdrop-blur">
        <div className="min-w-0 flex-1 text-xs">
          {error ? <p role="alert" className="text-red-300">{error}</p> : message ? <p role="status" className="text-green-300">{message}</p> : <p className="text-gray-500">Every change also appears in notifications.</p>}
        </div>
        <button type="button" onClick={() => { void refresh(); pokeLocalActivity(); }} disabled={loading}
          className="flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm text-white hover:bg-white/5 disabled:opacity-50">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Check again
        </button>
      </footer>
    </div>
  );
}
