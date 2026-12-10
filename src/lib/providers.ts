/** First route is the default. Explicit Auto chooses a configured route before
 * submission; accepted work stays pinned to its original provider. */
export type AIProvider = 'openai' | 'openrouter' | 'anthropic' | 'gemini' | 'fal' | 'evolink' | 'local' | 'comfyui';
/** Historical receipts can name a provider that no longer accepts submissions. */
export type StoredAIProvider = AIProvider | 'codex';
export type ProviderChoice = AIProvider | 'auto' | 'off';
export const PROVIDER_LABELS: Record<StoredAIProvider, string> = {
  openai: 'OpenAI', openrouter: 'OpenRouter', anthropic: 'Anthropic', gemini: 'Google Gemini', fal: 'fal.ai', evolink: 'EvoLink', local: 'Local model', comfyui: 'ComfyUI (this computer)', codex: 'ChatGPT plan (Codex)',
};
export const PROVIDER_KEYS: Record<AIProvider, string> = {
  openai: 'OPENAI_API_KEY', openrouter: 'OPENROUTER_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY', fal: 'FAL_KEY', evolink: 'EVOLINK_API_KEY',
  // Not a secret: the desktop server sets it when a local model is selected.
  local: 'LOCAL_TEXT_MODEL',
  comfyui: 'LOCAL_COMFY_ORIGIN',
};
/** Providers that run on this computer; only the desktop workspace offers them. */
export const LOCAL_PROVIDERS: readonly AIProvider[] = ['local', 'comfyui'];
/** Runs on this computer through Ollama or LM Studio. Desktop workspace only. */
export const LOCAL_TEXT_MODEL_ID = 'local-text';
export const LOCAL_IMAGE_MODEL_ID = 'local-image';
export const LOCAL_VIDEO_MODEL_ID = 'local-video';
export const LOCAL_ONLY_MODELS: readonly string[] = [LOCAL_TEXT_MODEL_ID, LOCAL_IMAGE_MODEL_ID, LOCAL_VIDEO_MODEL_ID];
export const MODEL_ROUTES: Record<string, readonly AIProvider[]> = {
  'gpt-image-2.6-sunburst': ['fal', 'openai'],
  'seedream-5.5': ['fal'],
  'gemini-3-pro-image-preview': ['fal', 'gemini', 'openrouter'],
  'gemini-nano-banana-2.1': ['fal', 'gemini', 'openrouter'],
  'gemini-nano-banana-3': ['fal'],
  'claude-opus-5.5': ['fal', 'evolink', 'anthropic', 'openrouter'],
  'gpt-6.2-sol': ['fal', 'evolink', 'openai', 'openrouter'],
  'gemini-4-hydrogen': ['fal', 'evolink', 'gemini', 'openrouter'],
  'gemini-4-neon': ['fal', 'evolink', 'gemini', 'openrouter'],
  'seedance-2.5': ['fal', 'evolink', 'openrouter'],
  'minimax-h3': ['fal', 'evolink'],
  'gemini-omni-1.2-flash': ['fal'],
  'happy-wan': ['fal'],
  'magi-2': ['evolink'],
  [LOCAL_TEXT_MODEL_ID]: ['local'],
  [LOCAL_IMAGE_MODEL_ID]: ['comfyui'],
  [LOCAL_VIDEO_MODEL_ID]: ['comfyui'],
};
export const isProviderChoice = (model: string, choice: unknown): choice is ProviderChoice => (
  typeof model === 'string' && Object.hasOwn(MODEL_ROUTES, model) && (choice === 'auto' || choice === 'off' || MODEL_ROUTES[model].includes(choice as AIProvider))
);
export type ProviderPreferences = Record<string, ProviderChoice>;
export interface ProviderSettings {
  preferences: ProviderPreferences; // Effective for generation and model pickers.
  personal: ProviderPreferences;
  policy: ProviderPreferences;
  canManage: boolean;
}
export function parseHostedProviderSettings(data: unknown): ProviderSettings {
  if (!data || typeof data !== 'object' || !('canManage' in data) || typeof data.canManage !== 'boolean'
      || !('preferences' in data) || !('personal' in data) || !('policy' in data)) throw new Error('Invalid workspace provider settings.');
  const policy = parseProviderPreferences(data.policy);
  if (Object.values(policy).some(choice => choice === 'auto')) throw new Error('Invalid workspace provider policy.');
  return { preferences:parseProviderPreferences(data.preferences),personal:parseProviderPreferences(data.personal),policy,canManage:data.canManage };
}
/** Retain a person's explicit pins when upgrading the public text catalog. */
export const upgradeModelId = (model: string): string => {
  switch (model) {
    case 'anthropic/claude-opus-5.5': return 'claude-opus-5.5';
    case 'gpt-6.1-sol': return 'gpt-6.2-sol';
    case 'gemini-3.8-flash': return 'gemini-4-hydrogen';
    default: return model;
  }
};
export function upgradeProviderPreferences(data: unknown): ProviderPreferences {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const upgraded: ProviderPreferences = {};
  for (const [id, choice] of Object.entries(data)) {
    const model = upgradeModelId(id);
    if (isProviderChoice(model, choice) && (model === id || !Object.hasOwn(upgraded, model))) upgraded[model] = choice;
  }
  return upgraded;
}
export function parseProviderPreferences(data: unknown): ProviderPreferences {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid provider preferences.');
  // During a rolling upgrade the database may still return obsolete rows.
  // Never apply them to a different model or discard any current policy.
  let active = data as Record<string, unknown>;
  if (Object.hasOwn(active, 'gpt-image-2.5-sunburst') || Object.hasOwn(active, 'seedance-2.0')) {
    active = { ...active };
    delete active['gpt-image-2.5-sunburst'];
    delete active['seedance-2.0'];
  }
  if (Object.entries(active).some(([model, choice]) => !isProviderChoice(model, choice))) throw new Error('Invalid provider preferences.');
  return active as ProviderPreferences;
}
export type ProviderAvailability = Partial<Record<AIProvider, boolean>>;
const localSetupMessage = (provider: AIProvider) => provider === 'comfyui'
  ? 'Start ComfyUI and choose a model in AI settings → Local models. No API key is needed.'
  : 'Choose a local model in AI settings → Local models. No API key is needed.';
export function resolveProvider(model: string, choice: unknown, available: ProviderAvailability): AIProvider {
  const routes = MODEL_ROUTES[model];
  if (!Array.isArray(routes)) throw new Error('Unsupported model.');
  if (choice === 'off') throw new Error('This model is turned off in AI settings.');
  choice ??= routes[0];
  if (choice !== 'auto') {
    if (!routes.includes(choice as AIProvider)) throw new Error('This provider does not serve the selected model.');
    if (LOCAL_PROVIDERS.includes(choice as AIProvider) && !available[choice as AIProvider]) throw new Error(localSetupMessage(choice as AIProvider));
    if (!available[choice as AIProvider]) throw new Error(`Add your ${PROVIDER_LABELS[choice as AIProvider]} key in Provider keys, or choose Auto in AI settings.`);
    return choice as AIProvider;
  }
  const selected = routes.find(provider => available[provider]);
  if (!selected && routes.length === 1 && LOCAL_PROVIDERS.includes(routes[0])) throw new Error(localSetupMessage(routes[0]));
  if (!selected) throw new Error(`This model needs ${routes.map(provider => PROVIDER_LABELS[provider]).join(' or ')}. Add one key in Provider keys; the other keys are optional.`);
  return selected;
}

// Keeps the saved text model when it can run, otherwise falls back to the
// local text model when one is ready. Used only on the desktop app.
export function pickTextModel(model: string, preferences: Partial<Record<string, unknown>>, available: ProviderAvailability): string {
  try { resolveProvider(model, preferences[model], available); return model; } catch { /* try the local model */ }
  if (preferences[LOCAL_TEXT_MODEL_ID] === 'off' || !available.local) return model;
  return LOCAL_TEXT_MODEL_ID;
}

export const OPENROUTER_MODELS: Record<string, string> = {
  'gemini-3-pro-image-preview': 'google/gemini-3-pro-image',
  'gemini-nano-banana-2.1': 'google/gemini-nano-banana-2.1',
  'gpt-6.2-sol': 'openai/gpt-6.2-sol', 'gemini-4-hydrogen': 'google/gemini-4-hydrogen', 'gemini-4-neon': 'google/gemini-4-neon',
  'claude-opus-5.5': 'anthropic/claude-opus-5.5',
  'seedance-2.5': 'bytedance/seedance-2.5',
};
