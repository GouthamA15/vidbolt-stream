(() => {
  const STORAGE_KEYS = {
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
  let aspectIndex = 0;
  let searchDebounce = null;
  let loadingTimeout = null;
  let latestSearchToken = 0;
  let genreMap = {};
  let serverLive = false;
  let catalogMovies = [];

  // Elements
  const siteHeader = document.getElementById('site-header');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const primaryNav = document.getElementById('primary-nav');
  const backToTopBtn = document.getElementById('back-to-top');
  const playerIframe = document.getElementById('vidbolt-player');
  const playerViewport = document.getElementById('player-viewport');
  const playerLoading = document.getElementById('player-loading');
  const playerTitle = document.getElementById('player-title');
  const metaYear = document.getElementById('meta-year');
  const metaRating = document.getElementById('meta-rating');
  const metaRuntime = document.getElementById('meta-runtime');
  const metaGenres = document.getElementById('meta-genres');
  const playerOverview = document.getElementById('player-overview');

  const searchForm = document.getElementById('search-form');
  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const searchResults = document.getElementById('search-results');

  const movieGrid = document.getElementById('movie-grid');
  const catalogHeading = document.getElementById('catalog-heading');
  const watchlistGrid = document.getElementById('watchlist-grid');
  const watchlistEmpty = document.getElementById('watchlist-empty');
  const watchlistCount = document.getElementById('watchlist-count');
  const clearWatchlistBtn = document.getElementById('clear-watchlist-btn');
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

  const apiStatusDot = document.getElementById('api-status-dot');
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
    }, 2600);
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

  function extractMovieId(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return null;

    const directMatch = trimmed.match(/^#?(\d{1,10})$/);
    if (directMatch) return Number(directMatch[1]);

    const urlMatch = trimmed.match(/(?:themoviedb\.org|vidbolt\.st)\/movie\/(\d+)/i);
    if (urlMatch) return Number(urlMatch[1]);

    return null;
  }

  function mapMovieItem(item) {
    return {
      id: item.id,
      title: item.title || item.original_title || `Movie #${item.id}`,
      year: item.release_date ? Number(item.release_date.slice(0, 4)) : '—',
      rating: item.vote_average ? Number(item.vote_average.toFixed(1)) : '—',
      runtime: 'Movie',
      genres: (item.genre_ids || []).map((gid) => genreMap[gid]).filter(Boolean).slice(0, 2),
      poster: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : '',
      overview: item.overview || 'Stream in high definition on VidBolt Stream.'
    };
  }

  // Server API Helpers
  async function detectServerConfig() {
    if (window.location.protocol === 'file:') return;
    try {
      const res = await fetch('/api/config');
      if (!res.ok) return;
      const data = await res.json();
      serverLive = Boolean(data.tmdbConfigured);
    } catch {
      serverLive = false;
    }
  }

  function updateStatusDot() {
    apiStatusDot.classList.toggle('live', serverLive);
    apiStatusDot.classList.toggle('offline', !serverLive);
    const label = serverLive ? 'Live' : 'Offline';
    apiStatusDot.title = label;
    apiStatusDot.setAttribute('aria-label', label);
  }

  async function loadGenres() {
    if (!serverLive) return;
    try {
      const res = await fetch('/api/tmdb/genres');
      if (!res.ok) return;
      const data = await res.json();
      genreMap = {};
      (data.genres || []).forEach((g) => {
        genreMap[g.id] = g.name;
      });
    } catch {
      // Ignore network errors
    }
  }

  async function fetchMovieDetails(id) {
    if (!serverLive) return null;
    try {
      const res = await fetch(`/api/tmdb/movie/${id}`);
      if (!res.ok) return null;
      const data = await res.json();
      return {
        id: data.id,
        title: data.title || data.original_title || `Movie #${id}`,
        year: data.release_date ? Number(data.release_date.slice(0, 4)) : '—',
        rating: data.vote_average ? Number(data.vote_average.toFixed(1)) : '—',
        runtime: data.runtime ? `${data.runtime} min` : 'Movie',
        genres: Array.isArray(data.genres) && data.genres.length ? data.genres.map((g) => g.name).slice(0, 3) : ['Movie'],
        poster: data.poster_path ? `https://image.tmdb.org/t/p/w500${data.poster_path}` : '',
        overview: data.overview || 'Stream in high definition on VidBolt Stream.'
      };
    } catch {
      return null;
    }
  }

  async function searchMoviesRemote(query) {
    if (!serverLive) return null;
    try {
      const res = await fetch(`/api/tmdb/search?query=${encodeURIComponent(query)}`);
      if (!res.ok) return null;
      const data = await res.json();
      return (data.results || []).slice(0, 15).map(mapMovieItem);
    } catch {
      return null;
    }
  }

  async function fetchCatalog(genreId = '') {
    if (!serverLive) return [];
    const endpoint = genreId
      ? `/api/tmdb/discover?genre=${encodeURIComponent(genreId)}`
      : '/api/tmdb/trending';
    const res = await fetch(endpoint);
    if (!res.ok) throw new Error('Catalog fetch failed');
    const data = await res.json();
    return (data.results || []).map(mapMovieItem);
  }

  async function searchFallbackCatalog(query) {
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
      const seen = new Set();

      Object.values(entData.entities || {}).forEach((ent) => {
        const idClaim = ent.claims?.P4947?.[0]?.mainsnak?.datavalue?.value;
        const movieId = Number(idClaim);
        if (!movieId || seen.has(movieId)) return;
        seen.add(movieId);

        const title = ent.labels?.en?.value || `Movie #${movieId}`;
        const desc = ent.descriptions?.en?.value || '';
        const dateStr = ent.claims?.P577?.[0]?.mainsnak?.datavalue?.value?.time || '';
        const yearMatch = dateStr.match(/\+?(\d{4})/);
        const year = yearMatch ? Number(yearMatch[1]) : '—';

        results.push({
          id: movieId,
          title,
          year,
          rating: '—',
          runtime: 'Movie',
          genres: ['Film'],
          poster: '',
          overview: desc ? `${title} (${desc}).` : 'Stream in high definition on VidBolt Stream.'
        });
      });

      return results.slice(0, 8);
    } catch {
      return [];
    }
  }

  // Player Control
  function showLoading() {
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
    metaYear.textContent = movie.year || '—';
    metaRating.textContent = `★ ${movie.rating || '—'}`;
    metaRuntime.textContent = movie.runtime || 'Movie';
    metaGenres.textContent = (movie.genres && movie.genres.length) ? movie.genres.join(' • ') : 'Movie';
    playerOverview.textContent = movie.overview || 'Stream in high definition on VidBolt Stream.';
    updateWatchlistButtonState();
    highlightPlayingCard(movie.id);
  }

  async function playMovieById(movieId, knownMovie = null, { scroll = true, recordHistory = true } = {}) {
    const cleanId = Number(movieId);
    if (!Number.isFinite(cleanId) || cleanId <= 0) {
      showToast('Please enter a valid movie title or ID.');
      return;
    }

    showLoading();
    playerIframe.src = `https://vidbolt.st/movie/${cleanId}`;

    try {
      const url = new URL(window.location.href);
      url.searchParams.set('v', String(cleanId));
      url.searchParams.delete('tmdb');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore if replaceState is restricted
    }

    const match = knownMovie || catalogMovies.find((m) => Number(m.id) === cleanId) || null;
    const provisional = match || {
      id: cleanId,
      title: `Movie #${cleanId}`,
      year: '—',
      rating: '—',
      runtime: 'Stream',
      genres: ['Movie'],
      poster: '',
      overview: 'Stream in high definition on VidBolt Stream.'
    };

    updatePlayerMeta(provisional);
    if (recordHistory) addToSearchHistory(provisional);

    if (scroll) {
      document.getElementById('player-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    if (serverLive) {
      const details = await fetchMovieDetails(cleanId);
      if (details && currentMovie && Number(currentMovie.id) === cleanId) {
        updatePlayerMeta(details);
        if (recordHistory) addToSearchHistory(details);
      }
    }
  }

  // My List (Watchlist) & Recently Played (History)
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
    if (!movie || !movie.id) {
      showToast('Select a movie first to add it to My List.');
      return;
    }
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

  function removeFromWatchlist(id) {
    const list = getWatchlist().filter((m) => Number(m.id) !== Number(id));
    writeJsonStorage(STORAGE_KEYS.WATCHLIST, list);
    updateWatchlistButtonState();
    renderWatchlist();
    showToast('Removed from My List');
  }

  function addToSearchHistory(movie) {
    let history = readJsonStorage(STORAGE_KEYS.HISTORY, []);
    history = history.filter((m) => Number(m.id) !== Number(movie.id));
    history.unshift(movie);
    history = history.slice(0, 14);
    writeJsonStorage(STORAGE_KEYS.HISTORY, history);
    renderHistory();
  }

  function removeFromHistory(id) {
    const history = readJsonStorage(STORAGE_KEYS.HISTORY, []).filter((m) => Number(m.id) !== Number(id));
    writeJsonStorage(STORAGE_KEYS.HISTORY, history);
    renderHistory();
    showToast('Removed from Recently Searched');
  }

  function renderWatchlist() {
    const list = getWatchlist();
    watchlistCount.textContent = String(list.length);
    if (!list.length) {
      watchlistEmpty.classList.remove('hidden');
      clearWatchlistBtn.classList.add('hidden');
      watchlistGrid.innerHTML = '';
      return;
    }
    watchlistEmpty.classList.add('hidden');
    clearWatchlistBtn.classList.remove('hidden');
    renderMovieCards(watchlistGrid, list, { onRemove: removeFromWatchlist, removeLabel: 'Remove from My List' });
  }

  function renderHistory() {
    const history = readJsonStorage(STORAGE_KEYS.HISTORY, []);
    if (!history.length) {
      historySection.classList.add('hidden');
      historyGrid.innerHTML = '';
      return;
    }
    historySection.classList.remove('hidden');
    historySection.classList.add('is-visible');
    renderMovieCards(historyGrid, history, { onRemove: removeFromHistory, removeLabel: 'Remove from history' });
  }

  // Rendering Cards
  function createMovieCard(movie, { onRemove = null, removeLabel = 'Remove' } = {}) {
    const card = document.createElement('article');
    card.className = 'movie-card';
    card.dataset.movieId = String(movie.id);
    if (currentMovie && Number(currentMovie.id) === Number(movie.id)) {
      card.classList.add('is-playing');
    }

    const posterHtml = movie.poster
      ? `<img class="movie-poster" src="${escapeHtml(movie.poster)}" alt="${escapeHtml(movie.title)}" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.classList.remove('hidden');" />
         <div class="poster-fallback hidden">${escapeHtml(movie.title)}</div>`
      : `<div class="poster-fallback">${escapeHtml(movie.title)}</div>`;

    const removeBtnHtml = onRemove
      ? `<button type="button" class="card-remove-btn" title="${escapeHtml(removeLabel)}" aria-label="${escapeHtml(removeLabel)}">&times;</button>`
      : '';

    card.innerHTML = `
      <div class="movie-poster-wrap">
        ${posterHtml}
        <span class="card-rating-tag">★ ${escapeHtml(movie.rating || '—')}</span>
        ${removeBtnHtml}
        <div class="card-play-overlay">
          <div class="play-circle" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20"><path d="M8 5v14l11-7z"/></svg>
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

    if (onRemove) {
      const removeBtn = card.querySelector('.card-remove-btn');
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onRemove(movie.id);
      });
    }

    card.addEventListener('click', () => {
      playMovieById(movie.id, movie, { scroll: true, recordHistory: false });
    });

    return card;
  }

  function renderMovieCards(container, movies, options = {}) {
    container.innerHTML = '';
    const fragment = document.createDocumentFragment();
    movies.forEach((m) => fragment.appendChild(createMovieCard(m, options)));
    container.appendChild(fragment);
  }

  function highlightPlayingCard(movieId) {
    document.querySelectorAll('.movie-card').forEach((card) => {
      card.classList.toggle('is-playing', Number(card.dataset.movieId) === Number(movieId));
    });
  }

  function renderCatalogSkeleton(count = 12) {
    movieGrid.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const sk = document.createElement('div');
      sk.className = 'skeleton-card';
      movieGrid.appendChild(sk);
    }
  }

  async function loadAndRenderCatalog(genreId = '', genreName = 'Trending This Week') {
    catalogHeading.textContent = genreId ? `Popular ${genreName}` : 'Trending This Week';
    renderCatalogSkeleton();

    try {
      const movies = await fetchCatalog(genreId);
      catalogMovies = movies;
      if (!movies.length) {
        movieGrid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><p>No movies available right now. Try searching above.</p></div>';
        return;
      }
      renderMovieCards(movieGrid, movies);
    } catch {
      movieGrid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;"><p>Unable to load movies right now. Please try again shortly.</p></div>';
    }
  }

  // Search Engine
  function hideSearchResults() {
    searchResults.classList.add('hidden');
  }

  function renderSearchResults(items, directId = null) {
    searchResults.innerHTML = '';

    if (directId) {
      const directRow = document.createElement('div');
      directRow.className = 'search-result-item';
      directRow.innerHTML = `
        <div class="search-result-thumb" style="display:flex;align-items:center;justify-content:center;font-size:0.78rem;font-weight:700;color:#ffb800;">▶</div>
        <div class="search-result-info">
          <div class="search-result-title">Play Movie #${escapeHtml(directId)}</div>
          <div class="search-result-meta">Direct stream</div>
        </div>
        <button type="button" class="search-result-play">Play</button>
      `;
      directRow.addEventListener('click', () => {
        hideSearchResults();
        playMovieById(directId, null, { scroll: true, recordHistory: true });
      });
      searchResults.appendChild(directRow);
    }

    if (items && items.length) {
      items.forEach((movie) => {
        const row = document.createElement('div');
        row.className = 'search-result-item';
        const thumb = movie.poster
          ? `<img class="search-result-thumb" src="${escapeHtml(movie.poster)}" alt="" />`
          : `<div class="search-result-thumb" style="display:flex;align-items:center;justify-content:center;font-size:0.75rem;color:#9aa4b8;">▶</div>`;

        row.innerHTML = `
          ${thumb}
          <div class="search-result-info">
            <div class="search-result-title">${escapeHtml(movie.title)}</div>
            <div class="search-result-meta">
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
          playMovieById(movie.id, movie, { scroll: true, recordHistory: true });
        });
        searchResults.appendChild(row);
      });
    } else if (!directId) {
      const empty = document.createElement('div');
      empty.style.padding = '14px';
      empty.style.fontSize = '0.86rem';
      empty.style.color = '#9aa4b8';
      empty.textContent = 'No matching movies found. Try another title.';
      searchResults.appendChild(empty);
    }

    searchResults.classList.remove('hidden');
  }

  async function handleSearchInput() {
    const query = searchInput.value.trim();
    searchClear.classList.toggle('hidden', !query);

    if (!query) {
      hideSearchResults();
      return;
    }

    const token = ++latestSearchToken;
    const directId = extractMovieId(query);

    if (directId) {
      renderSearchResults([], directId);
      return;
    }

    if (query.length < 2) return;

    if (serverLive) {
      const apiResults = await searchMoviesRemote(query);
      if (token !== latestSearchToken) return;
      renderSearchResults(apiResults || [], null);
      return;
    }

    const liveResults = await searchFallbackCatalog(query);
    if (token !== latestSearchToken) return;
    renderSearchResults(liveResults, null);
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

    const directId = extractMovieId(query);
    if (directId) {
      hideSearchResults();
      playMovieById(directId, null, { scroll: true, recordHistory: true });
      return;
    }

    const results = serverLive
      ? await searchMoviesRemote(query)
      : await searchFallbackCatalog(query);

    if (results && results.length) {
      hideSearchResults();
      playMovieById(results[0].id, results[0], { scroll: true, recordHistory: true });
    } else {
      renderSearchResults([], null);
    }
  });

  document.addEventListener('click', (e) => {
    if (!document.getElementById('search-wrapper').contains(e.target)) {
      hideSearchResults();
    }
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
    if (!currentMovie) return;
    showLoading();
    playerIframe.src = `https://vidbolt.st/movie/${currentMovie.id}`;
    showToast('Reloading stream...');
  });

  btnShare.addEventListener('click', async () => {
    if (!currentMovie) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?v=${currentMovie.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(`Copied link for "${currentMovie.title}"`);
    } catch {
      showToast(`Share link: ?v=${currentMovie.id}`);
    }
  });

  btnWatchlistToggle.addEventListener('click', () => toggleWatchlist(currentMovie));

  clearWatchlistBtn.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEYS.WATCHLIST);
    updateWatchlistButtonState();
    renderWatchlist();
    showToast('My List cleared');
  });

  clearHistoryBtn.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEYS.HISTORY);
    renderHistory();
    showToast('Recently Searched cleared');
  });

  // Genre Filters (horizontal scroll tabs)
  document.getElementById('genre-filters').addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill) return;
    const genreId = pill.dataset.genreId || '';
    const genreName = pill.textContent.trim();
    document.querySelectorAll('.filter-pill').forEach((el) => el.classList.toggle('active', el === pill));
    pill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    loadAndRenderCatalog(genreId, genreName);
  });

  // Carousel Scroll Arrows
  document.querySelectorAll('.scroll-arrow-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.scrollTarget);
      if (!target) return;
      const dir = Number(btn.dataset.dir) || 1;
      target.scrollBy({ left: dir * 380, behavior: 'smooth' });
    });
  });

  // Mobile Hamburger Menu & Scroll Effects
  function closeMobileMenu() {
    mobileMenuBtn.classList.remove('open');
    primaryNav.classList.remove('open');
    mobileMenuBtn.setAttribute('aria-expanded', 'false');
  }

  function setupScrollEffects() {
    mobileMenuBtn.addEventListener('click', () => {
      const next = !primaryNav.classList.contains('open');
      mobileMenuBtn.classList.toggle('open', next);
      primaryNav.classList.toggle('open', next);
      mobileMenuBtn.setAttribute('aria-expanded', String(next));
    });

    document.addEventListener('click', (e) => {
      if (!siteHeader.contains(e.target)) closeMobileMenu();
    });

    const navLinks = document.querySelectorAll('.main-nav .nav-link');
    navLinks.forEach((link) => {
      link.addEventListener('click', () => {
        navLinks.forEach((l) => l.classList.toggle('active', l === link));
        closeMobileMenu();
      });
    });

    window.addEventListener('scroll', () => {
      const y = window.scrollY;
      siteHeader.classList.toggle('scrolled', y > 12);
      backToTopBtn.classList.toggle('hidden', y < 420);
    }, { passive: true });

    backToTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.08 });

      document.querySelectorAll('.reveal').forEach((el) => observer.observe(el));
    } else {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
    }
  }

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
    }
  });

  // Init
  async function init() {
    document.getElementById('current-year').textContent = String(new Date().getFullYear());
    setupScrollEffects();
    await detectServerConfig();
    updateStatusDot();
    await loadGenres();

    renderWatchlist();
    renderHistory();

    await loadAndRenderCatalog('', 'Trending This Week');

    const params = new URLSearchParams(window.location.search);
    const paramId = extractMovieId(params.get('v') || params.get('tmdb'));
    if (paramId) {
      await playMovieById(paramId, null, { scroll: false, recordHistory: false });
    } else if (catalogMovies.length > 0) {
      await playMovieById(catalogMovies[0].id, catalogMovies[0], { scroll: false, recordHistory: false });
    } else {
      playerTitle.textContent = 'Search for a Movie';
      playerOverview.textContent = 'Use the search bar above to find any movie and start streaming.';
      playerLoading.classList.add('loaded');
    }
  }

  init();
})();
