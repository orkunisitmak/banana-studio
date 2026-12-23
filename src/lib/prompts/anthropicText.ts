// Server-safe definitions for the direct Anthropic route of Claude Opus 5.5.
// https://platform.claude.com/docs/en/about-claude/models/overview
export const ANTHROPIC_MODELS: Record<string, string> = {
  'claude-opus-5.5': 'claude-opus-5-5',
};

/** Anthropic reports cache reads/writes separately from uncached input.
 * Claude Opus 5.5 list prices per million tokens: input $4, cache write (5 min) $5,
 * cache read $0.20, output $20. Returns null when a fallback model served the turn. */
export const calculateAnthropicTextCost = (usage: any, servedModel?: string): number | null => {
  if (servedModel && servedModel !== 'claude-opus-5-5') return null;
  const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const input = usage?.input_tokens;
  const output = usage?.output_tokens;
  const writes = usage?.cache_creation_input_tokens ?? 0;
  const reads = usage?.cache_read_input_tokens ?? 0;
  if (![input, output, writes, reads].every(valid)) return null;
  return (input * 4 + writes * 5 + reads * 0.2 + output * 20) / 1_000_000;
};

export const anthropicErrorMessage = (status?: number): string => {
  if (status === 401 || status === 403) return 'Anthropic refused the API key or access to this model. Contact your administrator.';
  if (status === 402) return 'The Anthropic account is out of credit. An administrator needs to add credit.';
  if (status === 429 || status === 503 || status === 529) return 'The text model is busy or its request limit is reached. Try again shortly.';
  if (status === 400 || status === 413 || status === 422) return 'Anthropic could not accept this request. Check the prompt, the references and the account credit.';
  return 'The text model request was not completed. Check the recorded usage before trying again.';
};
