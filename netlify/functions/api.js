function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    },
    body: JSON.stringify(payload)
  };
}

async function proxyTmdb(tmdbPath, apiKey) {
  if (!apiKey) {
    return jsonResponse(503, { error: 'TMDB_API_KEY is not configured in Netlify environment variables.' });
  }

  // Support both TMDB v3 API Key (32-char hex) and v4 Read Access Token (JWT)
  const isBearerToken = apiKey.length > 45 || apiKey.startsWith('eyJ');
  const separator = tmdbPath.includes('?') ? '&' : '?';
  const url = isBearerToken
    ? `https://api.themoviedb.org/3${tmdbPath}`
    : `https://api.themoviedb.org/3${tmdbPath}${separator}api_key=${encodeURIComponent(apiKey)}`;

  const headers = isBearerToken
    ? { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
    : { Accept: 'application/json' };

  try {
    const upstream = await fetch(url, { headers });
    const text = await upstream.text();
    return {
      statusCode: upstream.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff'
      },
      body: text
    };
  } catch {
    return jsonResponse(502, { error: 'Failed to reach TMDB upstream API.' });
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { error: 'Method Not Allowed' });
  }

  const apiKey = (process.env.TMDB_API_KEY || '').trim();
  const rawPath = event.rawUrl
    ? new URL(event.rawUrl).pathname
    : (event.path || '');

  const route = rawPath
    .replace(/^\/\.netlify\/functions\/api/, '')
    .replace(/^\/api/, '') || '/';

  if (route === '/config') {
    return jsonResponse(200, { tmdbConfigured: Boolean(apiKey) });
  }

  if (route === '/tmdb/search') {
    const query = ((event.queryStringParameters && event.queryStringParameters.query) || '').trim();
    if (!query) return jsonResponse(400, { error: 'Missing query parameter.' });
    return proxyTmdb(`/search/movie?query=${encodeURIComponent(query)}&include_adult=false`, apiKey);
  }

  if (route === '/tmdb/genres') {
    return proxyTmdb('/genre/movie/list', apiKey);
  }

  if (route === '/tmdb/trending') {
    const page = Number((event.queryStringParameters && event.queryStringParameters.page) || 1) || 1;
    return proxyTmdb(`/trending/movie/week?page=${page}`, apiKey);
  }

  if (route === '/tmdb/discover') {
    const genreId = ((event.queryStringParameters && event.queryStringParameters.genre) || '').replace(/[^0-9]/g, '');
    const page = Number((event.queryStringParameters && event.queryStringParameters.page) || 1) || 1;
    const genreParam = genreId ? `&with_genres=${genreId}` : '';
    return proxyTmdb(`/discover/movie?sort_by=popularity.desc&include_adult=false&page=${page}${genreParam}`, apiKey);
  }

  if (route.startsWith('/tmdb/movie/')) {
    const id = route.slice('/tmdb/movie/'.length).replace(/[^0-9]/g, '');
    if (!id) return jsonResponse(400, { error: 'Invalid TMDB movie ID.' });
    return proxyTmdb(`/movie/${id}`, apiKey);
  }

  return jsonResponse(404, { error: 'Not Found' });
};
