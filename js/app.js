(() => {
  const DEFAULT_TMDB_ID = 1007757;
  const STORAGE_KEYS = {
    API_KEY: 'vidbolt_tmdb_api_key',
    WATCHLIST: 'vidbolt_watchlist',
    HISTORY: 'vidbolt_history'
  };

  const ASPECT_RATIOS = [
    { className: 'ratio-16-9', label: '16:9' },
    { className: 'ratio-21-9', label: '21:9' },
    { className: 'ratio-4-3', label: '4:3' }
  ];

  // State
  let currentMovie = null;
  let activeGenre = 'All';
  let aspectIndex = 0;
  let searchDebounce = null;
  let loadingTimeout = null;
  let tmdbGenreMap = {};
  let serverTmdbEnabled = false;

  // Elements
  const playerIframe = document.getElementById('vidbolt-player');
  const playerViewport = document.getElementById('player-viewport');
  const playerLoading = document.getElementById('player-loading');
  const loadingTmdbId = document.getElementById('loading-tmdb-id');
  const playerTitle = document.getElementById('player-title');
  const playerTmdbBadge = document.getElementById('player-tmdb-badge');
  const metaYear = document.getElementById('meta-year');
  const metaRating = document.getElementById('meta-rating');
  const metaRuntime = document.getElementById('meta-runtime');
  const metaGenres = document.getElementById('meta-genres');
  const playerOverview = document.getElementById('player-overview');
  const btnTmdbLink = document.getElementById('btn-tmdb-link');

  const searchForm = document.getElementById('search-form');
  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const searchResults = document.getElementById('search-results');

  const quickTmdbForm = document.getElementById('quick-tmdb-form');
  const quickTmdbInput = document.getElementById('quick-tmdb-input');
  const directIdForm = document.getElementById('direct-id-form');
  const directIdInput = document.getElementById('direct-id-input');

  const movieGrid = document.getElementById('movie-grid');
  const watchlistSection = document.getElementById('watchlist-section');
  const watchlistGrid = document.getElementById('watchlist-grid');
  const watchlistCount = document.getElementById('watchlist-count');
  const historySection = document.getElementById('history-section');
  const historyGrid = document.getElementById('history-grid');
  const clearHistoryBtn = document.getElementById('clear-history-btn');

  const btnAspect = document.getElementById('btn-aspect');
  const aspectLabel = document.getElementById('aspect-label');
  const btnLights = document.getElementById('btn-lights');
  const btnTheater = document.getElementById('btn-theater');
  const btnReload = document.getElementById('btn-reload');
  const btnShare = document.getElementById('btn-share');
  const btnFullscreen = document.getElementById('btn-fullscreen');
  const btnWatchlistToggle = document.getElementById('btn-watchlist-toggle');
  const watchlistBtnIcon = document.getElementById('watchlist-btn-icon');
  const watchlistBtnText = document.getElementById('watchlist-btn-text');

  const tmdbSettingsBtn = document.getElementById('tmdb-settings-btn');
  const footerTmdbBtn = document.getElementById('footer-tmdb-btn');
  const apiStatusDot = document.getElementById('api-status-dot');
  const apiStatusLabel = document.getElementById('api-status-label');
  const tmdbModal = document.getElementById('tmdb-modal');
  const modalBackdrop = document.getElementById('modal-backdrop');
  const modalClose = document.getElementById('modal-close');
  const tmdbKeyForm = document.getElementById('tmdb-key-form');
  const tmdbApiKeyInput = document.getElementById('tmdb-api-key-input');
  const tmdbKeyClear = document.getElementById('tmdb-key-clear');
  const toastEl = document.getElementById('toast');

  // Utilities
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 2800);
  }

  function getApiKey() {
    return (localStorage.getItem(STORAGE_KEYS.API_KEY) || '').trim();
  }

  function hasLiveTmdb() {
    return serverTmdbEnabled || Boolean(getApiKey());
  }

  async function detectServerConfig() {
    if (window.location.protocol === 'file:') return;
    try {
      const res = await fetch('/api/config');
      if (!res.ok) return;
      const data = await res.json();
      serverTmdbEnabled = Boolean(data.tmdbConfigured);
    } catch {
      serverTmdbEnabled = false;
    }
  }

  function readJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJsonStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  function extractTmdbId(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return null;

    // Pure numeric ID or #12345
    const directMatch = trimmed.match(/^#?(\d{1,10})$/);
    if (directMatch) return Number(directMatch[1]);

    // TMDB URL: https://www.themoviedb.org/movie/27205-inception
    const urlMatch = trimmed.match(/themoviedb\.org\/movie\/(\d+)/i);
    if (urlMatch) return Number(urlMatch[1]);

    // VidBolt URL: https://vidbolt.st/movie/27205
    const vbMatch = trimmed.match(/vidbolt\.st\/movie\/(\d+)/i);
    if (vbMatch) return Number(vbMatch[1]);

    return null;
  }

  function findInCatalog(id) {
    return (window.VIDBOLT_CATALOG || []).find((m) => Number(m.id) === Number(id)) || null;
  }

  // TMDB API Helpers
  async function fetchTmdbMovieById(id) {
    const apiKey = getApiKey();
    if (!serverTmdbEnabled && !apiKey) return null;
    try {
      const url = serverTmdbEnabled
        ? `/api/tmdb/movie/${id}`
        : `https://api.themoviedb.org/3/movie/${id}?api_key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json();
      return {
        id: data.id,
        title: data.title || data.original_title || `TMDB #${id}`,
        year: data.release_date ? Number(data.release_date.slice(0, 4)) : '—',
        rating: data.vote_average ? Number(data.vote_average.toFixed(1)) : '—',
        runtime: data.runtime ? `${data.runtime} min` : 'Movie',
        genres: Array.isArray(data.genres) && data.genres.length ? data.genres.map((g) => g.name).slice(0, 3) : ['Movie'],
        poster: data.poster_path ? `https://image.tmdb.org/t/p/w500${data.poster_path}` : '',
        overview: data.overview || `Streaming via VidBolt using TMDB ID ${id}.`
      };
    } catch {
      return null;
    }
  }

  async function searchWikidataMovies(query) {
    try {
      const searchUrl = (term) =>
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(term)}&language=en&limit=8&format=json&origin=*`;

      const [resBase, resFilm] = await Promise.all([
        fetch(searchUrl(query)),
        fetch(searchUrl(`${query} film`))
      ]);

      const [dataBase, dataFilm] = await Promise.all([
        resBase.ok ? resBase.json() : { search: [] },
        resFilm.ok ? resFilm.json() : { search: [] }
      ]);

      const qIds = Array.from(
        new Set([...(dataFilm.search || []), ...(dataBase.search || [])].map((item) => item.id))
      ).slice(0, 14);

      if (!qIds.length) return [];

      const entRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qIds.join('|'))}&props=labels|descriptions|claims&languages=en&format=json&origin=*`
      );
      if (!entRes.ok) return [];
      const entData = await entRes.json();

      const results = [];
      const seenTmdb = new Set();

      Object.values(entData.entities || {}).forEach((ent) => {
        const tmdbClaim = ent.claims?.P4947?.[0]?.mainsnak?.datavalue?.value;
        const tmdbId = Number(tmdbClaim);
        if (!tmdbId || seenTmdb.has(tmdbId)) return;
        seenTmdb.add(tmdbId);

        const title = ent.labels?.en?.value || `TMDB #${tmdbId}`;
        const desc = ent.descriptions?.en?.value || '';
        const dateStr = ent.claims?.P577?.[0]?.mainsnak?.datavalue?.value?.time || '';
        const yearMatch = dateStr.match(/\+?(\d{4})/);
        const year = yearMatch ? Number(yearMatch[1]) : '—';

        results.push({
          id: tmdbId,
          title,
          year,
          rating: 'TMDB',
          runtime: 'Movie',
          genres: ['Film'],
          poster: '',
          overview: desc ? `${title} (${desc}). Streaming via VidBolt using TMDB ID ${tmdbId}.` : `Streaming via VidBolt using TMDB ID ${tmdbId}.`
        });
      });

      return results.slice(0, 8);
    } catch {
      return [];
    }
  }

  async function searchTmdbMovies(query) {
    const apiKey = getApiKey();
    if (!serverTmdbEnabled && !apiKey) return null;
    try {
      const url = serverTmdbEnabled
        ? `/api/tmdb/search?query=${encodeURIComponent(query)}`
        : `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(query)}&include_adult=false`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json();
      return (data.results || []).slice(0, 15).map((item) => ({
        id: item.id,
        title: item.title || item.original_title || `TMDB #${item.id}`,
        year: item.release_date ? Number(item.release_date.slice(0, 4)) : '—',
        rating: item.vote_average ? Number(item.vote_average.toFixed(1)) : '—',
        runtime: 'Movie',
        genres: (item.genre_ids || []).map((gid) => tmdbGenreMap[gid]).filter(Boolean).slice(0, 2),
        poster: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : '',
        overview: item.overview || `Streaming via VidBolt using TMDB ID ${item.id}.`
      }));
    } catch {
      return null;
    }
  }

  async function searchWikidataMovies(query) {
    try {
      const searchUrl = (term) =>
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(term)}&language=en&limit=8&format=json&origin=*`;

      const [resBase, resFilm] = await Promise.all([
        fetch(searchUrl(query)),
        fetch(searchUrl(`${query} film`))
      ]);

      const [dataBase, dataFilm] = await Promise.all([
        resBase.ok ? resBase.json() : { search: [] },
        resFilm.ok ? resFilm.json() : { search: [] }
      ]);

      const qIds = Array.from(
        new Set([...(dataFilm.search || []), ...(dataBase.search || [])].map((item) => item.id))
      ).slice(0, 14);

      if (!qIds.length) return [];

      const entRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(qIds.join('|'))}&props=labels|descriptions|claims&languages=en&format=json&origin=*`
      );
      if (!entRes.ok) return [];
      const entData = await entRes.json();

      const results = [];
      const seenTmdb = new Set();

      Object.values(entData.entities || {}).forEach((ent) => {
        const tmdbClaim = ent.claims?.P4947?.[0]?.mainsnak?.datavalue?.value;
        const tmdbId = Number(tmdbClaim);
        if (!tmdbId || seenTmdb.has(tmdbId)) return;
        seenTmdb.add(tmdbId);

        const title = ent.labels?.en?.value || `TMDB #${tmdbId}`;
        const desc = ent.descriptions?.en?.value || '';
        const dateStr = ent.claims?.P577?.[0]?.mainsnak?.datavalue?.value?.time || '';
        const yearMatch = dateStr.match(/\+?(\d{4})/);
        const year = yearMatch ? Number(yearMatch[1]) : '—';

        results.push({
          id: tmdbId,
          title,
          year,
          rating: 'TMDB',
          runtime: 'Movie',
          genres: ['Film'],
          poster: '',
          overview: desc ? `${title} (${desc}). Streaming via VidBolt using TMDB ID ${tmdbId}.` : `Streaming via VidBolt using TMDB ID ${tmdbId}.`
        });
      });

      return results.slice(0, 8);
    } catch {
      return [];
    }
  }

  async function loadTmdbGenresIfConfigured() {
    const apiKey = getApiKey();
    if (!serverTmdbEnabled && !apiKey) return;
    try {
      const url = serverTmdbEnabled
        ? '/api/tmdb/genres'
        : `https://api.themoviedb.org/3/genre/movie/list?api_key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      tmdbGenreMap = {};
      (data.genres || []).forEach((g) => {
        tmdbGenreMap[g.id] = g.name;
      });
    } catch {
      // Ignore network errors
    }
  }

  // Player Control
  function showLoading(tmdbId) {
    loadingTmdbId.textContent = tmdbId;
    playerLoading.classList.remove('loaded');
    clearTimeout(loadingTimeout);
    loadingTimeout = setTimeout(() => {
      playerLoading.classList.add('loaded');
    }, 3500);
  }

  playerIframe.addEventListener('load', () => {
    clearTimeout(loadingTimeout);
    playerLoading.classList.add('loaded');
  });

  function updatePlayerMeta(movie) {
    currentMovie = movie;
    playerTitle.textContent = movie.title;
    playerTmdbBadge.textContent = `TMDB #${movie.id}`;
    metaYear.textContent = movie.year || '—';
    metaRating.textContent = `★ ${movie.rating || '—'}`;
    metaRuntime.textContent = movie.runtime || 'Movie';
    metaGenres.textContent = (movie.genres && movie.genres.length) ? movie.genres.join(' • ') : 'Movie';
    playerOverview.textContent = movie.overview || `Streaming TMDB ID ${movie.id} on VidBolt Stream.`;
    btnTmdbLink.href = `https://www.themoviedb.org/movie/${movie.id}`;
    updateWatchlistButtonState();
    highlightPlayingCard(movie.id);
  }

  async function playMovieById(tmdbId, knownMovie = null, { scroll = true } = {}) {
    const cleanId = Number(tmdbId);
    if (!Number.isFinite(cleanId) || cleanId <= 0) {
      showToast('Please enter a valid numeric TMDB ID.');
      return;
    }

    showLoading(cleanId);
    const targetSrc = `https://vidbolt.st/movie/${cleanId}`;
    playerIframe.src = targetSrc;
    quickTmdbInput.value = String(cleanId);
    directIdInput.value = String(cleanId);

    // Update shareable URL query parameter
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tmdb', String(cleanId));
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore if file:// restricts replaceState
    }

    const catalogMatch = knownMovie || findInCatalog(cleanId);
    const provisional = catalogMatch || {
      id: cleanId,
      title: `TMDB Movie #${cleanId}`,
      year: '—',
      rating: '—',
      runtime: 'Stream',
      genres: ['TMDB Direct'],
      poster: '',
      overview: `Playing TMDB ID ${cleanId} directly from vidbolt.st/movie/${cleanId}.`
    };

    updatePlayerMeta(provisional);
    addToHistory(provisional);

    if (scroll) {
      document.getElementById('player-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // If TMDB API is configured (server env or client key), enrich metadata live
    if (!catalogMatch && hasLiveTmdb()) {
      const liveMovie = await fetchTmdbMovieById(cleanId);
      if (liveMovie && currentMovie && Number(currentMovie.id) === cleanId) {
        updatePlayerMeta(liveMovie);
        addToHistory(liveMovie);
      }
    }
  }

  // Watchlist & History
  function getWatchlist() {
    return readJsonStorage(STORAGE_KEYS.WATCHLIST, []);
  }

  function isInWatchlist(id) {
    return getWatchlist().some((m) => Number(m.id) === Number(id));
  }

  function updateWatchlistButtonState() {
    if (!currentMovie) return;
    const saved = isInWatchlist(currentMovie.id);
    watchlistBtnIcon.textContent = saved ? '✓' : '+';
    watchlistBtnText.textContent = saved ? 'In My List' : 'Add to My List';
  }

  function toggleWatchlist(movie) {
    if (!movie) return;
    let list = getWatchlist();
    if (isInWatchlist(movie.id)) {
      list = list.filter((m) => Number(m.id) !== Number(movie.id));
      showToast(`Removed "${movie.title}" from My List`);
    } else {
      list.unshift(movie);
      showToast(`Added "${movie.title}" to My List`);
    }
    writeJsonStorage(STORAGE_KEYS.WATCHLIST, list);
    updateWatchlistButtonState();
    renderWatchlist();
  }

  function addToHistory(movie) {
    let history = readJsonStorage(STORAGE_KEYS.HISTORY, []);
    history = history.filter((m) => Number(m.id) !== Number(movie.id));
    history.unshift(movie);
    history = history.slice(0, 10);
    writeJsonStorage(STORAGE_KEYS.HISTORY, history);
    renderHistory();
  }

  function renderWatchlist() {
    const list = getWatchlist();
    watchlistCount.textContent = String(list.length);
    if (!list.length) {
      watchlistSection.classList.add('hidden');
      watchlistGrid.innerHTML = '';
      return;
    }
    watchlistSection.classList.remove('hidden');
    renderMovieCards(watchlistGrid, list);
  }

  function renderHistory() {
    const history = readJsonStorage(STORAGE_KEYS.HISTORY, []);
    if (!history.length) {
      historySection.classList.add('hidden');
      historyGrid.innerHTML = '';
      return;
    }
    historySection.classList.remove('hidden');
    renderMovieCards(historyGrid, history);
  }

  // Rendering Cards
  function createMovieCard(movie) {
    const card = document.createElement('article');
    card.className = 'movie-card';
    card.dataset.tmdbId = String(movie.id);
    if (currentMovie && Number(currentMovie.id) === Number(movie.id)) {
      card.classList.add('is-playing');
    }

    const posterHtml = movie.poster
      ? `<img class="movie-poster" src="${escapeHtml(movie.poster)}" alt="${escapeHtml(movie.title)} poster" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.classList.remove('hidden');" />
         <div class="poster-fallback hidden">${escapeHtml(movie.title)}</div>`
      : `<div class="poster-fallback">${escapeHtml(movie.title)}</div>`;

    card.innerHTML = `
      <div class="movie-poster-wrap">
        ${posterHtml}
        <span class="card-tmdb-tag">TMDB #${escapeHtml(movie.id)}</span>
        <span class="card-rating-tag">★ ${escapeHtml(movie.rating || '—')}</span>
        <div class="card-play-overlay">
          <div class="play-circle" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M8 5v14l11-7z"/></svg>
          </div>
        </div>
      </div>
      <div class="movie-card-body">
        <h3 class="movie-card-title" title="${escapeHtml(movie.title)}">${escapeHtml(movie.title)}</h3>
        <div class="movie-card-meta">
          <span>${escapeHtml(movie.year || '—')}</span>
          <span>${escapeHtml((movie.genres && movie.genres[0]) || 'Movie')}</span>
        </div>
      </div>
    `;

    card.addEventListener('click', () => {
      playMovieById(movie.id, movie, { scroll: true });
    });

    return card;
  }

  function renderMovieCards(container, movies) {
    container.innerHTML = '';
    const fragment = document.createDocumentFragment();
    movies.forEach((m) => fragment.appendChild(createMovieCard(m)));
    container.appendChild(fragment);
  }

  function highlightPlayingCard(tmdbId) {
    document.querySelectorAll('.movie-card').forEach((card) => {
      card.classList.toggle('is-playing', Number(card.dataset.tmdbId) === Number(tmdbId));
    });
  }

  function renderCatalog() {
    const all = (window.VIDBOLT_CATALOG || []).filter((m) => m.id !== DEFAULT_TMDB_ID || activeGenre === 'All');
    const filtered = activeGenre === 'All'
      ? all
      : all.filter((m) => Array.isArray(m.genres) && m.genres.includes(activeGenre));
    renderMovieCards(movieGrid, filtered);
  }

  // Search Engine (Title + Direct TMDB ID)
  function hideSearchResults() {
    searchResults.classList.add('hidden');
  }

  function renderSearchResults(items, directId = null) {
    searchResults.innerHTML = '';

    if (directId) {
      const directRow = document.createElement('div');
      directRow.className = 'search-result-item';
      directRow.innerHTML = `
        <div class="search-result-thumb" style="display:flex;align-items:center;justify-content:center;font-family:'JetBrains Mono',monospace;font-size:0.75rem;color:#ffd166;">ID</div>
        <div class="search-result-info">
          <div class="search-result-title">Play TMDB ID #${escapeHtml(directId)} directly</div>
          <div class="search-result-meta">vidbolt.st/movie/${escapeHtml(directId)}</div>
        </div>
        <button type="button" class="search-result-play">Play Now</button>
      `;
      directRow.addEventListener('click', () => {
        hideSearchResults();
        playMovieById(directId);
      });
      searchResults.appendChild(directRow);
    }

    if (items && items.length) {
      items.forEach((movie) => {
        const row = document.createElement('div');
        row.className = 'search-result-item';
        const thumb = movie.poster
          ? `<img class="search-result-thumb" src="${escapeHtml(movie.poster)}" alt="" />`
          : `<div class="search-result-thumb" style="display:flex;align-items:center;justify-content:center;font-size:0.7rem;color:#9aa4b8;">TMDB</div>`;

        row.innerHTML = `
          ${thumb}
          <div class="search-result-info">
            <div class="search-result-title">${escapeHtml(movie.title)}</div>
            <div class="search-result-meta">
              <span>TMDB #${escapeHtml(movie.id)}</span>
              <span>•</span>
              <span>${escapeHtml(movie.year || '—')}</span>
              <span>•</span>
              <span>★ ${escapeHtml(movie.rating || '—')}</span>
            </div>
          </div>
          <button type="button" class="search-result-play">Play</button>
        `;
        row.addEventListener('click', () => {
          searchInput.value = movie.title;
          hideSearchResults();
          playMovieById(movie.id, movie);
        });
        searchResults.appendChild(row);
      });
    } else if (!directId) {
      const empty = document.createElement('div');
      empty.style.padding = '14px';
      empty.style.fontSize = '0.86rem';
      empty.style.color = '#9aa4b8';
      empty.innerHTML = getApiKey()
        ? 'No movies found on TMDB for that query. Try a different title or enter a numeric TMDB ID.'
        : 'No matches in built-in catalog. Enter a numeric <strong>TMDB ID</strong> directly, or add a free TMDB API key in settings for full live search.';
      searchResults.appendChild(empty);
    }

    searchResults.classList.remove('hidden');
  }

  let latestSearchToken = 0;

  function mergeMovieResults(primary, secondary) {
    const seen = new Set();
    const merged = [];
    [...primary, ...secondary].forEach((m) => {
      const id = Number(m.id);
      if (!id || seen.has(id)) return;
      seen.add(id);
      merged.push(m);
    });
    return merged;
  }

  async function handleSearchInput() {
    const query = searchInput.value.trim();
    searchClear.classList.toggle('hidden', !query);

    if (!query) {
      hideSearchResults();
      return;
    }

    const token = ++latestSearchToken;
    const directId = extractTmdbId(query);
    const localMatches = (window.VIDBOLT_CATALOG || []).filter((m) =>
      m.title.toLowerCase().includes(query.toLowerCase()) || String(m.id) === String(directId)
    );

    // Immediately show matching local results + direct TMDB ID option
    renderSearchResults(localMatches, directId);

    if (query.length < 2 || directId) return;

    if (hasLiveTmdb()) {
      const apiResults = await searchTmdbMovies(query);
      if (token !== latestSearchToken) return;
      if (apiResults && apiResults.length) {
        renderSearchResults(mergeMovieResults(localMatches, apiResults), directId);
      }
      return;
    }

    // Live title-to-TMDB lookup via Wikidata (no API key required)
    const liveResults = await searchWikidataMovies(query);
    if (token !== latestSearchToken) return;
    if (liveResults.length) {
      renderSearchResults(mergeMovieResults(localMatches, liveResults), directId);
    }
  }

  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(handleSearchInput, 220);
  });

  searchInput.addEventListener('focus', () => {
    if (searchInput.value.trim()) handleSearchInput();
  });

  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchClear.classList.add('hidden');
    hideSearchResults();
    searchInput.focus();
  });

  searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = searchInput.value.trim();
    if (!query) return;

    const directId = extractTmdbId(query);
    if (directId) {
      hideSearchResults();
      playMovieById(directId);
      return;
    }

    if (hasLiveTmdb()) {
      const apiResults = await searchTmdbMovies(query);
      if (apiResults && apiResults.length) {
        hideSearchResults();
        playMovieById(apiResults[0].id, apiResults[0]);
        return;
      }
    }

    const localMatch = (window.VIDBOLT_CATALOG || []).find((m) =>
      m.title.toLowerCase().includes(query.toLowerCase())
    );
    if (localMatch) {
      hideSearchResults();
      playMovieById(localMatch.id, localMatch);
      return;
    }

    const liveResults = await searchWikidataMovies(query);
    if (liveResults.length) {
      hideSearchResults();
      playMovieById(liveResults[0].id, liveResults[0]);
    } else {
      handleSearchInput();
    }
  });

  document.addEventListener('click', (e) => {
    if (!document.getElementById('search-wrapper').contains(e.target)) {
      hideSearchResults();
    }
  });

  // Quick TMDB & Direct Launcher Forms
  quickTmdbForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = extractTmdbId(quickTmdbInput.value);
    if (!id) {
      showToast('Enter a valid TMDB ID (e.g. 27205)');
      return;
    }
    quickTmdbInput.value = '';
    playMovieById(id);
  });

  directIdForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = extractTmdbId(directIdInput.value);
    if (!id) {
      showToast('Could not find a TMDB ID in that input.');
      return;
    }
    playMovieById(id);
  });

  // Player Toolbar Controls
  btnAspect.addEventListener('click', () => {
    playerViewport.classList.remove(ASPECT_RATIOS[aspectIndex].className);
    aspectIndex = (aspectIndex + 1) % ASPECT_RATIOS.length;
    playerViewport.classList.add(ASPECT_RATIOS[aspectIndex].className);
    aspectLabel.textContent = ASPECT_RATIOS[aspectIndex].label;
  });

  function toggleLights() {
    const active = document.body.classList.toggle('lights-off');
    btnLights.classList.toggle('active', active);
  }

  function toggleTheater() {
    const active = document.body.classList.toggle('theater-mode');
    btnTheater.classList.toggle('active', active);
  }

  function toggleFullscreen() {
    const target = document.getElementById('player-shell');
    if (!document.fullscreenElement) {
      target.requestFullscreen?.().catch(() => {
        showToast('Fullscreen is blocked by browser permissions.');
      });
    } else {
      document.exitFullscreen?.();
    }
  }

  btnLights.addEventListener('click', toggleLights);
  document.getElementById('lights-backdrop').addEventListener('click', toggleLights);
  btnTheater.addEventListener('click', toggleTheater);
  btnFullscreen.addEventListener('click', toggleFullscreen);

  btnReload.addEventListener('click', () => {
    const id = currentMovie ? currentMovie.id : DEFAULT_TMDB_ID;
    showLoading(id);
    playerIframe.src = `https://vidbolt.st/movie/${id}`;
    showToast(`Reloading stream #${id}...`);
  });

  btnShare.addEventListener('click', async () => {
    const id = currentMovie ? currentMovie.id : DEFAULT_TMDB_ID;
    const shareUrl = `${window.location.origin}${window.location.pathname}?tmdb=${id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(`Copied stream link for TMDB #${id}`);
    } catch {
      showToast(`Stream link: ?tmdb=${id}`);
    }
  });

  btnWatchlistToggle.addEventListener('click', () => toggleWatchlist(currentMovie));

  clearHistoryBtn.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEYS.HISTORY);
    renderHistory();
    showToast('Watch history cleared');
  });

  // Genre Filters
  document.getElementById('genre-filters').addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill) return;
    activeGenre = pill.dataset.genre;
    document.querySelectorAll('.filter-pill').forEach((el) => el.classList.toggle('active', el === pill));
    renderCatalog();
  });

  // TMDB API Key Modal
  function updateApiStatusUI() {
    const live = hasLiveTmdb();
    apiStatusDot.classList.toggle('live', live);
    if (serverTmdbEnabled) {
      apiStatusLabel.textContent = 'TMDB Live (Env)';
    } else if (getApiKey()) {
      apiStatusLabel.textContent = 'TMDB Live';
    } else {
      apiStatusLabel.textContent = 'Catalog Mode';
    }
  }

  function openModal() {
    tmdbApiKeyInput.value = getApiKey();
    tmdbModal.classList.remove('hidden');
  }

  function closeModal() {
    tmdbModal.classList.add('hidden');
  }

  tmdbSettingsBtn.addEventListener('click', openModal);
  footerTmdbBtn.addEventListener('click', openModal);
  modalBackdrop.addEventListener('click', closeModal);
  modalClose.addEventListener('click', closeModal);

  tmdbKeyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = tmdbApiKeyInput.value.trim();
    if (key) {
      localStorage.setItem(STORAGE_KEYS.API_KEY, key);
      await loadTmdbGenresIfConfigured();
      showToast('TMDB Live Search enabled!');
    } else {
      localStorage.removeItem(STORAGE_KEYS.API_KEY);
      showToast('Switched to Built-in Catalog Mode');
    }
    updateApiStatusUI();
    closeModal();
  });

  tmdbKeyClear.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEYS.API_KEY);
    tmdbApiKeyInput.value = '';
    updateApiStatusUI();
    closeModal();
    showToast('Switched to Built-in Catalog Mode');
  });

  // Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') {
        e.target.blur();
        hideSearchResults();
      }
      return;
    }

    if (e.key === '/') {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key.toLowerCase() === 'f') {
      toggleFullscreen();
    } else if (e.key.toLowerCase() === 't') {
      toggleTheater();
    } else if (e.key.toLowerCase() === 'l') {
      toggleLights();
    } else if (e.key === 'Escape' && !tmdbModal.classList.contains('hidden')) {
      closeModal();
    }
  });

  // Init
  async function init() {
    document.getElementById('current-year').textContent = String(new Date().getFullYear());
    await detectServerConfig();
    updateApiStatusUI();
    loadTmdbGenresIfConfigured();
    renderCatalog();
    renderWatchlist();
    renderHistory();

    const params = new URLSearchParams(window.location.search);
    const initialId = extractTmdbId(params.get('tmdb')) || DEFAULT_TMDB_ID;
    playMovieById(initialId, findInCatalog(initialId), { scroll: false });
  }

  init();
})();
