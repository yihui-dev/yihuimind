// @ts-nocheck -- exercises the plain-JS extension inside a VM with loosely typed browser mocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildFirefoxExtension } from '../../scripts/build-x-bookmarks-firefox.mjs';

const sourceDirectory = fileURLToPath(new URL('../../extensions/x-bookmarks/', import.meta.url));
const sourceManifestPath = path.join(sourceDirectory, 'manifest.json');

async function withFirefoxPackage(check) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'ym-bookmarks-firefox-test-'));
  try {
    const sourceBefore = await readFile(sourceManifestPath, 'utf8');
    const result = await buildFirefoxExtension(path.join(temporary, 'firefox'));
    const manifest = JSON.parse(
      await readFile(path.join(result.directory, 'manifest.json'), 'utf8'),
    );
    assert.deepEqual(result.manifest, manifest);
    await check({ ...result, manifest, source: JSON.parse(sourceBefore) });
    assert.equal(
      await readFile(sourceManifestPath, 'utf8'),
      sourceBefore,
      'building Firefox must not rewrite the Chrome source manifest',
    );
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

test('Firefox package uses a persistent MV2 module background and preserves the Chrome source', async () => {
  await withFirefoxPackage(({ manifest, source }) => {
    assert.equal(source.manifest_version, 3);
    assert.equal(source.background.service_worker, 'background.js');
    assert.equal(manifest.manifest_version, 2);
    assert.deepEqual(manifest.background, {
      scripts: ['background.js', 'firefox-launch.js'],
      type: 'module',
      persistent: true,
    });
    assert.deepEqual(manifest.browser_action, { default_title: source.action.default_title });
    assert.equal('action' in manifest, false);
    assert.equal('host_permissions' in manifest, false);
    assert.deepEqual(manifest.browser_specific_settings, source.browser_specific_settings);
    assert.equal(manifest.name, source.name);
    assert.equal(manifest.version, source.version);
  });
});

test('Firefox package retains the same permissions and MAIN-world interception scope', async () => {
  await withFirefoxPackage(({ manifest, source }) => {
    const expected = [...new Set([...source.permissions, ...source.host_permissions])].sort();
    assert.deepEqual([...manifest.permissions].sort(), expected);
    assert.deepEqual(manifest.content_scripts, source.content_scripts);
    const mainScripts = manifest.content_scripts.filter((script) => script.world === 'MAIN');
    assert.equal(mainScripts.length, 1);
    assert.deepEqual(mainScripts[0].matches, ['https://x.com/*']);
    assert.deepEqual(mainScripts[0].js, ['page-bridge.js']);
    assert.equal(mainScripts[0].run_at, 'document_start');
    assert.equal(manifest.permissions.includes('<all_urls>'), false);
    assert.equal(manifest.permissions.includes('cookies'), false);
    assert.equal(manifest.permissions.includes('webRequest'), false);
  });
});

test('Firefox package contains the popup, bridge and module dependencies with unchanged source bytes', async () => {
  await withFirefoxPackage(async ({ directory }) => {
    const dependencies = [
      'background.js',
      'parser.js',
      'page-bridge.js',
      'content.js',
      'popup.html',
      'popup.js',
      'popup.css',
    ];
    assert.deepEqual(
      (await readdir(directory)).sort(),
      ['manifest.json', 'firefox-launch.js', ...dependencies].sort(),
    );
    for (const file of dependencies) {
      assert.deepEqual(
        await readFile(path.join(directory, file)),
        await readFile(path.join(sourceDirectory, file)),
        file,
      );
    }
  });
});

test('Firefox control tab starts collection against the original X tab, not itself', async () => {
  await withFirefoxPackage(async ({ directory }) => {
    let click;
    let opened;
    const base = 'moz-extension://12345678-1234-4abc-8def-123456789abc/';
    vm.runInNewContext(await readFile(path.join(directory, 'firefox-launch.js'), 'utf8'), {
      browser: {
        browserAction: {
          onClicked: {
            addListener: (fn) => {
              click = fn;
            },
          },
        },
        runtime: { getURL: (file) => base + file },
        tabs: {
          create: async (options) => {
            opened = options.url;
          },
        },
      },
    });
    await click({ id: 14 });
    assert.equal(opened, base + 'popup.html#tab=14');
    const elements = new Map();
    const messages = [];
    vm.runInNewContext(await readFile(path.join(directory, 'popup.js'), 'utf8'), {
      location: new URL(opened),
      URLSearchParams,
      document: {
        getElementById: (id) => {
          if (!elements.has(id))
            elements.set(id, {
              addEventListener: (_, fn) => {
                elements.get(id).click = fn;
              },
            });
          return elements.get(id);
        },
      },
      browser: {
        runtime: {
          sendMessage: async (message) => {
            messages.push(message);
            return { status: 'idle', message: 'ready' };
          },
        },
        storage: { local: { get: async () => ({}), set: async () => {} } },
        tabs: {
          query: () => {
            throw new Error('Must not use the active control tab as the source');
          },
        },
      },
      setInterval: () => {},
    });
    await elements.get('incremental').click();
    assert.equal(messages.find((message) => message.type === 'START').tabId, 14);
  });
});
