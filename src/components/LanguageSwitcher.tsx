import React from 'react';
import { getLocale, normalizeLocale, setLocale, t, type Locale } from '../lib/i18n/locale';

interface LanguageSwitcherProps {
  locale?: Locale;
  onChange?: (locale: Locale) => void;
  compact?: boolean;
  className?: string;
}

/** Dependency-free language selector used in navigation and settings. */
export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ locale, onChange, compact = false, className = '' }) => {
  const current = locale ?? getLocale();
  const selectId = React.useId?.();
  return (
    <label className={`inline-flex items-center gap-2 text-xs text-gray-300 ${className}`}>
      <span className={compact ? 'sr-only' : 'text-gray-400'}>{t('language.label')}</span>
      <select
        id={selectId}
        aria-label={t('language.select')}
        value={current}
        onChange={event => {
          const next = normalizeLocale(event.target.value);
          if (!next) return;
          setLocale(next);
          onChange?.(next);
        }}
        className="rounded-lg border border-white/10 bg-[#161b22] px-2 py-1.5 text-xs text-gray-200 outline-none transition-colors hover:border-white/20 focus:border-violet-400"
      >
        <option value="en">{t('language.en')}</option>
        <option value="tr">{t('language.tr')}</option>
      </select>
    </label>
  );
};
