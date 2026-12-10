import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Loader2 } from 'lucide-react';
import { pokeLocalActivity, useLocalActivity, type LocalDownload } from '../lib/localModels/localActivity';

export { LOCAL_DOWNLOAD_EVENT, type LocalDownload } from '../lib/localModels/localActivity';

const GB = 1024 ** 3;
export const formatGb = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;
const formatSpeed = (bytesPerSecond: number) => bytesPerSecond >= 1024 ** 2 ? `${(bytesPerSecond / 1024 ** 2).toFixed(1)} MB/s` : `${Math.round(bytesPerSecond / 1024)} KB/s`;
const formatLeft = (seconds: number) => seconds < 60 ? 'under a minute left' : seconds < 3600 ? `about ${Math.round(seconds / 60)} min left` : `about ${(seconds / 3600).toFixed(1)} h left`;
export const downloadPercent = (job: LocalDownload) => job.total > 0 ? Math.min(100, Math.round(job.completed / job.total * 100)) : null;

export const describeDownload = (job: LocalDownload): string => {
  if (job.state !== 'downloading') return job.state === 'failed' ? job.error || 'The download failed.' : job.status;
  const parts = [job.status];
  if (job.total > 0 && job.completed < job.total) parts.push(`${formatGb(job.completed)} / ${formatGb(job.total)}`);
  if (job.bytesPerSecond > 0) {
    parts.push(formatSpeed(job.bytesPerSecond));
    if (job.total > job.completed) parts.push(formatLeft((job.total - job.completed) / job.bytesPerSecond));
  }
  return parts.join(' · ');
};

export const postDownloads = async (body: Record<string, unknown>) => {
  const response = await fetch('/api/local-downloads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try { message = (await response.json())?.error || message; } catch { /* Keep the status message. */ }
    throw new Error(message);
  }
  pokeLocalActivity();
  return response.json();
};

/** Server-side download jobs: they continue while the settings panel is closed. */
export function useLocalDownloads(enabled = true) {
  const { downloads } = useLocalActivity(enabled);
  return { downloads, reload: pokeLocalActivity };
}

/** Calls back once for each job that finishes while this component is shown. */
export function useDownloadFinished(downloads: LocalDownload[], onFinished: (job: LocalDownload) => void) {
  const seen = useRef(new Map<string, LocalDownload['state']>());
  const callback = useRef(onFinished);
  callback.current = onFinished;
  useEffect(() => {
    for (const job of downloads) {
      const before = seen.current.get(job.key);
      if (before === 'downloading' && job.state !== 'downloading') callback.current(job);
      seen.current.set(job.key, job.state);
    }
  }, [downloads]);
}

export function DownloadProgress({ job }: { job: LocalDownload }) {
  const [cancelling, setCancelling] = useState(false);
  if (job.state === 'failed') return <p role="alert" className="mt-2 text-xs text-red-300">{job.error || 'The download failed.'} You can start it again.</p>;
  if (job.state === 'cancelled') return <p className="mt-2 text-xs text-gray-500">Download cancelled. Starting again resumes where possible.</p>;
  if (job.state !== 'downloading') return null;
  const percent = downloadPercent(job);
  const unpacking = job.completed >= job.total && job.type === 'runtime';
  return (
    <div className="mt-2" role="status">
      <div className="flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-800">
          <div className={`h-full bg-violet-500 transition-all ${unpacking ? 'animate-pulse' : ''}`} style={{ width: `${Math.max(2, percent ?? 2)}%` }} />
        </div>
        <span className="w-9 text-right text-xs tabular-nums text-gray-300">{percent != null ? `${percent}%` : ''}</span>
        <button type="button" disabled={cancelling} onClick={() => { setCancelling(true); void postDownloads({ action: 'cancel', key: job.key }).catch(() => setCancelling(false)); }}
          className="rounded-md px-2 py-0.5 text-xs text-gray-400 hover:bg-white/5 hover:text-white disabled:opacity-50">Cancel</button>
      </div>
      <p className="mt-1 text-xs text-gray-400">{describeDownload(job)}</p>
    </div>
  );
}

const DOT = { ok: 'bg-green-400', busy: 'bg-violet-400 animate-pulse', warn: 'bg-amber-400', off: 'bg-gray-500', bad: 'bg-red-400' };

/** Top-bar status for free local AI: download progress while one runs,
 * otherwise whether the engines are running. Opens the setup panel. */
export function LocalDownloadsIndicator({ onOpen }: { onOpen: () => void }) {
  const { downloads, runtimes } = useLocalActivity();
  const running = downloads.filter(job => job.state === 'downloading');
  if (running.length) {
    const job = running[0], percent = downloadPercent(job);
    return <button type="button" onClick={onOpen} title={running.map(item => `${item.label}: ${describeDownload(item)}`).join('\n')}
      className="flex items-center gap-2 rounded-lg border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-violet-200 hover:bg-violet-500/20">
      <Loader2 size={14} className="animate-spin" />
      <span className="max-w-[16rem] truncate">{job.type === 'runtime' ? 'Installing' : 'Downloading'} {job.label}{percent != null ? ` · ${percent}%` : ''}{running.length > 1 ? ` (+${running.length - 1})` : ''}</span>
    </button>;
  }
  if (!runtimes) return null;
  const list = Object.values(runtimes);
  const tone = list.some(item => item.status === 'failed') ? 'bad' : list.some(item => item.status === 'starting') ? 'busy'
    : list.every(item => item.status === 'running') ? 'ok' : list.some(item => item.status === 'running') ? 'warn' : 'off';
  const label = tone === 'bad' ? 'Local AI · needs attention' : tone === 'busy' ? 'Local AI · starting' : tone === 'ok' ? 'Local AI · ready'
    : list.every(item => item.status === 'not-installed') ? 'Free local AI · set up' : 'Local AI';
  return <button type="button" onClick={onOpen} title={list.map(item => `${item.label}: ${item.status.replace('-', ' ')}`).join('\n')}
    className="flex items-center gap-2 rounded-lg px-3 py-2 text-gray-300 hover:bg-white/5">
    <Cpu size={14} /><span className={`h-2 w-2 rounded-full ${DOT[tone]}`} aria-hidden="true" />{label}
  </button>;
}
