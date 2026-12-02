import db from './db.js';
import express from 'express';
import session from 'express-session';
import argon2 from 'argon2';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';

// Load server/.env into process.env (Node 20.12+ / 21.7+)
process.loadEnvFile(fileURLToPath(new URL('./.env', import.meta.url)));

import multer from "multer";

// Absolute path so uploads land in server/uploads/ no matter where node starts.
// UPLOADS_DIR overrides it (the tests use a temp folder).
const uploadsDir = process.env.UPLOADS_DIR ?? fileURLToPath(new URL('./uploads/', import.meta.url));
const upload = multer({ dest: uploadsDir });

if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is not set in server/.env');
}

const app = express();
app.use(express.json());

app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
    },
}));

// Only select non-sensitive columns so password_hash never reaches req.user
const getUserById = db.prepare(
    'SELECT id, email, role, created_at FROM users WHERE id = ?'
);
const getUserByEmail = db.prepare(
    'SELECT id, email, role, created_at, password_hash FROM users WHERE email = ?'
);
const insertUser = db.prepare(
    'INSERT INTO users (email, password_hash) VALUES (?, ?)'
);

const insertFile = db.prepare(
    'INSERT INTO files (user_id, original_name, stored_name, size) VALUES (?, ?, ?, ?)'
);
const getFileById = db.prepare(
    'SELECT id, original_name, size, uploaded_at FROM files WHERE id = ?'
);
const listFilesForUser = db.prepare(
    'SELECT id, original_name, size, uploaded_at FROM files WHERE user_id = ? ORDER BY uploaded_at DESC, id DESC'
);
// Ownership is checked in the query itself: someone else's file looks like a missing one
const getFileForUser = db.prepare(
    'SELECT original_name, stored_name FROM files WHERE id = ? AND user_id = ?'
);
const deleteFileForUser = db.prepare(
    'DELETE FROM files WHERE id = ? AND user_id = ?'
);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

function publicUser({ id, email, role, created_at }) {
    return { id, email, role, created_at };
}

function publicFile({ id, original_name, size, uploaded_at }) {
    return { id, original_name, size, uploaded_at };
}

// Put the user id into a fresh session (prevents session fixation)
function startSession(req, userId) {
    return new Promise((resolve, reject) => {
        req.session.regenerate((err) => {
            if (err) return reject(err);
            req.session.userId = userId;
            resolve();
        });
    });
}

function requireAuth(req, res, next) {
    const id = req.session.userId;
    if (!id) {
        return res.status(401).json({ error: 'not logged in' });
    }

    let user;
    try {
        user = getUserById.get(id);
    } catch (err) {
        return next(err);
    }

    if (!user) {
        // Session refers to a user that no longer exists
        return req.session.destroy(() =>
            res.status(401).json({ error: 'not logged in' })
        );
    }

    req.user = user;
    next();
}

app.get('/api/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
});

app.post('/api/login', async (req, res, next) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'email and password are required' });
    }

    try {
        const user = getUserByEmail.get(email.trim().toLowerCase());
        if (!user || !(await argon2.verify(user.password_hash, password))) {
            return res.status(401).json({ error: 'invalid email or password' });
        }

        await startSession(req, user.id);
        res.json({ user: publicUser(user) });
    } catch (err) {
        next(err);
    }
});

app.post('/api/signup', async (req, res, next) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'email and password are required' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail.length > 254 || !EMAIL_RE.test(normalizedEmail)) {
        return res.status(400).json({ error: 'invalid email' });
    }
    if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
        return res.status(400).json({
            error: `password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`,
        });
    }

    try {
        const passwordHash = await argon2.hash(password);
        const { lastInsertRowid } = insertUser.run(normalizedEmail, passwordHash);
        const user = getUserById.get(lastInsertRowid);

        await startSession(req, user.id);
        res.status(201).json({ user: publicUser(user) });
    } catch (err) {
        if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({ error: 'email already registered' });
        }
        next(err);
    }
});

app.post('/api/upload', requireAuth, upload.single('file'), async (req, res, next) => {
    const file = req.file;
    if (!file) {
        return res.status(400).json({ error: 'no file uploaded' });
    }

    // multer reads the filename header as latin1, but the browser sent UTF-8 bytes
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');

    try {
        // Metadata goes in the DB; the bytes stay in uploads/ under multer's random name
        const { lastInsertRowid } = insertFile.run(
            req.user.id,
            originalName,
            file.filename,
            file.size
        );
        const row = getFileById.get(lastInsertRowid);
        res.status(201).json({ file: publicFile(row) });
    } catch (err) {
        // Don't leave an orphaned file on disk if the metadata write fails
        await fs.unlink(file.path).catch(() => {});
        next(err);
    }
});

import path from "node:path";

// List only the signed-in user's files
app.get('/api/files', requireAuth, (req, res) => {
    const files = listFilesForUser.all(req.user.id).map(publicFile);
    res.json({ files });
});

app.get('/api/getfile/:id', requireAuth, (req, res, next) => {
    const file = getFileForUser.get(req.params.id, req.user.id);
    if (!file) {
        return res.status(404).json({ error: 'file not found' });
    }

    // Download name is the original file name; the path on disk stays private
    res.download(path.join(uploadsDir, file.stored_name), file.original_name, (err) => {
        if (!err || res.headersSent) return;
        if (err.status === 404 || err.code === 'ENOENT') {
            return res.status(404).json({ error: 'file not found on disk' });
        }
        next(err);
    });
});

app.delete('/api/files/:id', requireAuth, async (req, res, next) => {
    try {
        const file = getFileForUser.get(req.params.id, req.user.id);
        if (!file) {
            return res.status(404).json({ error: 'file not found' });
        }

        // Remove the row first, so a failed disk delete can't leave a dead download link
        deleteFileForUser.run(req.params.id, req.user.id);
        await fs.unlink(path.join(uploadsDir, file.stored_name)).catch((err) => {
            if (err.code !== 'ENOENT') console.error(err);
        });

        res.status(204).end();
    } catch (err) {
        next(err);
    }
});

// Turn multer errors (e.g. wrong field name) into 400s instead of 500s
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ error: err.message });
    }
    next(err);
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
    console.log(`Server listening on http://localhost:${port}`);
});
