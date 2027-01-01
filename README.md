# Telegram File Vault

Personal file management platform built on top of Telegram. Files are sent to a Telegram bot; metadata is indexed in Postgres, and a web app lets you search, browse, and manage them.

This is a monorepo with two independently deployed apps:

- [`backend/`](backend/) — Bun + Elysia HTTP API and Telegram bot (webhook ingestion, JWT auth, file/category/tag management). See [backend/README.md](backend/README.md).
- [`frontend/`](frontend/) — SvelteKit web app for browsing and searching files.

Each has its own `package.json`, dependencies, and `.env`. They deploy as separate Vercel projects from this same repo (`backend` and `frontend` as separate Root Directories).
