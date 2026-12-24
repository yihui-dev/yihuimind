const extensionApi = globalThis.browser ?? globalThis.chrome;
const $ = id => document.getElementById(id);
async function send(message) {
  const result = await extensionApi.runtime.sendMessage(message);
  if (result?.error) throw new Error(result.error);
  return result;
}
let actionError = '';
async function refresh() {
  try {
    const state = await send({ type: 'STATUS' });
    $('total').textContent = state.total ?? '—';
    $('status').textContent = actionError || `${state.message}${state.scanned ? ` · 本轮读取 ${state.scanned} 条，新增 ${state.added}` : ''}`;
    const busy = ['waiting', 'starting', 'running'].includes(state.status);
    for (const id of ['incremental', 'full', 'resume', 'verify']) $(id).disabled = busy;
    $('stop').disabled = !busy;
  } catch (error) { $('status').textContent = error.message; }
}
for (const mode of ['incremental', 'full', 'resume', 'verify']) $(mode).addEventListener('click', async () => {
  actionError = '';
  try {
    const target = new URLSearchParams(location.hash.slice(1)).get('tab');
    const [tab] = target && /^\d+$/.test(target)
      ? [{ id: Number(target) }]
      : await extensionApi.tabs.query({ active: true, currentWindow: true });
    await send({ type: 'START', tabId: tab.id, mode });
  } catch (error) { actionError = error.message; }
  await refresh();
});
$('stop').addEventListener('click', async () => { actionError = ''; await send({ type: 'STOP' }); await refresh(); });
const DEFAULT_PORT = 4400;
const showPort = port => {
  $('port').value = port;
  $('open').href = `http://127.0.0.1:${port}/x-bookmarks`;
};
$('port').addEventListener('change', async () => {
  const value = Number($('port').value);
  const port = Number.isInteger(value) && value > 0 && value < 65536 ? value : DEFAULT_PORT;
  await extensionApi.storage.local.set({ port });
  showPort(port);
});
extensionApi.storage.local.get('port').then(({ port }) => showPort(port || DEFAULT_PORT));
refresh();
setInterval(refresh, 1500);
