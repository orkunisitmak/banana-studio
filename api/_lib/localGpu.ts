/** Sharing one graphics card between the local text model (Ollama) and
 * ComfyUI. When the card cannot hold both (LOCAL_GPU_SHARED, set by the
 * desktop server from the detected hardware), they take turns: each asks the
 * other to leave the card before it runs, so neither spills onto the
 * processor and slows down several times. Everything here is best effort. */
export const OLLAMA_ORIGIN = 'http://127.0.0.1:11434';
/** How long Ollama keeps the text model loaded after a request. */
export const TEXT_KEEP_ALIVE = '30m';

const shared = () => process.env.BANANA_RUNTIME === 'local' && process.env.LOCAL_GPU_SHARED === '1';
const getJson = async (url: string, timeout = 1500): Promise<any> => {
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(timeout) });
    return response.ok ? await response.json() : null;
  } catch { return null; }
};

/** The loaded Ollama model, with its context size and whether it sits fully on the card. */
export async function loadedTextModel(model: string): Promise<{ context: number | null; onCard: boolean } | null> {
  const data = await getJson(`${OLLAMA_ORIGIN}/api/ps`);
  const found = Array.isArray(data?.models) ? data.models.find((item: any) => item?.name === model || item?.model === model) : null;
  if (!found) return null;
  const context = Number(found.context_length);
  return { context: Number.isFinite(context) && context > 0 ? context : null, onCard: Number(found.size_vram) >= Number(found.size) * 0.98 };
}

/** Before an image or video runs in ComfyUI: unload the Ollama text model. */
export async function releaseTextModel(): Promise<void> {
  const model = process.env.LOCAL_TEXT_MODEL;
  if (!shared() || process.env.LOCAL_TEXT_RUNTIME !== 'ollama' || !model || !await loadedTextModel(model)) return;
  await fetch(`${OLLAMA_ORIGIN}/api/generate`, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(5000) }).catch(() => {});
}

/** Before the text model loads: an idle ComfyUI moves its models to system
 * memory, so the text model fits on the card. Cached nodes stay, so the next
 * image reloads them from memory, not from disk. A busy ComfyUI is left alone. */
export async function releaseComfyModels(origin: string | null): Promise<void> {
  if (!shared() || !origin) return;
  const queue = await getJson(`${origin}/queue`);
  if (!queue || (Array.isArray(queue.queue_running) && queue.queue_running.length) || (Array.isArray(queue.queue_pending) && queue.queue_pending.length)) return;
  await fetch(`${origin}/free`, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ unload_models: true }), signal: AbortSignal.timeout(5000) }).catch(() => {});
}
