// @ts-nocheck -- exercises the plain-JS extension inside a VM with loosely typed browser mocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, mkdir, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import {
  bookmarkCheckpoint,
  applyBookmarkBatch,
  emptyBookmarkStore,
  normalizeBookmark,
  isLocalBookmarkRequest,
  bookmarkOriginAllowed,
  bookmarkCallerAllowed,
} from '../../src/lib/x-bookmarks';
import { parseBookmarkPage } from '../../extensions/x-bookmarks/parser.js';

import { readBookmarkStore, saveBookmarkBatch } from '../../src/lib/x-bookmarks-store';

const item = (id = '123') => ({
  id,
  url: `https://x.com/test/status/${id}`,
  author: 'Test',
  text: '中文收藏正文',
  images: [],
  publishedAt: null,
});
const batch = (items, extra = {}) => ({
  account: 'Alex_builds',
  runId: 'test-run',
  mode: 'full',
  status: 'running',
  cursor: 'next-page',
  items,
  ...extra,
});

const originAllowed = (origin) =>
  bookmarkOriginAllowed(
    new Request('http://127.0.0.1:4400/api/x-bookmarks', { headers: origin ? { origin } : {} }),
  );

test('only this workspace origin is trusted, not other local web apps', () => {
  assert.equal(originAllowed('http://127.0.0.1:4400'), true);
  assert.equal(originAllowed('http://127.0.0.1:3000'), false);
  assert.equal(originAllowed('http://localhost:3000'), false);
});

test('privileged extension requests without Origin need a non-simple header; hostile and opaque origins remain blocked', () => {
  const url = 'http://127.0.0.1:4400/api/x-bookmarks';
  assert.equal(
    bookmarkCallerAllowed(new Request(url, { headers: { 'X-YM-Bookmarks': '1' } })),
    true,
  );
  assert.equal(bookmarkCallerAllowed(new Request(url)), false);
  for (const origin of ['https://evil.example', 'null', 'https://x.com']) {
    assert.equal(
      bookmarkCallerAllowed(
        new Request(url, { headers: { Origin: origin, 'X-YM-Bookmarks': '1' } }),
      ),
      false,
    );
  }
});

test('Firefox extension origins accept only a complete UUID origin', () => {
  const origin = 'moz-extension://12345678-1234-4abc-8def-123456789abc';
  const url = 'http://127.0.0.1:4400/api/x-bookmarks';
  assert.equal(originAllowed(origin), true);
  assert.equal(
    bookmarkCallerAllowed(new Request(url, { headers: { Origin: origin, 'X-YM-Bookmarks': '1' } })),
    true,
  );
  for (const forged of [
    `${origin}.evil.example`,
    `${origin}/popup.html`,
    `${origin}?query=1`,
    `${origin}#fragment`,
    `${origin}:4400`,
    `${origin}@evil.example`,
    'moz-extension://not-a-uuid',
    'moz-extension://12345678-1234-4abc-8def-123456789abz',
    'https://12345678-1234-4abc-8def-123456789abc',
  ]) {
    assert.equal(originAllowed(forged), false, forged);
    assert.equal(
      bookmarkCallerAllowed(
        new Request(url, { headers: { Origin: forged, 'X-YM-Bookmarks': '1' } }),
      ),
      false,
      forged,
    );
  }
});

test('replaying an acknowledged batch preserves cards, savedAt and added count', () => {
  const first = applyBookmarkBatch(emptyBookmarkStore(), batch([item()]), '2026-09-11T00:00:00Z');
  const retry = applyBookmarkBatch(first.store, batch([item()]), '2026-09-12T00:00:00Z');
  assert.equal(retry.added, 0);
  assert.equal(retry.run.added, 1);
  assert.equal(retry.store.items.length, 1);
  assert.equal(retry.store.items[0].savedAt, '2026-09-11T00:00:00Z');
});
test('newly bookmarked old posts are not filtered by publication time', () => {
  const result = applyBookmarkBatch(
    emptyBookmarkStore(),
    batch([{ ...item('2'), publishedAt: '2010-01-01' }]),
  );
  assert.equal(result.added, 1);
});
test('duplicates inside one batch are deduplicated', () => {
  assert.equal(applyBookmarkBatch(emptyBookmarkStore(), batch([item(), item()])).added, 1);
});
test('wrong accounts and spoofed ids reject the entire batch', () => {
  const { store } = applyBookmarkBatch(emptyBookmarkStore(), batch([item()]));
  assert.throws(
    () => applyBookmarkBatch(store, batch([item('4')], { account: 'someone_else' })),
    /账号/,
  );
  assert.throws(
    () => applyBookmarkBatch(store, batch([item('4'), { ...item('5'), id: '6' }])),
    /ID/,
  );
  assert.equal(store.items.length, 1);
});
test('only exact X status links and trusted media URLs survive normalization', () => {
  for (const url of [
    'javascript:alert(1)',
    'https://x.com.evil.test/test/status/123',
    'https://x.com/test/status/123/analytics',
    'https://me@x.com/test/status/123',
  ]) {
    assert.throws(() => normalizeBookmark({ ...item(), url }, '2026-09-11'));
  }
  const value = normalizeBookmark(
    {
      ...item(),
      images: [
        'https://pbs.twimg.com/media/a.jpg',
        'http://localhost/private',
        'https://evil.test/image.png',
      ],
      text: '<script>hello</script>',
    },
    '2026-09-11',
  );
  assert.deepEqual(value.images, ['https://pbs.twimg.com/media/a.jpg']);
  assert.equal(value.text, '<script>hello</script>'); // Rendered as React text, never HTML.
});
test('full rescan repairs truncation without moving savedAt or duplicating', () => {
  const first = applyBookmarkBatch(
    emptyBookmarkStore(),
    batch([{ ...item(), text: '预览', truncated: true }]),
    '2026-09-11',
  );
  const result = applyBookmarkBatch(
    first.store,
    batch([{ ...item(), text: '完整正文', truncated: false }]),
  );
  assert.equal(result.added, 0);
  assert.equal(result.store.items[0].text, '完整正文');
  assert.equal(result.store.items[0].savedAt, '2026-09-11');
});
test('public/tunnel writes and arbitrary web origins are disallowed', () => {
  const local = new Request('http://127.0.0.1:4400/api/x-bookmarks', {
    headers: { host: '127.0.0.1:4400' },
  });
  assert.equal(isLocalBookmarkRequest(local), true);
  for (const headers of [
    { host: 'mind.example.com' },
    { host: '127.0.0.1:4400', 'x-forwarded-host': 'mind.example.com' },
    { host: '127.0.0.1:4400', 'cf-ray': 'test' },
  ]) {
    assert.equal(isLocalBookmarkRequest(new Request(local.url, { headers })), false);
  }
  assert.equal(originAllowed('https://x.com'), false);
  assert.equal(originAllowed(null), false);
  assert.equal(originAllowed(`chrome-extension://${'a'.repeat(32)}`), true);
});

const tweet = (id = '123') => ({
  rest_id: id,
  core: { user_results: { result: { core: { screen_name: 'test', name: '作者' } } } },
  legacy: {
    full_text: '预览',
    created_at: 'Fri Sep 11 12:00:00 +0000 2026',
    extended_entities: {
      media: [{ type: 'video', media_url_https: 'https://pbs.twimg.com/media/a.jpg' }],
    },
  },
  note_tweet: {
    note_tweet_results: {
      result: {
        text: '完整长帖 https://t.co/link',
        entity_set: {
          urls: [{ url: 'https://t.co/link', expanded_url: 'https://example.com/full' }],
        },
      },
    },
  },
});
const payload = (entries) => ({
  data: {
    bookmark_timeline_v2: { timeline: { instructions: [{ type: 'TimelineAddEntries', entries }] } },
  },
});
const entry = (value) => ({
  entryId: `tweet-${value.rest_id}`,
  content: { itemContent: { tweet_results: { result: value } } },
});
test('API parser extracts long text, media, original URL and cursor', () => {
  const result = parseBookmarkPage(
    payload([entry(tweet()), { content: { cursorType: 'Bottom', value: 'cursor-2' } }]),
  );
  assert.equal(result.items[0].text, '完整长帖 https://example.com/full');
  assert.equal(result.items[0].url, 'https://x.com/test/status/123');
  assert.equal(result.items[0].hasVideo, true);
  assert.equal(result.cursor, 'cursor-2');
  assert.equal(result.end, false);
});
test('quotes are preserved but not imported as independent bookmarks', () => {
  const value = tweet();
  value.quoted_status_result = { result: tweet('999') };
  const result = parseBookmarkPage(payload([entry(value)]));
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].quotedText, '完整长帖 https://t.co/link');
});
test('empty recognized timeline is the end; API errors/schema drift stop', () => {
  assert.equal(parseBookmarkPage(payload([])).end, true);
  assert.throws(() => parseBookmarkPage({ errors: [{ message: 'limited' }] }));
  assert.throws(() => parseBookmarkPage({ data: {} }));
  assert.equal(
    parseBookmarkPage(payload([{ entryId: 'tweet-123', content: {} }])).unavailable[0].id,
    '123',
  );
});

test('unavailable bookmarks retain their source IDs while readable entries and the next cursor survive', () => {
  const parsed = parseBookmarkPage(
    payload([
      entry(tweet()),
      { entryId: 'tweet-456', content: {} },
      { content: { cursorType: 'Bottom', value: 'next' } },
    ]),
  );
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.unavailable.length, 1);
  assert.equal(parsed.cursor, 'next');
  const first = applyBookmarkBatch(
    emptyBookmarkStore(),
    batch(parsed.items, { unavailable: parsed.unavailable }),
  );
  assert.equal(first.store.unavailable[0].url, 'https://x.com/i/web/status/456');
  const repaired = applyBookmarkBatch(first.store, batch([item('456')]));
  assert.equal(repaired.store.unavailable.length, 0);
});
test('article previews are explicitly marked as truncated', () => {
  const value = tweet();
  value.article = { article_results: { result: { title: '文章', preview_text: '摘要' } } };
  assert.equal(parseBookmarkPage(payload([entry(value)])).items[0].truncated, true);
});
test('atomic writes persist cursor and leave original file intact after invalid input', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ym-bookmarks-test-'));
  const file = path.join(directory, 'data.json');
  try {
    await writeFile(file, JSON.stringify(emptyBookmarkStore()));
    await saveBookmarkBatch(batch([item()]), file);
    const before = await readFile(file, 'utf8');
    assert.equal(JSON.parse(before).runs[0].cursor, 'next-page');
    await assert.rejects(saveBookmarkBatch(batch([{ ...item(), url: 'https://evil.test' }]), file));
    assert.equal(await readFile(file, 'utf8'), before);
    await saveBookmarkBatch(batch([item()]), file);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).items.length, 1);
    await mkdir(path.join(directory, '.x-bookmarks-lock'));
    await assert.rejects(saveBookmarkBatch(batch([item('2')]), file), { code: 'EEXIST' });
    assert.equal(JSON.parse(await readFile(file, 'utf8')).items.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('baseline remains recorded even after the original full scan leaves recent history', () => {
  let { store } = applyBookmarkBatch(emptyBookmarkStore(), batch([], { status: 'complete' }));
  for (let index = 0; index < 110; index++)
    ({ store } = applyBookmarkBatch(
      store,
      batch([], { runId: `run-${index}`, status: 'boundary' }),
    ));
  assert.equal(store.runs.length, 100);
  assert.equal(store.baselineEstablished, true);
});

async function backgroundHarness(pages, { failSave = false, namespace = 'chrome' } = {}) {
  let state;
  let listener;
  let pageCalls = 0;
  let localWrites = 0;
  let store = emptyBookmarkStore();
  const chrome = {
    runtime: {
      getURL: (file) =>
        namespace === 'browser'
          ? `moz-extension://12345678-1234-4abc-8def-123456789abc/${file}`
          : `chrome-extension://${'a'.repeat(32)}/${file}`,
      onMessage: {
        addListener: (fn) => {
          listener = fn;
        },
      },
    },
    storage: {
      local: {
        get: async () => ({ state: structuredClone(state) }),
        set: async (value) => {
          state = structuredClone(value.state);
        },
      },
    },
    tabs: {
      get: async (id) => ({ id, url: 'https://x.com/i/history' }),
      reload: async () => {},
      sendMessage: async () => {
        pageCalls++;
        return pages[pageCalls - 1] || { type: 'ERROR', error: 'unexpected request' };
      },
    },
  };
  const fetch = async (url, options) => {
    if (options.method === 'GET')
      return {
        ok: true,
        json: async () => ({ ids: [], account: null, baseline: false, count: 0 }),
      };
    localWrites++;
    const body = JSON.parse(options.body);
    if (failSave && body.items.length) throw new Error('local write failed');
    const result = applyBookmarkBatch(store, body);
    store = result.store;
    return {
      ok: true,
      json: async () => ({ run: result.run, added: result.added, total: store.items.length }),
    };
  };
  const code = (
    await readFile(new URL('../../extensions/x-bookmarks/background.js', import.meta.url), 'utf8')
  ).replace("import { parseBookmarkPage } from './parser.js';", '');
  vm.runInNewContext(code, {
    [namespace]: chrome,
    fetch,
    parseBookmarkPage,
    AbortSignal,
    crypto: webcrypto,
    setTimeout: (fn) => {
      queueMicrotask(fn);
    },
    console,
  });
  const call = (message, sender = { url: chrome.runtime.getURL('popup.html') }) =>
    new Promise((resolve) => listener(message, sender, resolve));
  await call({ type: 'START', mode: 'full', tabId: 1 });
  await call({ type: 'READY' }, { tab: { id: 1 } });
  for (
    let index = 0;
    index < 100 && !['error', 'complete', 'stopped', 'boundary'].includes(state.status);
    index++
  )
    await new Promise((resolve) => setImmediate(resolve));
  return { state, store, pageCalls, localWrites };
}

test('Firefox browser APIs run the complete save flow using Promise results', async () => {
  const result = await backgroundHarness(
    [{ type: 'PAGE', account: 'alex_builds', payload: payload([entry(tweet())]) }],
    { namespace: 'browser' },
  );
  assert.equal(result.pageCalls, 1);
  assert.equal(result.localWrites, 1);
  assert.equal(result.state.status, 'complete');
  assert.equal(result.store.items[0].id, '123');
});

test('content bridge accepts Firefox null sources while rejecting other windows, origins and tags', async () => {
  const code = await readFile(
    new URL('../../extensions/x-bookmarks/content.js', import.meta.url),
    'utf8',
  );
  for (const namespace of ['browser', 'chrome']) {
    let onWindowMessage;
    let onRuntimeMessage;
    const outgoing = [];
    const ready = [];
    const responses = [];
    const window = {
      postMessage: (data, origin) => outgoing.push({ data, origin }),
      addEventListener: (type, listener) => {
        if (type === 'message') onWindowMessage = listener;
      },
    };
    const extensionApi = {
      runtime: {
        id: 'test-extension',
        sendMessage: async (message) => {
          ready.push(message);
        },
        onMessage: {
          addListener: (listener) => {
            onRuntimeMessage = listener;
          },
        },
      },
    };
    vm.runInNewContext(code, {
      [namespace]: extensionApi,
      window,
      location: { origin: 'https://x.com' },
      crypto: webcrypto,
      document: { querySelector: () => ({ getAttribute: () => '/alex_builds' }) },
      setTimeout: () => 1,
      clearTimeout: () => {},
    });
    assert.equal(outgoing[0].data.type, 'PING');
    assert.equal(outgoing[0].origin, 'https://x.com');
    assert.equal(
      onRuntimeMessage({ type: 'PAGE', initial: true }, { id: extensionApi.runtime.id }, (value) =>
        responses.push(value),
      ),
      true,
    );
    const requestId = outgoing.at(-1).data.requestId;
    const message = { source: 'ym-x-page', type: 'PAGE', requestId, payload: { saved: true } };
    for (const event of [
      { source: {}, origin: 'https://x.com', data: message },
      { source: null, origin: 'https://evil.example', data: message },
      { source: null, origin: 'https://x.com', data: { ...message, source: 'wrong-tag' } },
    ]) {
      onWindowMessage(event);
      onWindowMessage({ ...event, data: { ...event.data, type: 'READY' } });
    }
    assert.equal(responses.length, 0);
    assert.equal(ready.length, 0);
    onWindowMessage({
      source: null,
      origin: 'https://x.com',
      data: { source: 'ym-x-page', type: 'READY' },
    });
    assert.equal(ready.length, 1);
    onWindowMessage({ source: null, origin: 'https://x.com', data: message });
    assert.equal(responses.length, 1);
    assert.equal(responses[0].account, 'alex_builds');
    assert.equal(responses[0].payload.saved, true);
    onRuntimeMessage({ type: 'PAGE', initial: true }, { id: extensionApi.runtime.id }, (value) =>
      responses.push(value),
    );
    onWindowMessage({
      source: window,
      origin: 'https://x.com',
      data: { ...message, requestId: outgoing.at(-1).data.requestId },
    });
    assert.equal(responses.length, 2);
  }
});

test('page bridge handles Firefox null-source commands without relaxing origin or window checks', async () => {
  const code = await readFile(
    new URL('../../extensions/x-bookmarks/page-bridge.js', import.meta.url),
    'utf8',
  );
  let onWindowMessage;
  let fetchCalls = 0;
  const outgoing = [];
  const firstPage = { data: { bookmarks: ['123'] } };
  const window = {
    fetch: async () => {
      fetchCalls++;
      return new Response(JSON.stringify(firstPage));
    },
    postMessage: (data, origin) => outgoing.push({ data, origin }),
    addEventListener: (type, listener) => {
      if (type === 'message') onWindowMessage = listener;
    },
  };
  class XMLHttpRequest {
    open() {}
    send() {}
    setRequestHeader() {}
  }
  vm.runInNewContext(code, {
    window,
    XMLHttpRequest,
    URL,
    Request,
    Headers,
    AbortSignal,
    location: { origin: 'https://x.com', pathname: '/i/history' },
  });
  await window.fetch('https://x.com/i/api/graphql/test/Bookmarks?variables=%7B%7D');
  // The fetch hook parses a clone asynchronously, just as it does on the page.
  for (let index = 0; index < 10 && !outgoing.length; index++)
    await new Promise((resolve) => setImmediate(resolve));
  assert.equal(outgoing[0]?.data.type, 'READY');
  outgoing.length = 0;
  const command = { source: 'ym-x-content', type: 'PAGE', initial: true, requestId: 'first-page' };
  for (const event of [
    { source: {}, origin: 'https://x.com', data: command },
    { source: null, origin: 'https://evil.example', data: command },
    { source: null, origin: 'https://x.com', data: { ...command, source: 'wrong-tag' } },
  ])
    await onWindowMessage(event);
  assert.equal(outgoing.length, 0);
  await onWindowMessage({
    source: null,
    origin: 'https://x.com',
    data: { source: 'ym-x-content', type: 'PING' },
  });
  assert.equal(outgoing.at(-1).data.type, 'READY');
  await onWindowMessage({ source: null, origin: 'https://x.com', data: command });
  assert.equal(outgoing.at(-1).data.type, 'PAGE');
  assert.equal(outgoing.at(-1).data.requestId, 'first-page');
  assert.deepEqual(outgoing.at(-1).data.payload, firstPage);
  assert.equal(outgoing.at(-1).origin, 'https://x.com');
  await onWindowMessage({
    source: window,
    origin: 'https://x.com',
    data: { ...command, requestId: 'chrome-page' },
  });
  assert.equal(outgoing.at(-1).data.requestId, 'chrome-page');
  assert.equal(
    fetchCalls,
    1,
    'initial-page verification must reuse the captured response without pagination',
  );
});

test('plugin stops after X rate limiting, with the last saved cursor intact', async () => {
  const result = await backgroundHarness([
    {
      type: 'PAGE',
      account: 'alex_builds',
      payload: payload([
        entry(tweet()),
        { content: { cursorType: 'Bottom', value: 'safe-cursor' } },
      ]),
    },
    { type: 'ERROR', error: 'X 返回 429，已停止，不自动重试' },
  ]);
  assert.equal(result.pageCalls, 2);
  assert.equal(result.state.status, 'error');
  assert.equal(result.store.items.length, 1);
  assert.equal(result.store.runs[0].cursor, 'safe-cursor');
});

test('plugin does not advance its cursor or request another X page when local saving fails', async () => {
  const result = await backgroundHarness(
    [
      {
        type: 'PAGE',
        account: 'alex_builds',
        payload: payload([
          entry(tweet()),
          { content: { cursorType: 'Bottom', value: 'unsaved-cursor' } },
        ]),
      },
    ],
    { failSave: true },
  );
  assert.equal(result.pageCalls, 1);
  assert.equal(result.state.status, 'error');
  assert.equal(result.store.items.length, 0);
  assert.equal(result.store.runs[0].cursor, null);
});

const cursorPage = (cursor) => ({
  type: 'PAGE',
  account: 'alex_builds',
  payload: payload([{ content: { cursorType: 'Bottom', value: cursor } }]),
});
test('an empty page with an advancing cursor does not hide later bookmarks', async () => {
  const result = await backgroundHarness([
    cursorPage('a'),
    { type: 'PAGE', account: 'alex_builds', payload: payload([entry(tweet())]) },
  ]);
  assert.equal(result.pageCalls, 2);
  assert.equal(result.store.items.length, 1);
  assert.equal(result.state.status, 'complete');
});
test('an empty page whose cursor no longer advances terminates the scan', async () => {
  const result = await backgroundHarness([cursorPage('a'), cursorPage('a')]);
  assert.equal(result.pageCalls, 2);
  assert.equal(result.state.status, 'complete');
  assert.equal(result.store.baselineEstablished, true);
});
test('three advancing empty pages stop without claiming a complete baseline', async () => {
  const result = await backgroundHarness([cursorPage('a'), cursorPage('b'), cursorPage('c')]);
  assert.equal(result.pageCalls, 3);
  assert.equal(result.state.status, 'error');
  assert.equal(result.store.baselineEstablished, false);
});
test('unknown empty entries remain a parsing failure', () => {
  assert.throws(
    () => parseBookmarkPage(payload([{ entryId: 'unknown-new-format', content: {} }])),
    /未知条目/,
  );
});

test('authorized accounts merge duplicate posts and retain both sources and the original saved date', () => {
  const first = applyBookmarkBatch(emptyBookmarkStore(), batch([item()]), '2026-09-11');
  const authorized = { ...first.store, account: null, accounts: ['alex_builds', 'nova_cli'] };
  const merged = applyBookmarkBatch(
    authorized,
    batch([item(), item('456')], { account: 'nova_cli', runId: 'second' }),
    '2026-10-04',
  );
  assert.equal(merged.added, 1);
  assert.equal(merged.store.items.length, 2);
  assert.deepEqual(merged.store.items.find((i) => i.id === '123').savedByAccounts, [
    'alex_builds',
    'nova_cli',
  ]);
  assert.equal(merged.store.items.find((i) => i.id === '123').savedAt, '2026-09-11');
  assert.throws(
    () => applyBookmarkBatch(merged.store, batch([], { account: 'unapproved' })),
    /账号/,
  );
});

test('merged archives keep baseline, deduplication and resume cursor scoped to each account', () => {
  let store = { ...emptyBookmarkStore(), accounts: ['alex_builds', 'nova_cli'] };
  ({ store } = applyBookmarkBatch(store, batch([item()], { status: 'complete', cursor: null })));
  ({ store } = applyBookmarkBatch(
    store,
    batch([item('456')], { account: 'nova_cli', runId: 'second', cursor: 'aki-next' }),
  ));
  const old = bookmarkCheckpoint(store, 'Alex_builds');
  const aki = bookmarkCheckpoint(store, 'nova_cli');
  assert.equal(old.baseline, true);
  assert.equal(old.resumeCursor, null);
  assert.deepEqual(old.ids, ['123']);
  assert.equal(aki.baseline, false);
  assert.equal(aki.resumeCursor, 'aki-next');
  assert.deepEqual(aki.ids, ['456']);
  assert.equal(bookmarkCheckpoint(store).account, 'nova_cli');
  assert.equal(bookmarkCheckpoint(store).resumeCursor, 'aki-next');
});

test('the first account binds itself; more accounts must be configured', () => {
  const first = applyBookmarkBatch(emptyBookmarkStore(), batch([item()]));
  assert.deepEqual(first.store.accounts, ['alex_builds']);
  const second = batch([item('456')], { account: 'nova_cli', runId: 'second' });
  assert.throws(() => applyBookmarkBatch(first.store, second), /xBookmarks\.accounts/);
  assert.throws(() => bookmarkCheckpoint(first.store, 'nova_cli'), /账号/);
  const merged = applyBookmarkBatch(first.store, second, undefined, ['@Nova_CLI']);
  assert.deepEqual(merged.store.accounts, ['alex_builds', 'nova_cli']);
  assert.equal(bookmarkCheckpoint(first.store, 'nova_cli', ['nova_cli']).baseline, false);
});

test('a fresh workspace needs no seed file, and a crashed write does not block forever', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'ym-bookmarks-fresh-'));
  const file = path.join(directory, 'nested/data.json');
  try {
    assert.equal((await readBookmarkStore(file)).items.length, 0);
    await saveBookmarkBatch(batch([item()]), file);
    const lock = path.join(directory, 'nested/.x-bookmarks-lock');
    await mkdir(lock);
    const old = new Date(Date.now() - 120_000);
    await utimes(lock, old, old);
    await saveBookmarkBatch(batch([item('2')]), file);
    assert.equal((await readBookmarkStore(file)).items.length, 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('the 2026 X web client response (snake_case, no legacy text) is parsed the same way', () => {
  const user = (name) => ({
    user_results: { result: { __typename: 'User', core: { name, screen_name: name } } },
  });
  const modern = (id, extra = {}) => ({
    __typename: 'Tweet',
    rest_id: id,
    core: user('test'),
    details: { full_text: '正文 https://t.co/a', created_at_ms: 1797858401000 },
    legacy: { entities: {} },
    url_entities: [{ url: 'https://t.co/a', expanded_url: 'https://example.com/a' }],
    media_entities2: [{ type: 'video', media_url_https: 'https://pbs.twimg.com/a.jpg' }],
    ...extra,
  });
  const page = (entries) => ({
    data: {
      bookmark_timeline_v2: {
        timeline: { instructions: [{ __typename: 'TimelineAddEntries', entries }] },
      },
    },
  });
  const bottom = {
    entry_id: 'cursor-bottom-1',
    content: { cursor_type: 'Bottom', value: 'next', stop_on_empty_response: true },
  };
  const result = parseBookmarkPage(
    page([
      {
        entry_id: 'tweet-1',
        sort_index: '42',
        content: {
          itemContent: {
            tweet_results: {
              result: modern('1', { quoted_tweet_results: { result: modern('2') } }),
            },
          },
        },
      },
      { entry_id: 'tweet-3', content: { itemContent: { tweet_results: {} } } },
      bottom,
    ]),
  );
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].text, '正文 https://example.com/a');
  assert.equal(result.items[0].sourceOrder, '42');
  assert.equal(result.items[0].hasVideo, true);
  assert.equal(result.items[0].publishedAt, new Date(1797858401000).toISOString());
  assert.equal(result.items[0].quotedText, '正文 https://t.co/a');
  assert.deepEqual(
    result.unavailable.map((i) => i.id),
    ['3'],
  );
  assert.equal(result.cursor, 'next');
  assert.equal(result.end, false);
  assert.equal(parseBookmarkPage(page([bottom])).end, true);
});

test('page bridge learns the endpoint from a scrolled page, then fetches page one itself', async () => {
  const code = await readFile(
    new URL('../../extensions/x-bookmarks/page-bridge.js', import.meta.url),
    'utf8',
  );
  let onWindowMessage;
  const calls = [];
  const outgoing = [];
  const window = {
    fetch: async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ call: calls.length }));
    },
    postMessage: (data) => outgoing.push(data),
    addEventListener: (_type, listener) => {
      onWindowMessage = listener;
    },
  };
  class XMLHttpRequest {
    open() {}
    send() {}
    setRequestHeader() {}
  }
  vm.runInNewContext(code, {
    window,
    XMLHttpRequest,
    URL,
    Request,
    Headers,
    AbortSignal,
    location: { origin: 'https://x.com', pathname: '/i/history' },
  });
  const variables = encodeURIComponent(JSON.stringify({ count: 20, cursor: 'page-2' }));
  await window.fetch(`https://evil.example/graphql/x/BookmarkTimeline?variables=${variables}`);
  await window.fetch(`https://api.x.com/graphql/x/BookmarkTimeline?variables=${variables}`);
  for (let index = 0; index < 10 && !outgoing.length; index++)
    await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    outgoing.map((m) => m.type),
    ['READY'],
  );
  await onWindowMessage({
    source: window,
    origin: 'https://x.com',
    data: { source: 'ym-x-content', type: 'PAGE', initial: true, requestId: 'first' },
  });
  assert.equal(outgoing.at(-1).type, 'PAGE');
  assert.equal(outgoing.at(-1).payload.call, 3);
  assert.deepEqual(JSON.parse(new URL(calls[2]).searchParams.get('variables')), { count: 20 });
});
