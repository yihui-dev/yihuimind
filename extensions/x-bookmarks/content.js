(() => {
  const extensionApi = globalThis.browser ?? globalThis.chrome;
  const pending = new Map();
  const post = data => window.postMessage({ source: 'ym-x-content', ...data }, location.origin);
  function account() {
    const profile = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    return profile?.getAttribute('href')?.match(/^\/([A-Za-z0-9_]{1,15})$/)?.[1] || null;
  }
  window.addEventListener('message', event => {
    // Firefox hides the source window for messages from privileged contexts.
    if ((event.source !== window && event.source !== null) || event.origin !== location.origin || event.data?.source !== 'ym-x-page') return;
    const message = event.data;
    if (message.type === 'READY') extensionApi.runtime.sendMessage({ type: 'READY' }).catch(() => {});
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
  post({ type: 'PING' });
})();
