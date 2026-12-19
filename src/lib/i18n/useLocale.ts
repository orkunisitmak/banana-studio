import { useEffect, useState } from 'react';
import { getLocale, subscribeLocale, type Locale } from './locale';

/** Subscribe a React tree to the active interface language. */
export const useLocale = (): Locale => {
  const [locale, setLocaleState] = useState<Locale>(getLocale);
  useEffect(() => subscribeLocale(setLocaleState), []);
  return locale;
};
