import './global.css';

import { AntdRegistry } from '@ant-design/nextjs-registry';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { GlobalHotkeys } from '@/components/global-hotkeys';
import { LocaleProvider } from '@/components/locale-provider';
import { PwaRegister } from '@/components/pwa-register';
import { getEnabledModules, getPublicBaseUrl, yihuimindConfig } from '@/lib/config';
import { getRequestLocale } from '@/lib/i18n-server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  metadataBase: new URL(getPublicBaseUrl()),
  title: {
    default: yihuimindConfig.brand.name,
    template: `%s | ${yihuimindConfig.brand.name}`,
  },
  description: yihuimindConfig.brand.description,
  manifest: '/manifest.webmanifest',
  applicationName: yihuimindConfig.brand.name,
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: yihuimindConfig.brand.shortName,
  },
  icons: {
    icon: '/icon.svg',
    apple: '/icon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#f5f5f3',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const modules = getEnabledModules();
  const locale = await getRequestLocale();
  return (
    <html lang={locale === 'en' ? 'en' : 'zh-CN'} suppressHydrationWarning>
      <head>
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('yihuimind-sidebar-collapsed')==='1'||localStorage.getItem('ym-sidebar-collapsed')==='1')document.documentElement.dataset.sidebarCollapsed='true'}catch(e){}",
          }}
        />
      </head>
      <body
        className="relative flex min-h-screen flex-col font-sans antialiased"
        suppressHydrationWarning
      >
        <AntdRegistry>
          <RootProvider>
            <LocaleProvider initialLocale={locale}>
              <div className="isolate relative flex min-h-svh flex-col">{children}</div>
              <GlobalHotkeys modules={modules} />
            </LocaleProvider>
          </RootProvider>
        </AntdRegistry>
        <PwaRegister />
      </body>
    </html>
  );
}
