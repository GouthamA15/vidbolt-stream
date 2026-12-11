const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// Load .env file if present (without overwriting existing process.env variables)
function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const TMDB_API_KEY = (process.env.TMDB_API_KEY || '').trim();
const ROOT_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

async function proxyTmdb(res, tmdbPath) {
  if (!TMDB_API_KEY) {
    return sendJson(res, 503, { error: 'TMDB_API_KEY is not configured on the server.' });
  }
  const isBearerToken = TMDB_API_KEY.length > 45 || TMDB_API_KEY.startsWith('eyJ');
  const separator = tmdbPath.includes('?') ? '&' : '?';
  const url = isBearerToken
    ? `https://api.themoviedb.org/3${tmdbPath}`
    : `https://api.themoviedb.org/3${tmdbPath}${separator}api_key=${encodeURIComponent(TMDB_API_KEY)}`;
  const headers = isBearerToken
    ? { Authorization: `Bearer ${TMDB_API_KEY}`, Accept: 'application/json' }
    : { Accept: 'application/json' };
  try {
    const upstream = await fetch(url, { headers });
    const text = await upstream.text();
    res.writeHead(upstream.status, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(text);
  } catch {
    sendJson(res, 502, { error: 'Failed to reach TMDB upstream API.' });
  }
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(ROOT_DIR, `.${safePath}`);

  // Prevent directory traversal and block access to sensitive files
  if (!resolved.startsWith(ROOT_DIR + path.sep) && resolved !== path.join(ROOT_DIR, 'index.html')) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  const baseName = path.basename(resolved);
  if (baseName.startsWith('.env') || baseName === 'server.js' || baseName === 'package.json') {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'GET' && pathname === '/api/config') {
    return sendJson(res, 200, { tmdbConfigured: Boolean(TMDB_API_KEY) });
  }

  if (req.method === 'GET' && pathname === '/api/tmdb/search') {
    const query = (reqUrl.searchParams.get('query') || '').trim();
    if (!query) return sendJson(res, 400, { error: 'Missing query parameter.' });
    return proxyTmdb(res, `/search/movie?query=${encodeURIComponent(query)}&include_adult=false`);
  }

  if (req.method === 'GET' && pathname === '/api/tmdb/genres') {
    return proxyTmdb(res, '/genre/movie/list');
  }

  if (req.method === 'GET' && pathname === '/api/tmdb/trending') {
    const page = Number(reqUrl.searchParams.get('page') || 1) || 1;
    return proxyTmdb(res, `/trending/movie/week?page=${page}`);
  }

  if (req.method === 'GET' && pathname === '/api/tmdb/discover') {
    const genreId = (reqUrl.searchParams.get('genre') || '').replace(/[^0-9]/g, '');
    const page = Number(reqUrl.searchParams.get('page') || 1) || 1;
    const genreParam = genreId ? `&with_genres=${genreId}` : '';
    return proxyTmdb(res, `/discover/movie?sort_by=popularity.desc&include_adult=false&page=${page}${genreParam}`);
  }

  if (req.method === 'GET' && pathname.startsWith('/api/tmdb/movie/')) {
    const id = pathname.slice('/api/tmdb/movie/'.length).replace(/[^0-9]/g, '');
    if (!id) return sendJson(res, 400, { error: 'Invalid TMDB movie ID.' });
    return proxyTmdb(res, `/movie/${id}`);
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStatic(pathname, res);
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
});

server.listen(PORT, () => {
  console.log(`VidBolt Stream server running at http://localhost:${PORT}`);
  console.log(`Server-side TMDB API key: ${TMDB_API_KEY ? 'CONFIGURED' : 'NOT SET (using fallback/client mode)'}`);
});
