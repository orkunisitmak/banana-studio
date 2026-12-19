import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { TextModelSettings } from './TextModelSettings';
import { ProviderRoutingSettings } from './ProviderRoutingSettings';
import { SpendingLimitSettings } from './SpendingLimitSettings';
import { LanguageSwitcher } from './LanguageSwitcher';
import { t, type Locale } from '../lib/i18n/locale';

export { useSpendingStatus } from './SpendingLimitSettings';

/** Modal dialog hosting AI text model, spending limit, and provider routing settings. */
export function WorkspaceSettingsDialog({ open, onClose, locale, onLocaleChange }: {
  open: boolean;
  onClose: () => void;
  locale?: Locale;
  onLocaleChange?: (locale: Locale) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
    if (!open && element?.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      aria-labelledby="local-ai-settings"
      className="max-h-[85vh] w-[calc(100%-3rem)] max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-[#161b22] p-0 text-white backdrop:bg-black/75"
    >
      <section className="p-6">
        <div className="mb-6 flex items-center justify-between">
          <h2 id="local-ai-settings" className="text-lg font-semibold">{t('settings.title')}</h2>
          <button autoFocus type="button" aria-label={t('settings.close')} onClick={onClose} className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-white/5 hover:text-white">
            <X size={20} />
          </button>
        </div>
        {open && <>
          <fieldset className="mb-6 min-w-0">
            <legend className="mb-1 text-sm font-semibold text-white">{t('language.title')}</legend>
            <p className="mb-2 text-xs text-gray-500">{t('language.description')}</p>
            <LanguageSwitcher locale={locale} onChange={onLocaleChange} />
          </fieldset>
          <TextModelSettings /><SpendingLimitSettings /><ProviderRoutingSettings />
        </>}
      </section>
    </dialog>
  );
}
