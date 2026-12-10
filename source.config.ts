import { defineConfig, defineDocs } from 'fumadocs-mdx/config';

export const docs = defineDocs({
  dir: 'content/docs',
  // Only folder metadata belongs to the page tree; project JSON datasets do not.
  meta: { files: ['**/meta.json'] },
  docs: {
    async: true,
    // Exclude Obsidian's Excalidraw plugin companion files (*.excalidraw.md).
    // They hold compressed drawing data with no `title` frontmatter, so
    // fumadocs' page schema rejects them if treated as regular doc pages.
    files: ['**/*.md', '**/*.mdx', '!**/*.excalidraw.md'],
  },
});

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      fallbackLanguage: 'json',
      langAlias: {
        'compressed-json': 'text',
      },
    },
    remarkImageOptions: {
      useImport: false,
      external: false,
    },
  },
});
