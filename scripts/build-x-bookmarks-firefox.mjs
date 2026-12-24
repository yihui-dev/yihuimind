#!/usr/bin/env node
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = path.join(repository, 'extensions/x-bookmarks');

// Firefox still supports MV2 persistent background pages. A dedicated package
// keeps the paced sync alive without changing Chrome's MV3 service worker.
export async function buildFirefoxExtension(
  outputDirectory = path.join(repository, 'dist/x-bookmarks-firefox'),
) {
  const directory = path.resolve(outputDirectory);
  if (directory === sourceDirectory || sourceDirectory.startsWith(`${directory}${path.sep}`)) {
    throw new Error('Firefox output must not overwrite the shared extension source');
  }
  const original = JSON.parse(await readFile(path.join(sourceDirectory, 'manifest.json'), 'utf8'));
  const { action, host_permissions = [], background, ...shared } = original;
  const manifest = {
    ...shared,
    manifest_version: 2,
    permissions: [...new Set([...original.permissions, ...host_permissions])],
    background: {
      scripts: [...background.scripts, 'firefox-launch.js'],
      type: background.type,
      persistent: true,
    },
    browser_action: { default_title: action.default_title },
  };
  const popup = await readFile(path.join(sourceDirectory, action.default_popup), 'utf8');
  const backgroundSource = await readFile(
    path.join(sourceDirectory, background.scripts[0]),
    'utf8',
  );
  const dependencies = new Set([
    action.default_popup,
    ...background.scripts,
    ...original.content_scripts.flatMap((script) => [...(script.js ?? []), ...(script.css ?? [])]),
    ...Array.from(popup.matchAll(/(?:src|href)="([^":]+\.(?:js|css))"/g), (match) => match[1]),
    ...Array.from(backgroundSource.matchAll(/from ['"]\.\/([^'"]+)['"]/g), (match) => match[1]),
  ]);
  for (const file of dependencies) {
    if (path.isAbsolute(file) || file.split(/[\\/]/).includes('..'))
      throw new Error(`Unsafe extension dependency: ${file}`);
  }
  await mkdir(directory, { recursive: true });
  for (const file of dependencies) {
    const destination = path.join(directory, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(sourceDirectory, file), destination);
  }
  await writeFile(
    path.join(directory, 'firefox-launch.js'),
    `// Keep the control surface open independently of the X source tab.\nconst api = globalThis.browser;\napi.browserAction.onClicked.addListener(async tab => {\n  if (!Number.isInteger(tab.id)) return;\n  await api.tabs.create({ url: api.runtime.getURL('popup.html') + '#tab=' + tab.id });\n});\n`,
  );
  await writeFile(path.join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { directory, manifest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildFirefoxExtension();
  console.log(`Firefox ${result.manifest.version} package ready: ${result.directory}`);
  console.log(
    'Load its manifest.json with Firefox about:debugging. This command does not install or start syncing.',
  );
}
