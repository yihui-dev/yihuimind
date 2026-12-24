import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';

import { createLoopbackProxy } from '../../scripts/platform/loopback-proxy.mjs';

const listen = (server: http.Server) =>
  new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });

function upgrade(port: number, origin?: string) {
  return new Promise<{ status?: number; echo?: string }>((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      path: '/_next/webpack-hmr',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        ...(origin ? { Origin: origin } : {}),
      },
    });
    request.on('upgrade', (response, socket) => {
      socket.once('data', (data) => {
        socket.destroy();
        resolve({ status: response.statusCode, echo: data.toString() });
      });
      socket.write('ping');
    });
    request.on('response', (response) => {
      response.resume();
      resolve({ status: response.statusCode });
    });
    request.on('error', reject);
    request.end();
  });
}

test('the dev proxy tunnels WebSockets for this workspace and rejects other origins', async () => {
  const seen: http.IncomingHttpHeaders[] = [];
  const upstream = http.createServer();
  upstream.on('upgrade', (request, socket) => {
    seen.push(request.headers);
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
    );
    socket.pipe(socket);
  });
  const upstreamPort = await listen(upstream);

  // The proxy checks Host against its public port, so reserve one first.
  const probe = http.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const secret = 's'.repeat(64);
  const proxy = createLoopbackProxy({ port, upstreamPort, secret });
  await new Promise<void>((resolve) => proxy.listen(port, '127.0.0.1', () => resolve()));

  try {
    assert.deepEqual(await upgrade(port, `http://127.0.0.1:${port}`), {
      status: 101,
      echo: 'ping',
    });
    assert.equal(seen[0]['x-ym-local-capability'], secret);
    assert.equal((await upgrade(port, 'https://evil.example')).status, 403);
    assert.equal((await upgrade(port)).status, 403);
    assert.equal(seen.length, 1);
  } finally {
    proxy.close();
    upstream.close();
  }
});
