import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { getWorkspace } from './context.mjs';
import { requireUser } from './auth.mjs';
import { admitProvider } from '../../api/_lib/providerConfiguration.ts';
import { buildVideoGraph, comfyOrigin, comfyWorkflow, ComfyError, queueComfyPrompt, readComfyFile, readComfyPrompt, uploadComfyImage } from '../../api/_lib/comfyui.ts';
import { LOCAL_VIDEO_FPS, LOCAL_VIDEO_SIZES, localVideoFrames } from '../../src/lib/localModels/catalog.ts';
import { getLocalVideoConfigError, LOCAL_VIDEO_MODEL } from '../../src/lib/video/localVideo.ts';

const PREFIX = 'bs_local_';
const MAX_VIDEO = 512 * 1024 * 1024;
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
/** Task ids this server queued, so a status request can only read its own work. */
const TASKS = 'localVideoTasks';

const fail = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });

async function submit(req, res, user) {
  const body = req.body || {};
  if (body.videoModel !== LOCAL_VIDEO_MODEL) return fail(res, 400, 'Unsupported video model for this route.');
  const error = getLocalVideoConfigError({ prompt: String(body.prompt || ''), referenceImages: body.startImageUrl ? [{}] : [], referenceVideos: [], referenceAudios: [],
    videoAspectRatio: body.aspectRatio, videoQuality: body.quality, videoDuration: body.duration, videoOperation: 'generate' });
  if (error) return fail(res, 400, error);
  if (body.prompt.length > 8000) return fail(res, 400, 'Shorten the prompt.');
  const provider = await admitProvider(req, res, LOCAL_VIDEO_MODEL, body.provider);
  if (!provider) return;
  const origin = comfyOrigin();
  if (!origin || comfyWorkflow('video') !== 'wan22-5b') return fail(res, 503, 'Start ComfyUI and download the local video model in AI settings → Local models. No generation was submitted.');
  const workspace = getWorkspace();
  let startImage;
  if (body.startImageUrl != null) {
    const key = typeof body.startImageUrl === 'string' ? workspace.mediaKey(body.startImageUrl) : null;
    const ext = key?.split('.').at(-1)?.toLowerCase();
    if (!key || !IMAGE_TYPES[ext]) return fail(res, 400, 'The first frame must be a PNG, JPEG or WebP image in this workspace. No generation was submitted.');
    let bytes;
    try { bytes = fs.readFileSync(workspace.mediaPath(key)); } catch { return fail(res, 400, 'The first-frame image is missing. Attach it again. No generation was submitted.'); }
    if (bytes.length > 30 * 1024 * 1024) return fail(res, 400, 'The first-frame image is too large. No generation was submitted.');
    try { startImage = await uploadComfyImage(origin, bytes, `banana-frame-${randomUUID()}.${ext === 'jpeg' ? 'jpg' : ext}`); }
    catch (cause) { return fail(res, cause?.status || 503, `${cause?.message || 'ComfyUI is unavailable.'} No generation was submitted.`); }
  }
  const [width, height] = LOCAL_VIDEO_SIZES[body.quality][body.aspectRatio];
  let id;
  try {
    id = await queueComfyPrompt(origin, buildVideoGraph({ prompt: body.prompt, width, height, frames: localVideoFrames(body.duration), fps: LOCAL_VIDEO_FPS, startImage }));
  } catch (cause) { return fail(res, cause instanceof ComfyError ? cause.status : 503, `${cause?.message || 'ComfyUI is unavailable.'} No generation was submitted.`); }
  const tasks = workspace.setting(TASKS) || {};
  // Keep the newest 200 task records; older finished clips are already saved.
  const entries = Object.entries({ ...tasks, [id]: { userId: user.id, origin, duration: body.duration, createdAt: Date.now() } }).slice(-200);
  workspace.setting(TASKS, Object.fromEntries(entries));
  return res.status(200).json({ taskId: PREFIX + id, provider: 'comfyui' });
}

async function status(req, res, user) {
  const taskId = String(req.query?.taskId || '');
  const id = taskId.startsWith(PREFIX) ? taskId.slice(PREFIX.length) : '';
  const workspace = getWorkspace();
  const task = (workspace.setting(TASKS) || {})[id];
  if (!id || !task || task.userId !== user.id) return fail(res, 404, 'This local video task is not known to this workspace.');
  const key = `${user.id}/local-video/${id}.mp4`;
  const saved = (() => { try { return fs.existsSync(workspace.mediaPath(key)); } catch { return false; } })();
  if (saved) return res.status(200).json({ status: 'SUCCEEDED', output: [workspace.mediaUrl(key)], duration: task.duration, actualCostUsd: 0 });
  let state;
  try { state = await readComfyPrompt(task.origin, id); }
  catch (cause) { return fail(res, 503, cause?.message || 'ComfyUI is unavailable.', { retryable: true }); }
  if (state.state === 'failed') return res.status(200).json({ status: 'FAILED', error: state.error });
  if (state.state !== 'done') {
    // ComfyUI's HTTP API has no step progress; show queued vs. rendering.
    const elapsed = (Date.now() - task.createdAt) / 1000;
    return res.status(200).json({ status: 'RUNNING', progress: state.state === 'pending' ? 0.05 : Math.min(0.95, 0.1 + elapsed / 1800) });
  }
  const file = state.files.find(item => /\.(mp4|webm|mov)$/i.test(item.filename));
  if (!file) return res.status(200).json({ status: 'FAILED', error: 'ComfyUI finished without a video file. Update ComfyUI and try again.' });
  try {
    const bytes = await readComfyFile(task.origin, file, MAX_VIDEO);
    const result = await workspace.upload(key, bytes, { upsert: true });
    if (result?.error) throw new Error('save');
  } catch { return fail(res, 503, 'The finished clip could not be saved yet.', { retryable: true }); }
  return res.status(200).json({ status: 'SUCCEEDED', output: [workspace.mediaUrl(key)], duration: task.duration, actualCostUsd: 0 });
}

export default async function localVideoRoute(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const user = await requireUser(req, res);
  if (!user) return;
  if (req.method === 'POST') return submit(req, res, user);
  if (req.method === 'GET') return status(req, res, user);
  return fail(res, 405, 'Method not allowed');
}
