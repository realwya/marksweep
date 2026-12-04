import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  detectDefaultLocale,
  formatLocaleTime,
  formatMsg,
  LOCALE_STORAGE_KEY,
  messages,
  normalizeLocale,
  type Locale,
  type Messages,
} from './messages';

interface I18nContextValue {
  locale: Locale;
  toggleLocale: () => void;
  t: Messages;
  fmt: typeof formatMsg;
  formatTime: (ts: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(detectDefaultLocale);

  useEffect(() => {
    chrome.storage.local.get(LOCALE_STORAGE_KEY).then((res) => {
      const saved = normalizeLocale(res[LOCALE_STORAGE_KEY]);
      if (saved) setLocale(saved);
    }).catch(() => {});

    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const next = area === 'local' ? normalizeLocale(changes[LOCALE_STORAGE_KEY]?.newValue) : null;
      if (next) setLocale(next);
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale]);

  const toggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: Locale = prev === 'zh' ? 'en' : 'zh';
      chrome.storage.local.set({ [LOCALE_STORAGE_KEY]: next }).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, toggleLocale, t: messages[locale], fmt: formatMsg, formatTime: (ts) => formatLocaleTime(ts, locale) }),
    [locale, toggleLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
