import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { yihuimindConfig } from '@/lib/config';

export const baseOptions: BaseLayoutProps = {
  nav: {
    title: yihuimindConfig.brand.name,
    url: '/',
    transparentMode: 'none',
  },
  links: [
    {
      type: 'main',
      text: '首页',
      url: '/',
      active: 'url',
    },
    {
      type: 'main',
      text: '文档库',
      url: '/docs',
      active: 'nested-url',
    },
    {
      type: 'main',
      text: 'Agent Skills',
      url: '/skills',
      active: 'nested-url',
    },
  ],
  searchToggle: {
    enabled: true,
    full: { 'aria-label': '搜索文档与 Skills' },
  },
  themeSwitch: {
    enabled: false,
  },
};
