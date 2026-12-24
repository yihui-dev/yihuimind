import { parseBookmarkPage } from './parser.js';

const extensionApi = globalThis.browser ?? globalThis.chrome;

// Always loopback: bookmarks never leave this computer. Only the port is configurable.
const endpoint = async () => {
  const { port } = await extensionApi.storage.local.get('port');
  return `http://127.0.0.1:${port || 4400}/api/x-bookmarks`;
};
const active = new Set();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const readState = async () => (await extensionApi.storage.local.get('state')).state;
const saveState = async state => extensionApi.storage.local.set({ state });

async function api(path = '', body) {
  const url = `${await endpoint()}${path}`;
  let response;
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-YM-Bookmarks': '1' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('连不上本机 YihuiMind，请先运行 pnpm dev，并核对端口');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `本地保存失败 (${response.status})`);
  return result;
}

async function run(state) {
  if (active.has(state.id)) return;
  active.add(state.id);
  const seen = new Set();
  let knownStreak = 0;
  let emptyPages = 0;
  let cursor = state.resumeCursor || null;
  let account = null;
  let checkpoint;
  const persist = async (items, status, message, nextCursor = cursor, unavailable = []) => api('', {
    runId: state.id, mode: state.mode, account, items, status, cursor: nextCursor,
    scanned: seen.size, message, unavailable,
  });
  try {
    checkpoint = await api('?checkpoint=1');
    let known = new Set(checkpoint.ids);
    state.status = 'running'; state.message = '正在读取收藏接口…';
    await saveState(state);
    if (cursor) await delay(18000 + Math.random() * 5000);
    const pageLimit = state.pageLimit || 20;
    for (let page = 0; page < pageLimit; page++) {
      const current = await readState();
      if (current?.id !== state.id || current.stop) {
        if (account) await persist([], 'stopped', '用户停止；可继续上次同步');
        state.status = 'stopped'; state.message = '已停止，已保存内容保留'; break;
      }
      const data = await extensionApi.tabs.sendMessage(state.tabId, { type: 'PAGE', initial: page === 0 && !cursor, cursor });
      if (data.type === 'ERROR') throw new Error(data.error);
      if (!data.account) throw new Error('无法确认当前 X 账号，已停止');
      if (account && account.toLowerCase() !== data.account.toLowerCase()) throw new Error('X 账号发生变化，已停止');
      account = data.account;
      if (page === 0) {
        if (state.resumeAccount && state.resumeAccount !== account.toLowerCase()) throw new Error('续传账号与当前 X 账号不同，请使用同步最新收藏');
        checkpoint = await api(`?checkpoint=1&account=${encodeURIComponent(account)}`);
        known = new Set(checkpoint.ids);
        state.account = account.toLowerCase();
        state.mode = state.requestedMode === 'incremental' && checkpoint.baseline ? 'incremental' : 'full';
      }
      if (checkpoint.account && account.toLowerCase() !== checkpoint.account) throw new Error(`收藏库属于 @${checkpoint.account}，请切回该账号`);
      const parsed = parseBookmarkPage(data.payload);
      for (const item of parsed.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        knownStreak = known.has(item.id) ? knownStreak + 1 : 0;
      }
      for (const item of parsed.unavailable) { seen.add(item.id); knownStreak = 0; }
      const repeatedCursor = parsed.cursor && parsed.cursor === cursor;
      if (repeatedCursor && !parsed.empty) throw new Error('X 返回了重复分页位置，已停止');
      const end = parsed.end || (parsed.empty && repeatedCursor);
      emptyPages = parsed.empty ? emptyPages + 1 : 0;
      if (emptyPages >= 3 && !end) throw new Error('连续 3 个空页仍返回新分页位置，已停止以免误判完成');
      const boundary = state.mode === 'incremental' && checkpoint.baseline && knownStreak >= 10;
      const status = end ? 'complete' : boundary ? 'boundary' : page === pageLimit - 1 ? 'stopped' : 'running';
      const message = end ? '已到收藏接口末尾' : boundary ? '已接上之前的收藏，仅新增内容' : page === pageLimit - 1 ? `本轮已读 ${pageLimit} 页，点击“继续上次同步”可继续` : parsed.empty ? '本页为空，按返回的分页位置检查下一页（18–23 秒）' : '已保存，等待下一页（18–23 秒）';
      // Advance the cursor only after the repository confirms the page was saved.
      const result = await persist(parsed.items, status, message, parsed.cursor, parsed.unavailable);
      cursor = parsed.cursor;
      state = { ...state, status, message, scanned: seen.size, added: result.run.added, total: result.total, cursor, updatedAt: Date.now() };
      const afterSave = await readState();
      if (afterSave?.id === state.id && afterSave.stop) state.stop = true;
      await saveState(state);
      if (status !== 'running') break;
      await delay(18000 + Math.random() * 5000);
    }
  } catch (error) {
    state.status = 'error'; state.message = error.message || '同步中断';
    // No retries against X. A failed local write leaves the previous cursor intact.
    if (account) await persist([], 'error', state.message).catch(() => {});
  } finally {
    state.updatedAt = Date.now();
    await saveState(state);
    active.delete(state.id);
  }
}

extensionApi.runtime.onMessage.addListener((message, sender, respond) => {
  (async () => {
    if (message.type === 'READY') {
      const state = await readState();
      if (state?.status === 'waiting' && state.tabId === sender.tab?.id && !state.stop) {
        // Set before yielding so duplicate READY events cannot start parallel runs.
        state.status = 'starting'; await saveState(state);
        await delay(1000); void run(state);
      }
      return { ok: true };
    }
    if (message.type === 'HELLO' || message.type === 'NO_ENDPOINT') {
      const state = await readState();
      const waiting = state?.status === 'waiting' && state.tabId === sender.tab?.id && !state.stop;
      if (waiting && message.type === 'NO_ENDPOINT') {
        state.status = 'error'; state.updatedAt = Date.now();
        state.message = '没等到 X 的收藏接口。请确认停在 Bookmarks 标签；收藏不足一页（约 20 条）时 X 不会请求接口，暂时无法同步';
        await saveState(state);
      }
      return { waiting };
    }
    // Only our popup can initiate/stop runs. X content scripts may only signal page state.
    if (sender.url?.split('#')[0] !== extensionApi.runtime.getURL('popup.html')) throw new Error('不允许此调用');
    if (message.type === 'STATUS') {
      const state = await readState();
      if (state && ['waiting', 'starting', 'running'].includes(state.status) && Date.now() - state.updatedAt > 90000 && !active.has(state.id)) {
        state.status = 'error'; state.message = '同步已中断或未收到收藏接口，请刷新收藏页后重新开始'; await saveState(state);
      }
      return state || { status: 'idle', message: '打开 X History 的 Bookmarks 标签后开始' };
    }
    if (message.type === 'STOP') {
      const state = await readState();
      if (state) { state.stop = true; state.message = '将在当前页保存后停止'; if (!active.has(state.id)) state.status = 'stopped'; await saveState(state); }
      return { ok: true };
    }
    if (message.type === 'START') {
      const previous = await readState();
      if (active.size || ['waiting', 'starting'].includes(previous?.status)) throw new Error('已有同步进行中，请先停止');
      const source = await extensionApi.tabs.get(message.tabId);
      if (!/^https:\/\/x\.com\/i\/(history|bookmarks)(\/|\?|$)/.test(source.url || '')) throw new Error('请在 X History 的 Bookmarks 标签使用插件');
      const checkpoint = await api(message.mode === 'resume' && previous?.account ? `?checkpoint=1&account=${encodeURIComponent(previous.account)}` : '?checkpoint=1');
      const resumeCursor = message.mode === 'resume' ? checkpoint.resumeCursor : null;
      if (message.mode === 'resume' && !resumeCursor) throw new Error('没有待续传的分页，请使用同步最新');
      const state = {
        id: crypto.randomUUID(), tabId: source.id,
        mode: message.mode === 'incremental' && checkpoint.baseline ? 'incremental' : 'full',
        requestedMode: message.mode, resumeAccount: message.mode === 'resume' ? previous?.account : null,
        resumeCursor, status: 'waiting', scanned: 0, added: 0, total: checkpoint.count,
        pageLimit: message.mode === 'verify' ? 1 : 20,
        message: '正在刷新收藏页以读取最新接口，请保持 Bookmarks 标签', updatedAt: Date.now(),
      };
      await saveState(state);
      await extensionApi.tabs.reload(source.id);
      return state;
    }
    throw new Error('未知操作');
  })().then(respond, error => respond({ error: error.message }));
  return true;
});
