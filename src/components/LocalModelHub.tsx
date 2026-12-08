import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Eye, Heart, ImageIcon, Loader2, MessageSquareText, Search } from 'lucide-react';
import { notifyLocal } from '../lib/localModels/localActivity';
import { DownloadProgress, LOCAL_DOWNLOAD_EVENT, useLocalDownloads } from './LocalDownloads';
import type { ModelFit } from '../lib/localModels/catalog';

type HubKind = 'text' | 'image';
interface Quant { quant: string; file: string; gb: number; memoryGb: number; fit: ModelFit }
interface HubModel {
  repo: string; name: string; author: string; downloads: number; likes: number; license: string;
  quants?: Quant[]; suggested?: string | null; vision?: boolean;
  files?: { file: string; gb: number }[]; fit?: ModelFit;
}

const FIT: Record<ModelFit, [string, string]> = {
  recommended: ['Runs well', 'text-green-300'], fast: ['Runs well', 'text-green-300'],
  slow: ['Runs slowly', 'text-amber-300'], 'too-large': ['Too large', 'text-gray-500'],
};
const count = (value: number) => value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${Math.round(value / 1e3)}K` : String(value);
const TABS: { kind: HubKind; label: string; text: string; icon: typeof Search }[] = [
  { kind: 'text', label: 'Text models', text: 'The text model is the director: it writes every prompt for your local image and video models. A stronger one gives better prompts.', icon: MessageSquareText },
  { kind: 'image', label: 'Image models', text: 'Stable Diffusion XL family checkpoints: photoreal, anime, illustration and fast few-step models. The director reads each model card and learns how to prompt it.', icon: ImageIcon },
];
const SELECT = 'rounded-lg border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-white focus:border-violet-400 focus:outline-none';

/** Finds and installs open models from Hugging Face: GGUF text models through
 * Ollama, SDXL-family checkpoints into ComfyUI. Sizes and fit come from this
 * computer's hardware; downloads continue in the background. */
export interface HubInstalled { id: string; label: string; gb: number | null }

export function LocalModelHub({ textEngine, imageEngine, installedText, installedImage, activeText, activeImage, onUseText, onUseImage }: {
  textEngine: boolean; imageEngine: boolean; installedText: HubInstalled[]; installedImage: HubInstalled[];
  activeText: string | null; activeImage: string | null;
  onUseText: (id: string) => Promise<void>; onUseImage: (id: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<HubKind>('text');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<HubModel[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const { downloads } = useLocalDownloads();
  const request = useRef(0);
  // Models installed from here become active when their download finishes:
  // installing one is the request to use it.
  const started = useRef(new Set<string>());
  useEffect(() => {
    for (const job of downloads) {
      if (job.state !== 'done' || !started.current.has(job.key)) continue;
      started.current.delete(job.key);
      if (job.key.startsWith('text:')) void onUseText(job.key.slice(5));
      else if (job.key.startsWith('comfy:')) void onUseImage(job.key.slice(6));
    }
  }, [downloads, onUseText, onUseImage]);

  const search = useCallback(async (nextKind: HubKind, text: string) => {
    const id = ++request.current;
    setLoading(true); setError('');
    try {
      const response = await fetch(`/api/local-hub?${new URLSearchParams({ kind: nextKind, q: text })}`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error || 'Hugging Face could not be searched.');
      if (id === request.current) setResults(body.results ?? []);
    } catch (failure) {
      if (id === request.current) { setResults([]); setError(failure instanceof Error ? failure.message : 'Hugging Face could not be searched.'); }
    } finally { if (id === request.current) setLoading(false); }
  }, []);
  useEffect(() => { void search(kind, ''); setQuery(''); }, [kind, search]);

  const install = async (model: HubModel) => {
    const value = choice[model.repo] ?? (kind === 'text' ? model.suggested ?? model.quants?.[0]?.quant : model.files?.[0]?.file);
    if (!value) return;
    setBusy(model.repo); setError('');
    try {
      const response = await fetch('/api/local-hub', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'text' ? { action: 'install-text', repo: model.repo, quant: value } : { action: 'install-image', repo: model.repo, file: value }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error || 'The download could not start.');
      started.current.add(kind === 'text' ? `text:hf.co/${model.repo}:${value}` : `comfy:hf:${model.repo}/${value}`);
      window.dispatchEvent(new Event(LOCAL_DOWNLOAD_EVENT));
      notifyLocal({ type: 'info', title: `Downloading ${model.name}`, message: kind === 'image' ? 'When it finishes, the director reads its model card and Banana Studio starts using it.' : 'It continues in the background. Banana Studio starts using it when it finishes.' });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The download could not start.'); }
    finally { setBusy(''); }
  };

  const jobFor = (model: HubModel) => {
    const value = choice[model.repo] ?? (kind === 'text' ? model.suggested : model.files?.[0]?.file);
    const key = kind === 'text' ? `text:hf.co/${model.repo}:${value}` : `comfy:hf:${model.repo}/${value}`;
    return downloads.find(job => job.key === key);
  };
  // Ollama may report the name in another case than the repository.
  const installedFor = (model: HubModel, selected: string) => {
    const list = kind === 'text' ? installedText : installedImage;
    const prefix = (kind === 'text' ? `hf.co/${model.repo}:` : `hf:${model.repo}/`).toLowerCase();
    const matches = list.filter(item => item.id.toLowerCase().startsWith(prefix));
    return matches.find(item => item.id.toLowerCase() === `${prefix}${selected.toLowerCase()}`) ?? matches[0] ?? null;
  };
  const active = kind === 'text' ? activeText : activeImage;
  const use = async (id: string) => {
    setBusy(`use:${id}`); setError('');
    try { await (kind === 'text' ? onUseText(id) : onUseImage(id)); }
    finally { setBusy(''); }
  };
  const useButton = (id: string) => id === active
    ? <span className="rounded-lg bg-green-500/10 px-3 py-1.5 text-xs font-medium text-green-300">In use</span>
    : <button type="button" disabled={!engineUp || !!busy} onClick={() => void use(id)}
      className="flex items-center gap-1 rounded-lg border border-violet-400/50 px-3 py-1.5 text-xs font-semibold text-violet-100 hover:bg-violet-500/10 disabled:opacity-40">
      {busy === `use:${id}` && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Use</button>;
  const installedHere = (kind === 'text' ? installedText : installedImage).filter(item => kind === 'image' || item.id.toLowerCase().startsWith('hf.co/'));
  const engineUp = kind === 'text' ? textEngine : imageEngine;
  const tab = TABS.find(item => item.kind === kind)!;

  const row = (model: HubModel) => {
    const job = jobFor(model), running = job?.state === 'downloading';
    const selected = choice[model.repo] ?? (kind === 'text' ? model.suggested ?? model.quants?.[0]?.quant : model.files?.[0]?.file) ?? '';
    const installed = installedFor(model, selected);
    const quant = model.quants?.find(item => item.quant === selected);
    const fit: ModelFit = kind === 'text' ? quant?.fit ?? 'too-large' : model.fit ?? 'slow';
    const size = kind === 'text' ? quant?.gb : model.files?.find(item => item.file === selected)?.gb;
    return <li key={model.repo} className="rounded-xl border border-white/[0.06] bg-[#0f141b] p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <a href={`https://huggingface.co/${model.repo}`} target="_blank" rel="noreferrer" className="group flex items-center gap-1 text-sm font-semibold text-white hover:text-violet-200">
            <span className="truncate">{model.name}</span><ExternalLink className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-100" /></a>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
            <span>{model.author}</span>
            <span className="flex items-center gap-1"><Download className="h-3 w-3" />{count(model.downloads)}</span>
            <span className="flex items-center gap-1"><Heart className="h-3 w-3" />{count(model.likes)}</span>
            {model.license && <span className="rounded bg-white/5 px-1.5 py-0.5">{model.license}</span>}
            {model.vision && <span className="flex items-center gap-1 text-sky-300"><Eye className="h-3 w-3" />reads images</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {kind === 'text' && model.quants && model.quants.length > 1 && <select value={selected} aria-label={`Size of ${model.name}`} disabled={running}
            onChange={event => setChoice(current => ({ ...current, [model.repo]: event.target.value }))} className={SELECT}>
            {model.quants.map(item => <option key={item.quant} value={item.quant}>{item.quant} · {item.gb} GB{item.fit === 'too-large' ? ' · too large' : item.fit === 'slow' ? ' · slow' : ''}</option>)}
          </select>}
          {kind === 'image' && model.files && model.files.length > 1 && <select value={selected} aria-label={`File of ${model.name}`} disabled={running}
            onChange={event => setChoice(current => ({ ...current, [model.repo]: event.target.value }))} className={`${SELECT} max-w-[14rem]`}>
            {model.files.map(item => <option key={item.file} value={item.file}>{item.file} · {item.gb} GB</option>)}
          </select>}
          <span className={`text-[11px] ${FIT[fit][1]}`}>{FIT[fit][0]}{size ? ` · ${size} GB` : ''}</span>
          {installed ? useButton(installed.id)
            : running ? null
            : <button type="button" disabled={!engineUp || !!busy || fit === 'too-large'} onClick={() => void install(model)}
              title={!engineUp ? `Start the ${kind === 'text' ? 'text' : 'image'} engine first` : undefined}
              className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-40">
              {busy === model.repo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}Install</button>}
        </div>
      </div>
      {job && job.state !== 'done' && <DownloadProgress job={job} />}
    </li>;
  };

  return <section aria-label="Discover models" className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-300/80">Discover</p>
        <h3 className="text-base font-semibold text-white">More models from Hugging Face</h3>
      </div>
      <div role="tablist" className="flex rounded-xl border border-white/[0.08] p-0.5">
        {TABS.map(item => <button key={item.kind} type="button" role="tab" aria-selected={kind === item.kind} onClick={() => setKind(item.kind)}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${kind === item.kind ? 'bg-violet-600 text-white' : 'text-gray-400 hover:text-white'}`}>
          <item.icon className="h-3.5 w-3.5" />{item.label}</button>)}
      </div>
    </div>
    <p className="mt-2 text-xs leading-relaxed text-gray-400">{tab.text}</p>
    {installedHere.length > 0 && <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Installed from Hugging Face</p>
      <ul className="space-y-1.5">{installedHere.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0f141b] px-3 py-2">
        <span className="min-w-0 break-all text-sm text-gray-200">{item.label}{item.gb ? <span className="ml-2 text-xs text-gray-500">{item.gb} GB</span> : null}</span>
        {useButton(item.id)}
      </li>)}</ul>
    </div>}
    <form className="mt-3 flex gap-2" onSubmit={event => { event.preventDefault(); void search(kind, query.trim()); }}>
      <label className="relative flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-gray-500" />
        <input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search Hugging Face"
          placeholder={kind === 'text' ? 'Search, e.g. qwen, gemma, mistral' : 'Search, e.g. juggernaut, realvis, illustrious, lightning'}
          className="w-full rounded-lg border border-gray-700 bg-gray-950 py-1.5 pl-8 pr-2 text-sm text-white placeholder:text-gray-600 focus:border-violet-400 focus:outline-none" />
      </label>
      <button type="submit" disabled={loading} className="rounded-lg border border-violet-400/40 px-3 py-1.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/10 disabled:opacity-50">Search</button>
    </form>
    {!engineUp && <p className="mt-2 text-xs text-amber-300/90">Start the {kind === 'text' ? 'text engine (Ollama)' : 'image engine (ComfyUI)'} to install.</p>}
    {error && <p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
    {loading && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-gray-400"><Loader2 className="h-3.5 w-3.5 animate-spin" />Searching Hugging Face…</p>}
    {!loading && results?.length === 0 && !error && <p className="mt-3 text-xs text-gray-500">No installable models found. Try another name.</p>}
    {!loading && results && results.length > 0 && <ul className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto pr-1">{results.map(row)}</ul>}
    <p className="mt-3 text-[11px] text-gray-600">Shows public models sorted by downloads. Gated, adult and add-on (LoRA, ControlNet) models are left out. Check each model's licence before commercial use.</p>
  </section>;
}
