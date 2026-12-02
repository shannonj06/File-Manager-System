import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// Starts a real server process with a throwaway database and uploads folder,
// so the tests never touch server/database.db or server/uploads/.
export async function startTestServer() {
  const dir = await mkdtemp(join(tmpdir(), 'file-manager-test-'));
  const port = await freePort();
  const dbPath = join(dir, 'test.db');
  const uploadsPath = join(dir, 'uploads');

  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: serverDir,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'test',
      SESSION_SECRET: 'test-secret',
      DATABASE_PATH: dbPath,
      UPLOADS_DIR: uploadsPath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 15000);
    child.stdout.on('data', () => {
      if (output.includes('Server listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited with code ${code}:\n${output}`));
    });
  });

  return {
    baseUrl: `http://localhost:${port}`,
    dbPath,
    uploadsPath,
    // Direct database access, for setting up failure cases
    openDb() {
      return new Database(dbPath);
    },
    async stop() {
      if (child.exitCode === null) {
        child.kill();
        await once(child, 'exit');
      }
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

function sessionCookie(res) {
  const set = res.headers.getSetCookie().find((c) => c.startsWith('connect.sid='));
  return set ? set.split(';')[0] : undefined;
}

// Minimal HTTP client. Cookies are passed explicitly, so each test controls its session.
export function client(baseUrl) {
  return async function request(method, path, { json, body, cookie, headers = {} } = {}) {
    const init = { method, headers: { ...headers }, redirect: 'manual' };
    if (cookie) init.headers.cookie = cookie;
    if (json !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(json);
    } else if (body !== undefined) {
      init.body = body;
    }

    const res = await fetch(baseUrl + path, init);
    const buffer = Buffer.from(await res.arrayBuffer());
    const isJson = (res.headers.get('content-type') || '').includes('application/json');

    return {
      status: res.status,
      headers: res.headers,
      buffer,
      data: isJson ? JSON.parse(buffer.toString('utf8')) : null,
      cookie: sessionCookie(res),
    };
  };
}

export function randomEmail() {
  return `user-${randomUUID()}@example.com`;
}

// Signs up a fresh user and returns their session cookie
export async function signUpUser(request, { email = randomEmail(), password = 'correct-horse' } = {}) {
  const res = await request('POST', '/api/signup', { json: { email, password } });
  if (res.status !== 201) {
    throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.data)}`);
  }
  return { email, password, cookie: res.cookie, user: res.data.user };
}

export function fileForm(name, bytes, field = 'file') {
  const form = new FormData();
  form.append(field, new Blob([bytes]), name);
  return form;
}

// Lists a directory, returning [] if it hasn't been created yet
export async function listDir(dir) {
  try {
    return (await readdir(dir)).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

// The on-disk name multer gave a file, looked up from its database row
export function storedNameFor(server, id) {
  const db = server.openDb();
  try {
    return db.prepare('SELECT stored_name FROM files WHERE id = ?').get(id)?.stored_name;
  } finally {
    db.close();
  }
}
