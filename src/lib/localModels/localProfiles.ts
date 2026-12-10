import { BUILTIN_PROFILES, sanitizeProfile, type DiffusionProfile } from './profiles';

/** The profiles of the selected local image and video models, read from the
 * desktop server so the prompt director writes for the model in use. */
export interface LocalProfiles { image: DiffusionProfile; video: DiffusionProfile }
const FALLBACK: LocalProfiles = { image: BUILTIN_PROFILES.sdxl, video: BUILTIN_PROFILES['wan22-5b'] };

let cached: { at: number; value: Promise<LocalProfiles> } | null = null;
let listening = false;

async function load(): Promise<LocalProfiles> {
  try {
    const response = await fetch('/api/local-comfy?profiles=1', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return FALLBACK;
    const { profiles } = await response.json();
    return {
      image: profiles?.image ? sanitizeProfile(profiles.image, BUILTIN_PROFILES[profiles.image.family as keyof typeof BUILTIN_PROFILES] ?? BUILTIN_PROFILES.sdxl) : FALLBACK.image,
      video: profiles?.video ? sanitizeProfile(profiles.video, BUILTIN_PROFILES['wan22-5b']) : FALLBACK.video,
    };
  } catch { return FALLBACK; }
}

export function getLocalProfiles(): Promise<LocalProfiles> {
  // A newly selected model changes the profile; read it again then.
  if (!listening && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    listening = true; window.addEventListener('banana-local-model-changed', () => { cached = null; });
  }
  if (!cached || Date.now() - cached.at > 15_000) cached = { at: Date.now(), value: load() };
  return cached.value;
}
