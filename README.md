# File Manager System

A simple file manager with user accounts. Sign up, log in, and upload, list, download, and delete your files.

**Stack:** React + Vite (frontend), Express + SQLite (backend), Argon2 password hashing, session auth.

## Setup

```bash
# Backend
cd server
npm install
cp .env.example .env   # set SESSION_SECRET
npm run dev

# Frontend (in another terminal, from project root)
npm install
npm run dev
```

Run backend tests with `npm test` inside `server/`.
