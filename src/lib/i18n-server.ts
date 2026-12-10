import { cookies } from 'next/headers';
import { getWorkspaceLocale, normalizeLocale } from './config';
import { LOCALE_COOKIE, type Locale } from './i18n';

export async function getRequestLocale(): Promise<Locale> {
  try {
    const store = await cookies();
    const raw = store.get(LOCALE_COOKIE)?.value;
    if (raw === 'en' || raw === 'zh') return raw;
  } catch {
    // Outside request context (e.g. build/tests)
  }
  return normalizeLocale(getWorkspaceLocale());
}
