import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, client, signUpUser, randomEmail } from './helpers.mjs';

describe('auth', () => {
  let server;
  let request;

  before(async () => {
    server = await startTestServer();
    request = client(server.baseUrl);
  });

  after(() => server.stop());

  describe('session', () => {
    it('rejects /api/me without a session', async () => {
      const res = await request('GET', '/api/me');
      assert.equal(res.status, 401);
      assert.deepEqual(res.data, { error: 'not logged in' });
    });

    it('returns the signed-in user from /api/me', async () => {
      const user = await signUpUser(request);
      const res = await request('GET', '/api/me', { cookie: user.cookie });
      assert.equal(res.status, 200);
      assert.equal(res.data.user.email, user.email);
    });

    it('ends the session when the user row no longer exists', async () => {
      const user = await signUpUser(request);
      const db = server.openDb();
      try {
        db.prepare('DELETE FROM users WHERE email = ?').run(user.email);
      } finally {
        db.close();
      }
      const res = await request('GET', '/api/me', { cookie: user.cookie });
      assert.equal(res.status, 401);
    });
  });

  describe('signup', () => {
    it('creates the user, starts a session, and omits the password hash', async () => {
      const res = await request('POST', '/api/signup', {
        json: { email: randomEmail(), password: 'correct-horse' },
      });
      assert.equal(res.status, 201);
      assert.ok(res.cookie, 'session cookie is set');
      assert.deepEqual(Object.keys(res.data.user).sort(), ['created_at', 'email', 'id', 'role']);
    });

    it('trims and lowercases the email', async () => {
      const email = randomEmail();
      const res = await request('POST', '/api/signup', {
        json: { email: `  ${email.toUpperCase()} `, password: 'correct-horse' },
      });
      assert.equal(res.status, 201);
      assert.equal(res.data.user.email, email);
    });

    it('rejects a duplicate email, ignoring case', async () => {
      const email = randomEmail();
      await signUpUser(request, { email });
      const res = await request('POST', '/api/signup', {
        json: { email: email.toUpperCase(), password: 'another-pass1' },
      });
      assert.equal(res.status, 409);
      assert.deepEqual(res.data, { error: 'email already registered' });
    });

    it('rejects malformed emails', async () => {
      const bad = ['', 'nope', 'a@b', '@example.com', 'a b@example.com', 'a@@example.com', `${'a'.repeat(250)}@example.com`];
      for (const email of bad) {
        const res = await request('POST', '/api/signup', { json: { email, password: 'correct-horse' } });
        assert.equal(res.status, 400, `expected 400 for email of length ${email.length}`);
      }
    });

    it('enforces password length between 8 and 128 characters', async () => {
      const cases = [[7, 400], [8, 201], [128, 201], [129, 400]];
      for (const [length, status] of cases) {
        const res = await request('POST', '/api/signup', {
          json: { email: randomEmail(), password: 'x'.repeat(length) },
        });
        assert.equal(res.status, status, `password of length ${length}`);
      }
    });

    it('rejects missing or non-string fields', async () => {
      const bodies = [
        {},
        { email: 'a@example.com' },
        { password: 'correct-horse' },
        { email: ['a@example.com'], password: 'correct-horse' },
        { email: randomEmail(), password: 12345678 },
      ];
      for (const json of bodies) {
        const res = await request('POST', '/api/signup', { json });
        assert.equal(res.status, 400, JSON.stringify(json));
      }
    });

    it('rejects malformed JSON', async () => {
      const res = await request('POST', '/api/signup', {
        body: '{"email":',
        headers: { 'content-type': 'application/json' },
      });
      assert.equal(res.status, 400);
    });
  });

  describe('login', () => {
    it('logs in with the right password and any email casing', async () => {
      const user = await signUpUser(request);
      const res = await request('POST', '/api/login', {
        json: { email: `  ${user.email.toUpperCase()} `, password: user.password },
      });
      assert.equal(res.status, 200);
      assert.equal(res.data.user.email, user.email);
      assert.ok(res.cookie, 'session cookie is set');
    });

    it('issues a new session id on login', async () => {
      const user = await signUpUser(request);
      const res = await request('POST', '/api/login', {
        json: { email: user.email, password: user.password },
        cookie: user.cookie,
      });
      assert.equal(res.status, 200);
      assert.notEqual(res.cookie, user.cookie);
    });

    it('gives the same error for a wrong password and an unknown email', async () => {
      const user = await signUpUser(request);
      const wrong = await request('POST', '/api/login', {
        json: { email: user.email, password: 'wrong-password' },
      });
      const unknown = await request('POST', '/api/login', {
        json: { email: randomEmail(), password: 'wrong-password' },
      });
      assert.equal(wrong.status, 401);
      assert.equal(unknown.status, 401);
      assert.deepEqual(wrong.data, { error: 'invalid email or password' });
      assert.deepEqual(unknown.data, wrong.data);
    });

    it('rejects non-string credentials', async () => {
      const res = await request('POST', '/api/login', {
        json: { email: ['a@example.com'], password: 'correct-horse' },
      });
      assert.equal(res.status, 400);
    });
  });
});
