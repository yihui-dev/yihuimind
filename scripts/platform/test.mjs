#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import pg from 'pg';
let dir, ctl;
let database = process.env.TEST_DATABASE_URL;
async function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}
function command(name) {
  const result = spawnSync('which', [name], { encoding: 'utf8' });
  if (result.status !== 0)
    throw new Error(
      `${name} is required, or set TEST_DATABASE_URL to a disposable loopback PostgreSQL`,
    );
  return result.stdout.trim();
}
function run(bin, args) {
  const result = spawnSync(bin, args, { encoding: 'utf8' });
  if (result.status !== 0)
    throw new Error(`${path.basename(bin)} failed while preparing temporary PostgreSQL`);
}
try {
  if (!database) {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mind-platform-pg-'));
    const init = command('initdb');
    ctl = path.join(path.dirname(init), 'pg_ctl');
    run(init, ['-D', path.join(dir, 'data'), '--auth=trust', '--no-locale', '-E', 'UTF8']);
    const port = await freePort();
    run(ctl, [
      '-D',
      path.join(dir, 'data'),
      '-l',
      path.join(dir, 'server.log'),
      '-o',
      `-h 127.0.0.1 -p ${port}`,
      'start',
    ]);
    database = `postgresql://${os.userInfo().username}@127.0.0.1:${port}/mind_platform_test`;
    const admin = new URL(database);
    admin.pathname = '/postgres';
    const client = new pg.Client({ connectionString: admin.href });
    await client.connect();
    await client.query('CREATE DATABASE mind_platform_test');
    await client.end();
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname))
    throw new Error('Platform integration tests refuse non-loopback databases');
  const tests = (await fs.readdir('tests/platform'))
    .filter((f) => f.endsWith('.test.ts'))
    .map((f) => `tests/platform/${f}`);
  const exit = await new Promise((resolve) => {
    const child = spawn(path.resolve('node_modules/.bin/tsx'), ['--test', ...tests], {
      stdio: 'inherit',
      env: { ...process.env, TEST_DATABASE_URL: database },
    });
    child.on('exit', (code) => resolve(code ?? 1));
  });
  process.exitCode = exit;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (dir && ctl) {
    spawnSync(ctl, ['-D', path.join(dir, 'data'), 'stop', '-m', 'fast']);
    await fs.rm(dir, { recursive: true, force: true });
  }
}
