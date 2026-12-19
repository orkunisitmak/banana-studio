import React, { useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import {
  anonymizeMyUsagePrompts,
  PROVIDER_TASK_RETENTION_DAYS,
  USAGE_PROMPT_RETENTION_DAYS,
  USAGE_RAW_RETENTION_DAYS,
} from '../services/usagePrivacyService';

export function UsageDataControls() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const anonymize = async () => {
    if (busy) return;
    if (typeof window !== 'undefined' && !window.confirm('Remove prompt text from all of your usage records? Billing totals and model counts stay unchanged.')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const count = await anonymizeMyUsagePrompts();
      setMessage(count === 0 ? 'No prompt excerpts were stored.' : `${count} usage record${count === 1 ? '' : 's'} anonymized.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your usage prompt excerpts could not be anonymized.');
    } finally {
      setBusy(false);
    }
  };
  return <section aria-labelledby="usage-data-retention-title" className="space-y-3 border-t border-white/10 pt-5">
    <h3 id="usage-data-retention-title" className="flex items-center gap-2 text-sm font-semibold text-white">
      <ShieldCheck size={16} /> Usage data and retention
    </h3>
    <p className="text-xs leading-relaxed text-gray-400">
      Usage records keep the model, action, image count, estimated cost, date and up to 500 characters of prompt text.
      They power billing totals and monthly spending limits. Prompt excerpts are removed automatically after {USAGE_PROMPT_RETENTION_DAYS} days;
      raw usage rows are deleted after {USAGE_RAW_RETENTION_DAYS} days, keeping only daily cost totals.
      Provider task IDs are kept for {PROVIDER_TASK_RETENTION_DAYS} days when no saved generation references them.
    </p>
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={anonymize}
        disabled={busy}
        className="flex min-h-9 items-center gap-2 rounded-lg border border-gray-700 px-3 py-2 text-xs font-medium text-gray-200 transition-colors hover:border-violet-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
        Anonymize my prompt excerpts
      </button>
      {message && <p role="status" className="text-xs text-emerald-300">{message}</p>}
    </div>
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
  </section>;
}
