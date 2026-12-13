// Server-safe OpenAI definitions. Keep browser preferences and the app's types
// module out of the function's runtime dependency graph.
export const OPENAI_TEXT_MODEL = 'gpt-6.2-sol' as const;
export const ASTRA_TEXT_MODEL = 'gpt-6.3-astra' as const;

// Standard USD per million tokens, including reasoning tokens in output.
// https://developers.openai.com/api/docs/models/gpt-6.2-sol
// https://developers.openai.com/api/docs/models/gpt-6.3-astra
// https://developers.openai.com/api/docs/guides/prompt-caching
const OPENAI_TEXT_MODELS = {
  [OPENAI_TEXT_MODEL]: { label: 'GPT-6.2 Sol', input: 2, cached: 0.1, write: 2.5, output: 10 },
  [ASTRA_TEXT_MODEL]: { label: 'GPT-6.3 Astra', input: 8, cached: 0.4, write: 10, output: 40 },
} as const;
export type OpenAITextModel = keyof typeof OPENAI_TEXT_MODELS;
export const isOpenAITextModel = (value: unknown): value is OpenAITextModel =>
  typeof value === 'string' && Object.hasOwn(OPENAI_TEXT_MODELS, value);
export const getOpenAITextModelLabel = (model: OpenAITextModel): string => OPENAI_TEXT_MODELS[model].label;

export const OPENAI_REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type OpenAIReasoningEffort = typeof OPENAI_REASONING_EFFORTS[number];
export const DEFAULT_OPENAI_REASONING: OpenAIReasoningEffort = 'high';
export const isOpenAIReasoningEffort = (value: unknown): value is OpenAIReasoningEffort =>
  OPENAI_REASONING_EFFORTS.some(effort => effort === value);

const isTokenCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

export const calculateOpenAITextCost = (usage: unknown, model: OpenAITextModel): number | null => {
  if (!isOpenAITextModel(model) || !usage || typeof usage !== 'object'
      || !('input_tokens' in usage) || !('output_tokens' in usage)) return null;
  const rates = OPENAI_TEXT_MODELS[model];
  const input = usage.input_tokens;
  const output = usage.output_tokens;
  const details = 'input_tokens_details' in usage && typeof usage.input_tokens_details === 'object'
    ? usage.input_tokens_details : null;
  const cached = details && 'cached_tokens' in details ? details.cached_tokens ?? 0 : 0;
  const writes = details && 'cache_write_tokens' in details ? details.cache_write_tokens ?? 0 : 0;
  if (!isTokenCount(input) || !isTokenCount(output) || !isTokenCount(cached) || !isTokenCount(writes) || cached + writes > input) return null;
  const longContext = input > 272_000;
  const inputCost = (input - cached - writes) * rates.input + cached * rates.cached + writes * rates.write;
  return (inputCost * (longContext ? 2 : 1) + output * rates.output * (longContext ? 1.5 : 1)) / 1_000_000;
};
