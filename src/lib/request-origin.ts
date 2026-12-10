/**
 * 只允许本机页面调用会改动工作区的接口（打开 Finder、写回收站等），
 * 避免外部站点用一张图片或表单就把本地文件改掉。
 */
export function isSameRequestOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const protocol =
    request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');
  const expectedOrigin = host ? `${protocol}://${host}` : new URL(request.url).origin;

  if (!origin) return false;
  if (origin === expectedOrigin) return true;

  try {
    const actual = new URL(origin);
    const expected = new URL(expectedOrigin);
    const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
    return (
      actual.protocol === expected.protocol &&
      actual.port === expected.port &&
      loopbackHosts.has(actual.hostname) &&
      loopbackHosts.has(expected.hostname)
    );
  } catch {
    return false;
  }
}
