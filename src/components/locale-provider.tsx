'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { LOCALE_COOKIE, pick, type Locale } from '@/lib/i18n';

type LocaleContextValue = {
  locale: Locale;
  setLocale: (next: Locale) => void;
};

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  setLocale: () => {},
});

export function LocaleProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    try {
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
      document.documentElement.lang = next === 'en' ? 'en' : 'zh-CN';
    } catch {
      // ignore cookie errors in restricted contexts
    }
  };

  return <LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext).locale;
}

export function useLocaleControls() {
  return useContext(LocaleContext);
}

export function usePick() {
  const locale = useLocale();
  return <T,>(zh: T, en: T): T => pick(locale, zh, en);
}
