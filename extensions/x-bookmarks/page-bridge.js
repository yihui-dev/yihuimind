(() => {
  // Authentication stays in X's page memory. It is never sent to the extension or the local project.
  const nativeFetch = window.fetch.bind(window);
  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;
  const nativeSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  const requests = new WeakMap();
  let template = null;
  let firstPage = null;
  let busy = false;
  let lastPageAt = 0;
  const isBookmarks = url => {
    try { const u = new URL(url, location.origin); return ['https://x.com', 'https://api.x.com'].includes(u.origin) && /\/graphql\/[^/]+\/(Bookmarks|BookmarkTimeline)$/.test(u.pathname); } catch { return false; }
  };
  const send = data => window.postMessage({ source: 'ym-x-page', ...data }, location.origin);
  function capture(url, init, payload) {
    try {
      const u = new URL(url, location.origin);
      const vars = JSON.parse(u.searchParams.get('variables') || '{}');
      // X now server-renders the first page, so the first request we see may already carry a cursor.
      // It still provides the request shape; the first page is then fetched without a cursor.
      if (vars.cursor && template) return;
      template = { url: u.href, init };
      lastPageAt = Date.now();
      firstPage = vars.cursor ? null : payload;
      send({ type: 'READY' });
    } catch { /* Do not interfere with X. */ }
  }
  window.fetch = async function(input, init) {
    const response = await nativeFetch(input, init);
    const url = input instanceof Request ? input.url : String(input);
    if (isBookmarks(url) && response.ok) {
      const headers = new Headers(input instanceof Request ? input.headers : undefined);
      new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
      response.clone().json().then(payload => capture(url, { method: init?.method || (input instanceof Request ? input.method : 'GET'), headers }, payload)).catch(() => {});
    }
    return response;
  };
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    if (isBookmarks(String(url))) requests.set(this, { url: String(url), method, headers: {} });
    return nativeOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
    const request = requests.get(this);
    if (request) request.headers[name] = value;
    return nativeSetHeader.call(this, name, value);
  };
  XMLHttpRequest.prototype.send = function(body) {
    const request = requests.get(this);
    if (request) this.addEventListener('load', () => {
      if (this.status !== 200) return;
      try { capture(request.url, { method: request.method, headers: request.headers }, this.responseType === 'json' ? this.response : JSON.parse(this.responseText)); } catch { /* X request remains untouched. */ }
    }, { once: true });
    return nativeSend.call(this, body);
  };
  window.addEventListener('message', async event => {
    const command = event.data;
    // Firefox's isolated content script can emit messages with a null source.
    if ((event.source !== window && event.source !== null) || event.origin !== location.origin || command?.source !== 'ym-x-content') return;
    if (command.type === 'PING') { if (template) send({ type: 'READY' }); return; }
    if (command.type !== 'PAGE' || busy) return;
    if (!template || !/^\/i\/(history|bookmarks)(\/|$)/.test(location.pathname)) {
      send({ type: 'ERROR', requestId: command.requestId, error: '请打开 History 的 Bookmarks 标签，然后刷新一次页面' }); return;
    }
    busy = true;
    try {
      if (command.initial && !command.cursor && firstPage) {
        send({ type: 'PAGE', requestId: command.requestId, payload: firstPage });
      } else {
        if (template.init.method !== 'GET') throw new Error('X 收藏请求方式变化，已停止');
        if (!command.initial && Date.now() - lastPageAt < 15000) throw new Error('分页过快，已停止；请稍后再试');
        const url = new URL(template.url);
        const variables = JSON.parse(url.searchParams.get('variables'));
        if (command.cursor) variables.cursor = command.cursor; else delete variables.cursor;
        url.searchParams.set('variables', JSON.stringify(variables));
        lastPageAt = Date.now();
        const response = await nativeFetch(url.href, { ...template.init, credentials: 'include', signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`X 返回 ${response.status}，已停止，不自动重试`);
        const payload = await response.json();
        send({ type: 'PAGE', requestId: command.requestId, payload });
      }
    } catch (error) { send({ type: 'ERROR', requestId: command.requestId, error: error.message }); }
    finally { busy = false; }
  });
})();
