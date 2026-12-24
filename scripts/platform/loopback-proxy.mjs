import http from 'node:http';
const isLoopback = (address) =>
  address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
const isExtensionOrigin = (origin) =>
  typeof origin === 'string' &&
  (/^chrome-extension:\/\/[a-p]{32}$/.test(origin) ||
    /^moz-extension:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      origin,
    ));

function isBookmarkExtensionRequest({
  path,
  origin,
  method,
  fetchSite,
  bookmarksHeader,
  preflightMethod,
  preflightHeaders,
}) {
  if (path !== '/api/x-bookmarks') return false;
  if (method === 'OPTIONS') {
    return (
      isExtensionOrigin(origin) &&
      ['GET', 'POST'].includes(preflightMethod) &&
      preflightHeaders
        ?.toLowerCase()
        .split(',')
        .some((header) => header.trim() === 'x-ym-bookmarks') === true
    );
  }
  const privilegedOrigin =
    isExtensionOrigin(origin) || (origin === undefined && fetchSite !== 'cross-site');
  return privilegedOrigin && ['GET', 'POST'].includes(method) && bookmarksHeader === '1';
}

export function localRequestAllowed(input) {
  const { remoteAddress, host, origin, method, port, fetchSite, bearer } = input;
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (!isLoopback(remoteAddress) || !hosts.has(host)) return false;
  if (isBookmarkExtensionRequest(input)) return true;
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    !bearer &&
    (!origin || !new Set([...hosts].map((h) => `http://${h}`)).has(origin))
  )
    return false;
  if (fetchSite === 'cross-site') return false;
  return true;
}
/** WebSocket handshakes skip CORS, so the browser origin must match this workspace exactly. */
export function localUpgradeAllowed({ remoteAddress, host, origin, port }) {
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  return isLoopback(remoteAddress) && hosts.includes(host) && origin === `http://${host}`;
}

function forwardHeaders(request, secret) {
  const headers = { ...request.headers };
  for (const name of Object.keys(headers))
    if (name.startsWith('x-ym-local-') || name.startsWith('x-forwarded-')) delete headers[name];
  headers['x-ym-local-capability'] = secret;
  headers['x-forwarded-host'] = request.headers.host;
  headers['x-forwarded-proto'] = 'http';
  return headers;
}

/** Binding and the real socket peer are verified here; the Next application never trusts a Host header alone. */
export function createLoopbackProxy({ port, upstreamPort, secret }) {
  if (typeof secret !== 'string' || secret.length < 64)
    throw new Error('A per-process local proxy capability is required');
  const server = http.createServer((request, response) => {
    const input = {
      remoteAddress: request.socket.remoteAddress,
      host: request.headers.host,
      origin: request.headers.origin,
      method: request.method,
      port,
      fetchSite: request.headers['sec-fetch-site'],
      bearer: /^Bearer \S+$/i.test(request.headers.authorization ?? ''),
      path: request.url.split('?')[0],
      bookmarksHeader: request.headers['x-ym-bookmarks'],
      preflightMethod: request.headers['access-control-request-method'],
      preflightHeaders: request.headers['access-control-request-headers'],
    };
    if (!localRequestAllowed(input)) {
      response.writeHead(403, { 'Content-Type': 'application/json' });
      response.end('{"error":"Local request rejected"}');
      return;
    }
    const headers = forwardHeaders(request, secret);
    const bookmarkExtension = isBookmarkExtensionRequest(input);
    // The gate above has verified the extension request for this route. Adapt it to the
    // application's loopback origin policy, then return CORS headers for the real origin.
    if (bookmarkExtension) headers.origin = `http://${request.headers.host}`;
    const upstream = http.request(
      { host: '127.0.0.1', port: upstreamPort, path: request.url, method: request.method, headers },
      (incoming) => {
        if (bookmarkExtension && incoming.headers['access-control-allow-origin']) {
          if (input.origin) incoming.headers['access-control-allow-origin'] = input.origin;
          else delete incoming.headers['access-control-allow-origin'];
        }
        response.writeHead(incoming.statusCode ?? 502, incoming.headers);
        incoming.pipe(response);
      },
    );
    upstream.on('error', () => {
      if (!response.headersSent) response.writeHead(503, { 'Content-Type': 'application/json' });
      response.end('{"error":"Local application restarting"}');
    });
    request.pipe(upstream);
  });
  // `next dev` needs its WebSocket: without it pages never become interactive.
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const allowed = localUpgradeAllowed({
      remoteAddress: request.socket.remoteAddress,
      host: request.headers.host,
      origin: request.headers.origin,
      port,
    });
    if (!allowed) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const upstream = http.request({
      host: '127.0.0.1',
      port: upstreamPort,
      path: request.url,
      method: request.method,
      headers: forwardHeaders(request, secret),
    });
    upstream.on('upgrade', (incoming, upstreamSocket, upstreamHead) => {
      upstreamSocket.on('error', () => socket.destroy());
      upstreamSocket.on('close', () => socket.destroy());
      socket.on('close', () => upstreamSocket.destroy());
      const lines = [`HTTP/1.1 ${incoming.statusCode} ${incoming.statusMessage}`];
      for (let i = 0; i < incoming.rawHeaders.length; i += 2)
        lines.push(`${incoming.rawHeaders[i]}: ${incoming.rawHeaders[i + 1]}`);
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (upstreamHead.length) socket.write(upstreamHead);
      if (head.length) upstreamSocket.write(head);
      upstreamSocket.pipe(socket).pipe(upstreamSocket);
    });
    upstream.on('response', (incoming) => {
      incoming.resume();
      socket.end(`HTTP/1.1 ${incoming.statusCode} Upgrade Rejected\r\nConnection: close\r\n\r\n`);
    });
    upstream.on('error', () => socket.destroy());
    upstream.end();
  });
  return server;
}
