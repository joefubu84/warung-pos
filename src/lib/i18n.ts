import { useEffect, useState } from 'react';

export type AppLang = 'ms' | 'en';

const LANG_STORAGE_KEY = 'warung_lang';

export function getStoredLang(): AppLang {
  if (typeof localStorage === 'undefined') return 'ms';
  const val = localStorage.getItem(LANG_STORAGE_KEY);
  return val === 'en' ? 'en' : 'ms';
}

export function setStoredLang(lang: AppLang): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LANG_STORAGE_KEY, lang);
  window.dispatchEvent(new CustomEvent('warung_lang_updated', { detail: lang }));
}

export function useAppLang(): [AppLang, (lang: AppLang) => void] {
  const [lang, setLang] = useState<AppLang>(getStoredLang);

  useEffect(() => {
    const onUpdate = () => setLang(getStoredLang());
    window.addEventListener('warung_lang_updated', onUpdate);
    return () => window.removeEventListener('warung_lang_updated', onUpdate);
  }, []);

  return [
    lang,
    (next: AppLang) => {
      setStoredLang(next);
      setLang(next);
    },
  ];
}

export const NAV_LABELS: Record<string, { ms: string; en: string }> = {
  '/counter': { ms: 'Kaunter', en: 'Counter' },
  '/inventory': { ms: 'Stok', en: 'Inventory' },
  '/menu': { ms: 'Menu', en: 'Menu' },
  '/orders': { ms: 'Pesanan', en: 'Orders' },
  '/kitchen': { ms: 'Dapur', en: 'Kitchen' },
  '/loyalty': { ms: 'Ganjaran', en: 'Loyalty' },
  '/dashboard': { ms: 'Laporan', en: 'Dashboard' },
  '/cash': { ms: 'Tunai', en: 'Cash' },
  '/tables': { ms: 'Meja', en: 'Tables' },
  '/settings': { ms: 'Tetapan', en: 'Settings' },
};
