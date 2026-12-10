import { useSyncExternalStore } from 'react';

/** One poll loop for local downloads and engines, shared by every component,
 * so each change is announced exactly once. */

export const LOCAL_DOWNLOAD_EVENT = 'banana-local-download-changed';
export const LOCAL_NOTIFY_EVENT = 'banana-local-notify';

export interface LocalDownload {
  key: string; type: 'text' | 'comfy' | 'runtime'; id: string; label: string;
  state: 'downloading' | 'done' | 'failed' | 'cancelled'; status: string;
  completed: number; total: number; bytesPerSecond: number; error: string; finishedAt: number | null;
}
export type RuntimeId = 'ollama' | 'comfyui';
export type RuntimeStatusName = 'not-installed' | 'installing' | 'starting' | 'running' | 'stopped' | 'failed';
export interface LocalRuntime {
  id: RuntimeId; label: string; status: RuntimeStatusName; error: string;
  source: 'managed' | 'system' | 'desktop' | 'folder' | null; managedByApp: boolean; external: boolean;
  canInstall: boolean; installGb: number | null; autoStart: boolean; folder: string | null; downloadPage: string;
}
export interface LocalActivity { downloads: LocalDownload[]; runtimes: Record<RuntimeId, LocalRuntime> | null; platform: string }
export interface LocalNotice { type: 'success' | 'error' | 'info' | 'warning'; title: string; message?: string }

export const notifyLocal = (notice: LocalNotice) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<LocalNotice>(LOCAL_NOTIFY_EVENT, { detail: notice }));
};

const ACTIVE_MS = 1500, IDLE_MS = 8000;
let snapshot: LocalActivity = { downloads: [], runtimes: null, platform: '' };
let loaded = false, timer: ReturnType<typeof setTimeout> | undefined, inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

const what = (job: LocalDownload) => job.type === 'runtime' ? `${job.label} engine` : job.label;
/** Notices for what changed since the previous poll. The first poll is silent. */
export function describeChanges(before: LocalActivity, after: LocalActivity): LocalNotice[] {
  const notices: LocalNotice[] = [];
  const previous = new Map(before.downloads.map(job => [job.key, job]));
  for (const job of after.downloads) {
    const old = previous.get(job.key);
    if (job.state === 'downloading' && (!old || old.state !== 'downloading')) notices.push({ type: 'info', title: `${job.type === 'runtime' ? 'Installing' : 'Downloading'} ${what(job)}`, message: 'It continues in the background. Progress shows in the top bar.' });
    if (old?.state !== 'downloading' || job.state === 'downloading') continue;
    if (job.state === 'done') notices.push({ type: 'success', title: `${what(job)} installed`, message: job.type === 'runtime' ? 'Starting it now.' : 'Ready to use.' });
    if (job.state === 'failed') notices.push({ type: 'error', title: `${what(job)} could not be installed`, message: job.error });
    if (job.state === 'cancelled') notices.push({ type: 'info', title: `${what(job)} download cancelled` });
  }
  if (before.runtimes && after.runtimes) for (const id of Object.keys(after.runtimes) as RuntimeId[]) {
    const old = before.runtimes[id]?.status, now = after.runtimes[id];
    if (!old || old === now.status) continue;
    if (now.status === 'running') notices.push({ type: 'success', title: `${now.label} is running`, message: id === 'ollama' ? 'Enhance and Brainstorm can run on this computer.' : 'Local images and video can run on this computer.' });
    else if (now.status === 'failed') notices.push({ type: 'error', title: old === 'starting' ? `${now.label} did not start` : `${now.label} stopped unexpectedly`, message: now.error.split('\n')[0].slice(0, 160) || undefined });
    else if (now.status === 'stopped' && old === 'running') notices.push({ type: 'info', title: `${now.label} stopped` });
  }
  return notices;
}

const emit = () => { for (const listener of listeners) listener(); };
const isActive = (value: LocalActivity) => value.downloads.some(job => job.state === 'downloading')
  || Object.values(value.runtimes ?? {}).some(runtime => runtime.status === 'starting' || runtime.status === 'installing');

export function refreshLocalActivity(): Promise<void> {
  inFlight ??= (async () => {
    try {
      const response = await fetch('/api/local-runtimes', { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
      if (!response.ok) return;
      const next: LocalActivity = await response.json();
      if (loaded) for (const notice of describeChanges(snapshot, next)) notifyLocal(notice);
      snapshot = next; loaded = true; emit();
    } catch { /* The next poll tries again. */ }
    finally { inFlight = null; }
  })();
  return inFlight;
}

const schedule = () => {
  clearTimeout(timer);
  if (!listeners.size) return;
  timer = setTimeout(() => void refreshLocalActivity().finally(schedule), isActive(snapshot) ? ACTIVE_MS : IDLE_MS);
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (listeners.size === 1) void refreshLocalActivity().finally(schedule);
  const now = () => void refreshLocalActivity().finally(schedule);
  window.addEventListener(LOCAL_DOWNLOAD_EVENT, now);
  return () => {
    listeners.delete(listener);
    window.removeEventListener(LOCAL_DOWNLOAD_EVENT, now);
    if (!listeners.size) clearTimeout(timer);
  };
};
const getSnapshot = () => snapshot;
const noSubscription = () => () => {};

export function useLocalActivity(enabled = true): LocalActivity {
  return useSyncExternalStore(enabled ? subscribe : noSubscription, getSnapshot, getSnapshot);
}

/** Asks for a fresh status now, for example right after a button press. */
export const pokeLocalActivity = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_DOWNLOAD_EVENT)); };

export async function postRuntime(body: Record<string, unknown>) {
  const response = await fetch('/api/local-runtimes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try { message = (await response.json())?.error || message; } catch { /* Keep the status message. */ }
    throw new Error(message);
  }
  pokeLocalActivity();
  return response.json();
}
