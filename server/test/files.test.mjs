import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  startTestServer,
  client,
  signUpUser,
  fileForm,
  listDir,
  storedNameFor,
} from './helpers.mjs';

describe('files', () => {
  let server;
  let request;

  before(async () => {
    server = await startTestServer();
    request = client(server.baseUrl);
  });

  after(() => server.stop());

  async function upload(cookie, name, bytes, field) {
    return request('POST', '/api/upload', { body: fileForm(name, bytes, field), cookie });
  }

  async function uploadOk(cookie, name, bytes) {
    const res = await upload(cookie, name, bytes);
    assert.equal(res.status, 201, JSON.stringify(res.data));
    return res.data.file;
  }

  describe('upload', () => {
    it('rejects signed-out uploads and writes nothing to disk', async () => {
      const before = await listDir(server.uploadsPath);
      const res = await upload(undefined, 'a.txt', 'hello');
      assert.equal(res.status, 401);
      assert.deepEqual(await listDir(server.uploadsPath), before);
    });

    it('stores the bytes on disk and the metadata in the database', async () => {
      const user = await signUpUser(request);
      const bytes = 'hello upload\n';
      const file = await uploadOk(user.cookie, 'notes.txt', bytes);

      assert.equal(file.original_name, 'notes.txt');
      assert.equal(file.size, Buffer.byteLength(bytes));

      const stored = storedNameFor(server, file.id);
      assert.notEqual(stored, 'notes.txt', 'disk name is not the client name');
      assert.equal(await readFile(join(server.uploadsPath, stored), 'utf8'), bytes);
    });

    it('rejects a request with no file', async () => {
      const user = await signUpUser(request);
      const form = new FormData();
      form.append('note', 'just text');
      const res = await request('POST', '/api/upload', { body: form, cookie: user.cookie });
      assert.equal(res.status, 400);
      assert.deepEqual(res.data, { error: 'no file uploaded' });
    });

    it('rejects a JSON body with no file', async () => {
      const user = await signUpUser(request);
      const res = await request('POST', '/api/upload', { json: {}, cookie: user.cookie });
      assert.equal(res.status, 400);
      assert.deepEqual(res.data, { error: 'no file uploaded' });
    });

    it('returns 400 when the file is sent under the wrong field name', async () => {
      const user = await signUpUser(request);
      const res = await upload(user.cookie, 'a.txt', 'x', 'upload');
      assert.equal(res.status, 400);
      assert.equal(res.data.error, 'Unexpected file field');
    });

    it('accepts an empty file and records size 0', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'empty.txt', '');
      assert.equal(file.size, 0);
      const stored = storedNameFor(server, file.id);
      assert.equal((await stat(join(server.uploadsPath, stored))).size, 0);
    });

    it('keeps unicode and spaces in the original name', async () => {
      const user = await signUpUser(request);
      const name = 'résumé (final) ñ.pdf';
      const file = await uploadOk(user.cookie, name, '%PDF');
      assert.equal(file.original_name, name);
    });

    it('never uses the client filename as a disk path', async () => {
      const user = await signUpUser(request);
      // Hand-built multipart so the raw traversal filename reaches the server unchanged
      const boundary = 'traversal-boundary';
      const body = [
        `--${boundary}`,
        'Content-Disposition: form-data; name="file"; filename="../../escape.txt"',
        'Content-Type: text/plain',
        '',
        'trapped',
        `--${boundary}--`,
        '',
      ].join('\r\n');
      const res = await request('POST', '/api/upload', {
        body,
        cookie: user.cookie,
        headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      });
      assert.equal(res.status, 201, JSON.stringify(res.data));
      const stored = storedNameFor(server, res.data.file.id);

      // busboy strips directory parts from the filename, so only the basename is kept
      assert.equal(res.data.file.original_name, 'escape.txt');
      assert.notEqual(stored, '../../escape.txt');
      assert.ok((await listDir(server.uploadsPath)).includes(stored));
      await assert.rejects(stat(resolve(server.uploadsPath, '../../escape.txt')), { code: 'ENOENT' });
    });

    it('keeps two uploads with the same name as separate files', async () => {
      const user = await signUpUser(request);
      const first = await uploadOk(user.cookie, 'same.txt', 'one');
      const second = await uploadOk(user.cookie, 'same.txt', 'two');
      assert.notEqual(first.id, second.id);
      assert.notEqual(storedNameFor(server, first.id), storedNameFor(server, second.id));
    });

    it('leaves nothing on disk when the metadata write fails', async () => {
      const user = await signUpUser(request);
      const before = await listDir(server.uploadsPath);

      const db = server.openDb();
      try {
        db.exec('ALTER TABLE files RENAME TO files_bak');
      } finally {
        db.close();
      }

      try {
        const res = await upload(user.cookie, 'doomed.txt', 'will be removed');
        assert.equal(res.status, 500);
        assert.deepEqual(await listDir(server.uploadsPath), before);
      } finally {
        const restore = server.openDb();
        try {
          restore.exec('ALTER TABLE files_bak RENAME TO files');
        } finally {
          restore.close();
        }
      }
    });
  });

  describe('list', () => {
    it('returns an empty list for a new user', async () => {
      const user = await signUpUser(request);
      const res = await request('GET', '/api/files', { cookie: user.cookie });
      assert.equal(res.status, 200);
      assert.deepEqual(res.data, { files: [] });
    });

    it('returns only the signed-in user\'s files, newest first', async () => {
      const alice = await signUpUser(request);
      const bob = await signUpUser(request);
      const first = await uploadOk(alice.cookie, 'first.txt', 'one');
      const second = await uploadOk(alice.cookie, 'second.txt', 'two');
      await uploadOk(bob.cookie, 'bobs-secret.txt', 'secret');

      const res = await request('GET', '/api/files', { cookie: alice.cookie });
      assert.equal(res.status, 200);
      assert.deepEqual(res.data.files.map((f) => f.id), [second.id, first.id]);
      assert.ok(res.data.files.every((f) => f.original_name !== 'bobs-secret.txt'));
    });

    it('returns only public fields, never the stored name or owner id', async () => {
      const user = await signUpUser(request);
      await uploadOk(user.cookie, 'fields.txt', 'x');
      const res = await request('GET', '/api/files', { cookie: user.cookie });
      for (const file of res.data.files) {
        assert.deepEqual(Object.keys(file).sort(), ['id', 'original_name', 'size', 'uploaded_at']);
      }
    });

    it('rejects signed-out requests', async () => {
      const res = await request('GET', '/api/files');
      assert.equal(res.status, 401);
    });
  });

  describe('download', () => {
    it('sends the exact bytes with the original name', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'report.csv', 'a,b\n1,2\n');
      const res = await request('GET', `/api/getfile/${file.id}`, { cookie: user.cookie });

      assert.equal(res.status, 200);
      assert.equal(res.buffer.toString('utf8'), 'a,b\n1,2\n');
      const disposition = res.headers.get('content-disposition');
      assert.match(disposition, /^attachment/);
      assert.match(disposition, /report\.csv/);
    });

    it('encodes unicode file names in the download header', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'résumé.txt', 'hi');
      const res = await request('GET', `/api/getfile/${file.id}`, { cookie: user.cookie });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-disposition'), /UTF-8''r%C3%A9sum%C3%A9\.txt/);
    });

    it('returns the same 404 for someone else\'s file as for a missing one', async () => {
      const alice = await signUpUser(request);
      const bob = await signUpUser(request);
      const file = await uploadOk(alice.cookie, 'private.txt', 'mine');

      const theirs = await request('GET', `/api/getfile/${file.id}`, { cookie: bob.cookie });
      const missing = await request('GET', '/api/getfile/999999', { cookie: bob.cookie });
      assert.equal(theirs.status, 404);
      assert.equal(missing.status, 404);
      assert.deepEqual(theirs.data, missing.data);
    });

    it('returns 404 for unknown and non-numeric ids', async () => {
      const user = await signUpUser(request);
      for (const id of ['999999', 'abc', '-1']) {
        const res = await request('GET', `/api/getfile/${id}`, { cookie: user.cookie });
        assert.equal(res.status, 404, `id ${id}`);
      }
    });

    it('rejects signed-out downloads', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'a.txt', 'x');
      const res = await request('GET', `/api/getfile/${file.id}`);
      assert.equal(res.status, 401);
    });

    it('returns 404 when the row exists but the file is gone from disk', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'gone.txt', 'x');
      await unlink(join(server.uploadsPath, storedNameFor(server, file.id)));

      const res = await request('GET', `/api/getfile/${file.id}`, { cookie: user.cookie });
      assert.equal(res.status, 404);
      assert.deepEqual(res.data, { error: 'file not found on disk' });
    });
  });

  describe('delete', () => {
    it('removes the row, the disk file, and the download link', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'bye.txt', 'goodbye');
      const stored = storedNameFor(server, file.id);

      const res = await request('DELETE', `/api/files/${file.id}`, { cookie: user.cookie });
      assert.equal(res.status, 204);

      const list = await request('GET', '/api/files', { cookie: user.cookie });
      assert.deepEqual(list.data.files, []);
      assert.ok(!(await listDir(server.uploadsPath)).includes(stored));

      const download = await request('GET', `/api/getfile/${file.id}`, { cookie: user.cookie });
      assert.equal(download.status, 404);
    });

    it('does not let one user delete another user\'s file', async () => {
      const alice = await signUpUser(request);
      const bob = await signUpUser(request);
      const file = await uploadOk(alice.cookie, 'alices.txt', 'keep me');
      const stored = storedNameFor(server, file.id);

      const res = await request('DELETE', `/api/files/${file.id}`, { cookie: bob.cookie });
      assert.equal(res.status, 404);

      const list = await request('GET', '/api/files', { cookie: alice.cookie });
      assert.deepEqual(list.data.files.map((f) => f.id), [file.id]);
      assert.ok((await listDir(server.uploadsPath)).includes(stored));
    });

    it('returns 404 for unknown ids, non-numeric ids, and repeat deletes', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'once.txt', 'x');

      for (const id of ['999999', 'abc']) {
        const res = await request('DELETE', `/api/files/${id}`, { cookie: user.cookie });
        assert.equal(res.status, 404, `id ${id}`);
      }

      const first = await request('DELETE', `/api/files/${file.id}`, { cookie: user.cookie });
      const second = await request('DELETE', `/api/files/${file.id}`, { cookie: user.cookie });
      assert.equal(first.status, 204);
      assert.equal(second.status, 404);
    });

    it('rejects signed-out deletes and leaves the file in place', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'stay.txt', 'x');
      const res = await request('DELETE', `/api/files/${file.id}`);
      assert.equal(res.status, 401);

      const list = await request('GET', '/api/files', { cookie: user.cookie });
      assert.equal(list.data.files.length, 1);
    });

    it('still returns 204 when the disk file was already gone', async () => {
      const user = await signUpUser(request);
      const file = await uploadOk(user.cookie, 'ghost.txt', 'x');
      await unlink(join(server.uploadsPath, storedNameFor(server, file.id)));

      const res = await request('DELETE', `/api/files/${file.id}`, { cookie: user.cookie });
      assert.equal(res.status, 204);
    });
  });
});
