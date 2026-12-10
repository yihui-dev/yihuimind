'use client';

import { useRouter } from 'next/navigation';
import { useLocaleControls } from './locale-provider';

export function LocaleSwitcher() {
  const router = useRouter();
  const { locale, setLocale } = useLocaleControls();
  const next = locale === 'en' ? 'zh' : 'en';

  return (
    <button
      type="button"
      onClick={() => {
        setLocale(next);
        router.refresh();
      }}
      className="hub-sidebar-trash font-mono text-[11px] font-semibold tracking-tight"
      title={
        locale === 'en'
          ? 'Switch back to Chinese (default) — English UI is in Beta'
          : '切换为英文界面（Beta 进行中）'
      }
      aria-label={locale === 'en' ? 'Switch language to Chinese' : '切换语言为英文（Beta）'}
    >
      {locale === 'en' ? '中' : 'EN'}
    </button>
  );
}
