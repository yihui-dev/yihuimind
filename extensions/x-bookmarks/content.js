(() => {
  const extensionApi = globalThis.browser ?? globalThis.chrome;
  const pending = new Map();
  const RESERVED = new Set(['home', 'explore', 'search', 'notifications', 'messages', 'chat', 'calls', 'bookmarks', 'history', 'lists', 'communities', 'premium', 'jobs', 'articles', 'grok', 'settings', 'compose', 'more', 'login', 'logout', 'signup', 'tos', 'privacy', 'about', 'help', 'download', 'money', 'spaces', 'topics', 'verified', 'creators', 'business', 'ads']);
  let ready = false;
  const post = data => window.postMessage({ source: 'ym-x-content', ...data }, location.origin);
  function account() {
    const handle = link => link?.getAttribute('href')?.match(/^\/([A-Za-z0-9_]{1,15})$/)?.[1] || null;
    const legacy = handle(document.querySelector('a[data-testid="AppTabBar_Profile_Link"]'));
    if (legacy) return legacy;
    // The current X sidebar has no test id: the profile is the only non-reserved single-segment link.
    const handles = new Set([...document.querySelectorAll('nav a[href]')].map(handle).filter(name => name && !RESERVED.has(name.toLowerCase())));
    return handles.size === 1 ? [...handles][0] : null;
  }
  window.addEventListener('message', event => {
    // Firefox hides the source window for messages from privileged contexts.
    if ((event.source !== window && event.source !== null) || event.origin !== location.origin || event.data?.source !== 'ym-x-page') return;
    const message = event.data;
    if (message.type === 'READY') { ready = true; extensionApi.runtime.sendMessage({ type: 'READY' }).catch(() => {}); }
    const resolve = pending.get(message.requestId);
    if (resolve) { pending.delete(message.requestId); resolve({ ...message, account: account() }); }
  });
  extensionApi.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== extensionApi.runtime.id) return;
    if (message.type === 'PAGE') {
      const requestId = crypto.randomUUID();
      const timeout = setTimeout(() => { pending.delete(requestId); respond({ type: 'ERROR', error: '等待 X 收藏接口超时，请刷新收藏页后重试' }); }, 35000);
      pending.set(requestId, response => { clearTimeout(timeout); respond(response); });
      post({ ...message, requestId });
      return true;
    }
  });
  // X only calls the bookmarks endpoint once the list is scrolled. Nudge it, but only
  // while the user has a sync waiting on this very tab.
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function nudge() {
    if (!/^\/i\/(history|bookmarks)(\/|$)/.test(location.pathname)) return;
    const reply = await extensionApi.runtime.sendMessage({ type: 'HELLO' }).catch(() => null);
    if (!reply?.waiting) return;
    for (let attempt = 0; attempt < 15 && !ready; attempt++) {
      await wait(1500);
      if (!ready) window.scrollTo(0, document.documentElement.scrollHeight);
    }
    if (ready) window.scrollTo(0, 0);
    else extensionApi.runtime.sendMessage({ type: 'NO_ENDPOINT' }).catch(() => {});
  }
  post({ type: 'PING' });
  void nudge();
})();
