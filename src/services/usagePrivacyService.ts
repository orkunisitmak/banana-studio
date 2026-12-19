import { supabase } from './authService';

export const USAGE_PROMPT_RETENTION_DAYS = 30;
export const USAGE_RAW_RETENTION_DAYS = 400;
export const PROVIDER_TASK_RETENTION_DAYS = 365;

export const anonymizeMyUsagePrompts = async (): Promise<number> => {
  const { data, error } = await supabase.rpc('anonymize_my_usage_prompt');
  if (error) {
    if (error.code === 'PGRST202') {
      throw new Error('Usage data controls are not installed in this workspace yet. Apply the latest database migration.');
    }
    throw new Error('Your usage prompt excerpts could not be anonymized. Try again.');
  }
  const count = typeof data === 'number' ? data : Number(data);
  if (!Number.isInteger(count) || count < 0) {
    throw new Error('The usage data change could not be confirmed. Refresh and try again.');
  }
  return count;
};
