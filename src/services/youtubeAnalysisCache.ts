import { createTaskDeadline, waitForTask } from '../lib/shared/asyncTask';
import { supabase } from './authService';
import { t } from '../lib/i18n/locale';

// Cache factual video research, never cast assignments or creative prompts.
// Bump the version when the model, extraction prompt or coverage rules change.
const STORAGE_KEY = 'nanogen-youtube-analysis-v1';
const MAX_ENTRIES = 12;
const MAX_TEXT_CHARS = 25_000;
const MAX_STORAGE_CHARS = 400_000;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
interface Entry { key: string; owner: string; expires: number; text: string }

const readEntries = (): Entry[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw || raw.length > MAX_STORAGE_CHARS) return [];
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries)) return [];
    const now = Date.now();
    const newestFirst: Entry[] = [];
    for (let i = entries.length - 1; i >= 0 && newestFirst.length < MAX_ENTRIES; i--) {
      const entry = entries[i];
      if (typeof entry?.key === 'string' && typeof entry.owner === 'string'
        && typeof entry.text === 'string' && entry.text.length < MAX_TEXT_CHARS
        && Number.isFinite(entry.expires) && entry.expires > now && entry.expires <= now + MAX_AGE_MS) {
        newestFirst.push(entry);
      }
    }
    return newestFirst;
  } catch { return []; }
};

const writeEntry = (entry: Entry) => {
  // Escaping the model's JSON a second time can exceed the reader's size limit
  // before the entry count is reached. Keep the newest records that fit.
  const records = [JSON.stringify(entry)];
  let remaining = MAX_STORAGE_CHARS - records[0].length - 2; // array brackets
  for (const previous of readEntries()) {
    if (records.length === MAX_ENTRIES) break;
    if (previous.owner === entry.owner && previous.key === entry.key) continue;
    const record = JSON.stringify(previous);
    remaining -= record.length + 1; // comma
    if (remaining < 0) break;
    records.push(record);
  }
  localStorage.setItem(STORAGE_KEY, `[${records.reverse().join(',')}]`);
};

const currentOwner = async (signal: AbortSignal, timeout = 15_000): Promise<string | undefined> => {
  const task = createTaskDeadline(timeout, signal, t('error.session.verificationFailed'));
  try {
    const { data, error } = await waitForTask(supabase.auth.getSession(), task.signal);
    task.signal.throwIfAborted();
    return error ? undefined : data.session?.user?.id;
  } catch {
    // A failed cache lookup disables reuse, not the authenticated analysis.
    signal.throwIfAborted();
    return undefined;
  } finally { task.dispose(); }
};

export const openYouTubeAnalysisCache = async (input: string, signal: AbortSignal) => {
  signal.throwIfAborted();
  // Private browsing/storage denial must not prevent video analysis.
  try { if (typeof localStorage === 'undefined' || !globalThis.crypto?.subtle) return undefined; localStorage.getItem(STORAGE_KEY); }
  catch { return undefined; }
  let key: string;
  try {
    const digest = await waitForTask(crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)), signal);
    key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch { signal.throwIfAborted(); return undefined; }
  const owner = await currentOwner(signal);
  signal.throwIfAborted();
  if (!owner) return undefined;
  return {
    read: () => {
      signal.throwIfAborted();
      return readEntries().find(entry => entry.owner === owner && entry.key === key)?.text;
    },
    write: async (text: string) => {
      signal.throwIfAborted();
      if (text.length >= MAX_TEXT_CHARS || await currentOwner(signal, 500) !== owner) return;
      signal.throwIfAborted();
      try {
        writeEntry({ key, owner, expires: Date.now() + MAX_AGE_MS, text });
      } catch { /* Quota/storage denial cannot discard a completed analysis. */ }
    },
  };
};
