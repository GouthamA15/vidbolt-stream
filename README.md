# VidBolt Stream

A modern movie streaming web application powered by **TMDB ID lookup** and the **VidBolt** embedded player (`https://vidbolt.st/movie/<tmdb_id>`), with a zero-dependency Node.js production server that keeps your `TMDB_API_KEY` secret in environment variables.

## Features
- **Enhanced VidBolt Player**: Theater mode (`T`), Lights Off mode (`L`), Fullscreen (`F`), aspect ratio switcher (`16:9` / `21:9` / `4:3`), stream reload, shareable `?tmdb=<id>` links, and quick TMDB ID switcher.
- **Unified Search Engine**: Search by **movie title** (across all TMDB titles when `TMDB_API_KEY` is set, or via built-in catalog + Wikidata fallback) or directly by **TMDB ID** / `themoviedb.org/movie/...` URL.
- **Secure Secret Handling**: `TMDB_API_KEY` stays on the server in `.env` / environment variables and is proxied through `/api/tmdb/*` — never exposed in client-side JavaScript.
- **Watchlist & History**: Saved locally in `localStorage`.

## Quick Start (Production Server with `.env`)
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Add your free TMDB v3 API key to `.env`:
   ```env
   PORT=3000
   TMDB_API_KEY=your_actual_tmdb_v3_api_key
   ```
3. Start the server (requires Node.js 18+, no `npm install` needed):
   ```bash
   npm start
   ```
4. Open `http://localhost:3000`. The header status will show **TMDB Live (Env)**.

## Pushing to GitHub
```bash
git remote add origin https://github.com/<your-username>/vidbolt-stream.git
git branch -M main
git push -u origin main
```
> `.env` is listed in `.gitignore`, so your secrets will never be committed.
