const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const state = { categories: [], category: '', sort: 'newest', q: '' };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDur = (s) => {
  s = Math.round(s || 0);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : m) + ':' + String(sec).padStart(2, '0');
};
const fmtNum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);
const ago = (t) => {
  const d = (Date.now() - t) / 1000;
  for (const [sec, unit] of [[31536000, 'year'], [2592000, 'month'], [604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']]) {
    if (d >= sec) { const n = Math.floor(d / sec); return `${n} ${unit}${n > 1 ? 's' : ''} ago`; }
  }
  return 'just now';
};
const api = async (url, opts) => {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
};

// ---------- traffic tracking ----------
function readId(store, key) {
  try {
    let id = store.getItem(key);
    if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); store.setItem(key, id); }
    return id;
  } catch { return ''; }
}
const visitorId = readId(localStorage, 'lnf-vid');
const sessionId = readId(sessionStorage, 'lnf-sid');
const sessionStart = Date.now();
function currentPath() {
  return location.pathname + location.search;
}
function isSearchBot() {
  return /googlebot|google-inspectiontool|storebot-google|bingbot|duckduckbot|yandex|baiduspider|applebot|slurp/i.test(navigator.userAgent || '');
}
function go(path) {
  if (location.pathname + location.search === path) {
    route();
    return;
  }
  history.pushState({}, '', path);
  route();
}
function track(type, extra = {}) {
  if (!ageOk()) return;
  if (type === 'page' && document.hidden) return;
  const payload = {
    type,
    vid: visitorId,
    sid: sessionId,
    path: currentPath(),
    title: document.title,
    referrer: document.referrer,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    lang: navigator.language || '',
    dur: Math.round((Date.now() - sessionStart) / 1000),
    genuine: true,
    ...extra,
  };
  fetch('/api/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}
function trackHeaders() {
  return { 'x-visitor-id': visitorId, 'x-session-id': sessionId };
}

// ---------- age gate ----------
function ageOk() { try { return localStorage.getItem('age-ok') === '1'; } catch { return false; } }
if (!ageOk() && !isSearchBot()) $('#age-gate').classList.remove('hidden');
$('#gate-confirm').onchange = () => { $('#gate-yes').disabled = !$('#gate-confirm').checked; };
$('#gate-yes').onclick = () => {
  if (!$('#gate-confirm').checked) return;
  try { localStorage.setItem('age-ok', '1'); } catch {}
  $('#age-gate').classList.add('hidden');
  startAds();
  trackGenuinePage();
};

// ---------- Adsterra ads ----------
let adsConfig = null;
let adsStarted = false;
function injectHtml(target, html) {
  if (!target) return;
  target.innerHTML = '';
  if (!html) { target.classList.add('hidden'); return; }
  target.classList.remove('hidden');
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  [...tmp.childNodes].forEach((node) => {
    if (node.nodeName === 'SCRIPT') {
      const script = document.createElement('script');
      [...node.attributes].forEach((attr) => script.setAttribute(attr.name, attr.value));
      script.textContent = node.textContent;
      target.appendChild(script);
    } else {
      target.appendChild(node.cloneNode(true));
    }
  });
  // Nested scripts inside wrappers also need to run.
  target.querySelectorAll('script').forEach((old) => {
    const script = document.createElement('script');
    [...old.attributes].forEach((attr) => script.setAttribute(attr.name, attr.value));
    script.textContent = old.textContent;
    old.replaceWith(script);
  });
}
function placeSlot(id, html) {
  let el = document.getElementById(id);
  if (!el) return;
  injectHtml(el, html);
}
function watchingNow() {
  return location.pathname.startsWith('/watch/');
}
function hideSlot(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = '';
  el.classList.add('hidden');
}
async function startAds() {
  if (adsStarted || !ageOk()) return;
  adsStarted = true;
  try { adsConfig = await api('/api/ads'); } catch { adsConfig = { enabled: false }; }
  if (!adsConfig.enabled) return;
  applySiteAds();
}
let popunderLoaded = false;
function applySiteAds() {
  if (!adsConfig?.enabled) return;
  if (watchingNow()) {
    hideSlot('ad-header');
    hideSlot('ad-footer');
    hideSlot('ad-social');
    hideSlot('ad-player');
    hideSlot('ad-watch-smartlink');
    return;
  }
  if (adsConfig.popunder && !popunderLoaded) {
    const hold = document.createElement('div');
    hold.id = 'ad-popunder-hold';
    document.head.appendChild(hold);
    injectHtml(hold, adsConfig.popunder);
    popunderLoaded = true;
  }
  placeSlot('ad-header', adsConfig.headerBanner);
  placeSlot('ad-footer', adsConfig.footerBanner);
  placeSlot('ad-social', adsConfig.socialBar);
  fillPageAds();
}
function layoutHomeNativeAds() {
  const root = document.getElementById('ad-home-native');
  if (!root) return;
  const mobile = window.innerWidth <= 700;
  root.querySelectorAll('[class*="bn-container"]').forEach((el) => {
    if (!mobile) {
      el.style.removeProperty('flex');
      el.style.removeProperty('width');
      el.style.removeProperty('max-width');
      return;
    }
    el.style.setProperty('flex', '0 0 50%', 'important');
    el.style.setProperty('width', '50%', 'important');
    el.style.setProperty('max-width', '50%', 'important');
  });
}
function watchHomeNativeAds() {
  const root = document.getElementById('ad-home-native');
  if (!root || root.dataset.layoutWatch === '1') return;
  root.dataset.layoutWatch = '1';
  const observer = new MutationObserver(() => layoutHomeNativeAds());
  observer.observe(root, { childList: true, subtree: true });
  window.addEventListener('resize', layoutHomeNativeAds);
}
function fillPageAds() {
  if (!adsConfig?.enabled) return;
  if (watchingNow()) { applySiteAds(); return; }
  placeSlot('ad-home-native', adsConfig.homeNative);
  placeSmartlink('ad-home-smartlink');
  watchHomeNativeAds();
  layoutHomeNativeAds();
}
function placeSmartlink(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const url = String(adsConfig?.smartlink || '').trim();
  if (!/^https?:\/\//i.test(url)) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = `<a class="smartlink" href="${esc(url)}" target="_blank" rel="noopener sponsored">More videos</a>`;
}
async function ensureAdsConfig() {
  if (adsConfig) return adsConfig;
  try { adsConfig = await api('/api/ads'); } catch { adsConfig = { enabled: false }; }
  return adsConfig;
}
function playAdCodes() {
  if (!adsConfig?.enabled) return [];
  const codes = [adsConfig.playAd1, adsConfig.playAd2]
    .map((code) => String(code || '').trim())
    .filter(Boolean);
  if (codes.length) return codes.slice(0, 2);
  return [adsConfig.homeNative, adsConfig.playerBanner].map((code) => String(code || '').trim()).filter(Boolean).slice(0, 2);
}
function loadPlayerAd(html) {
  injectHtml($('#player-ad-frame'), html);
}
function waitSeconds(seconds, labelEl) {
  return new Promise((resolve) => {
    let left = seconds;
    const tick = () => {
      if (!labelEl.isConnected) { resolve(); return; }
      if (left <= 0) { labelEl.textContent = ''; resolve(); return; }
      labelEl.textContent = `Please wait ${left}s`;
      left -= 1;
      setTimeout(tick, 1000);
    };
    tick();
  });
}
function wirePlayerAds(player) {
  const gate = $('#player-ad-gate');
  const bigPlay = $('#player-big-play');
  const label = $('#player-ad-label');
  const wait = $('#player-ad-wait');
  const cont = $('#player-ad-continue');
  let prerollDone = false;
  let showingAd = false;

  const hideGate = () => {
    gate.classList.add('hidden');
    cont.classList.add('hidden');
    wait.textContent = '';
    showingAd = false;
  };
  const showBigPlay = () => {
    if (!showingAd && player.paused) bigPlay.classList.remove('hidden');
  };

  async function runPlayAds() {
    if (showingAd || prerollDone) return;
    await ensureAdsConfig();
    const codes = playAdCodes();
    if (!codes.length) {
      prerollDone = true;
      bigPlay.classList.add('hidden');
      player.play().catch(() => {});
      return;
    }
    showingAd = true;
    prerollDone = false;
    player.pause();
    bigPlay.classList.add('hidden');
    gate.classList.remove('hidden');
    cont.classList.add('hidden');
    for (let i = 0; i < codes.length; i += 1) {
      if (!gate.isConnected) return;
      label.textContent = codes.length > 1 ? `Advertisement ${i + 1} of ${codes.length}` : 'Advertisement';
      loadPlayerAd(codes[i]);
      await waitSeconds(5, wait);
    }
    if (!gate.isConnected) return;
    hideGate();
    prerollDone = true;
    player.play().catch(() => {});
  }

  bigPlay.onclick = () => { runPlayAds(); };
  cont.onclick = () => {
    hideGate();
    player.play().catch(() => {});
  };
  player.addEventListener('play', () => {
    if (showingAd) { player.pause(); return; }
    if (!prerollDone) {
      player.pause();
      runPlayAds();
      return;
    }
    bigPlay.classList.add('hidden');
  });
  player.addEventListener('pause', () => {
    if (showingAd || player.ended) return;
    showBigPlay();
  });
  player.addEventListener('ended', () => {
    prerollDone = false;
    hideGate();
    showBigPlay();
  });
  player.addEventListener('playing', () => bigPlay.classList.add('hidden'));
}

// ---------- cards ----------
function card(v) {
  return `
  <a class="card" href="/watch/${v.id}" data-stream="${v.streamUrl}">
    <div class="thumb">
      ${v.thumbnailUrl ? `<img src="${v.thumbnailUrl}" alt="" loading="lazy">` : ''}
      ${v.duration ? `<span class="dur">${fmtDur(v.duration)}</span>` : ''}
    </div>
    <div>
      <h3>${esc(v.title)}</h3>
      ${v.category ? `<p class="meta">${esc(v.category)}</p>` : ''}
    </div>
  </a>`;
}

// Hover preview: play the video muted from 10% in
function wireHoverPreviews(root) {
  root.querySelectorAll('.card').forEach((c) => {
    let vid, timer;
    c.addEventListener('mouseenter', () => {
      timer = setTimeout(() => {
        const thumb = $('.thumb', c);
        vid = document.createElement('video');
        Object.assign(vid, { src: c.dataset.stream, muted: true, playsInline: true, loop: true, preload: 'metadata' });
        vid.addEventListener('loadedmetadata', () => { vid.currentTime = vid.duration * 0.1; vid.play().catch(() => {}); });
        vid.addEventListener('playing', () => vid.classList.add('ready'));
        thumb.appendChild(vid);
      }, 350);
    });
    c.addEventListener('mouseleave', () => {
      clearTimeout(timer);
      if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); vid.remove(); vid = null; }
    });
  });
}

function visibleCategories() {
  const used = new Set(state.usedCategories || []);
  if (state.category) used.add(state.category);
  return state.categories.filter((name) => used.has(name));
}

function rememberWatch(video) {
  try {
    const list = JSON.parse(localStorage.getItem('lnf-continue') || '[]').filter((item) => item.id !== video.id);
    list.unshift({
      id: video.id,
      title: video.title,
      thumbnailUrl: video.thumbnailUrl,
      duration: video.duration,
      category: video.category,
      streamUrl: video.streamUrl,
    });
    localStorage.setItem('lnf-continue', JSON.stringify(list.slice(0, 12)));
  } catch {}
}

function continueWatching(allVideos) {
  try {
    const saved = JSON.parse(localStorage.getItem('lnf-continue') || '[]');
    return saved.map((item) => allVideos.find((video) => video.id === item.id)).filter(Boolean);
  } catch {
    return [];
  }
}

function shelf(title, videos, moreCat) {
  if (!videos.length) return '';
  const more = moreCat != null
    ? `<button type="button" class="shelf-more" data-cat="${esc(moreCat)}">See all</button>`
    : '';
  return `
    <section class="shelf">
      <div class="shelf-head">
        <h2>${esc(title)}</h2>
        ${more}
      </div>
      <div class="shelf-track">${videos.map(card).join('')}</div>
    </section>`;
}

function featuredHero(video) {
  if (!video) return '';
  return `
    <a class="hero" href="/watch/${video.id}" data-stream="${video.streamUrl}">
      <div class="hero-thumb thumb">
        ${video.thumbnailUrl ? `<img src="${video.thumbnailUrl}" alt="">` : ''}
        ${video.duration ? `<span class="dur">${fmtDur(video.duration)}</span>` : ''}
      </div>
      <div class="hero-shade"></div>
      <div class="hero-copy">
        <p class="hero-kicker">Featured tonight</p>
        <h2>${esc(video.title)}</h2>
        <p class="meta">${esc(video.category || 'Other')}${video.duration ? ` · ${fmtDur(video.duration)}` : ''}</p>
      </div>
      <span class="hero-play">▶ Watch now</span>
    </a>`;
}

function curatedHome(allVideos) {
  const featured = allVideos[0];
  const mixed = mixByCategory(allVideos);
  const resume = continueWatching(allVideos);
  const split = Math.min(8, Math.max(1, Math.ceil(mixed.length / 2)));
  return `
    ${featuredHero(featured)}
    ${shelf('Continue watching', resume)}
    <h2 class="section-title">All videos</h2>
    <div class="grid">${mixed.slice(0, split).map(card).join('')}</div>
    <div id="ad-home-native" class="ad-slot home-ad hidden" aria-label="Advertisement"></div>
    <div id="ad-home-smartlink" class="ad-slot home-ad hidden"></div>
    ${mixed.length > split ? `<div class="grid grid-follow">${mixed.slice(split).map(card).join('')}</div>` : ''}`;
}

function mixByCategory(videos) {
  const groups = new Map();
  for (const name of state.categories) groups.set(name, []);
  for (const video of videos) {
    const key = video.category || 'Other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(video);
  }
  const lists = [...groups.values()].filter((list) => list.length);
  const mixed = [];
  let added = true;
  while (added) {
    added = false;
    for (const list of lists) {
      if (!list.length) continue;
      mixed.push(list.shift());
      added = true;
    }
  }
  return mixed;
}

function homeVideos(videos) {
  if (!videos.length) {
    return `<div class="empty"><h2>No videos yet</h2><p>${state.q || state.category ? 'Try a different search or category.' : 'Add videos from the admin page at /admin.'}</p></div>
      <div id="ad-home-native" class="ad-slot home-ad hidden" aria-label="Advertisement"></div>
      <div id="ad-home-smartlink" class="ad-slot home-ad hidden"></div>`;
  }
  const split = Math.min(4, Math.max(1, Math.ceil(videos.length / 2)));
  const first = videos.slice(0, split);
  const rest = videos.slice(split);
  return `
    <div class="grid">${first.map(card).join('')}</div>
    <div id="ad-home-native" class="ad-slot home-ad hidden" aria-label="Advertisement"></div>
    <div id="ad-home-smartlink" class="ad-slot home-ad hidden"></div>
    ${rest.length ? `<div class="grid">${rest.map(card).join('')}</div>` : ''}`;
}

// ---------- views ----------
async function renderHome() {
  const allVideos = await api('/api/videos?sort=newest');
  state.allVideos = allVideos;
  state.usedCategories = state.categories.filter((name) => allVideos.some((video) => video.category === name));
  const curated = !state.category && !state.q && state.sort === 'newest';
  const params = new URLSearchParams({ q: state.q, category: state.category, sort: state.sort });
  let videos = curated ? allVideos : await api('/api/videos?' + params);
  if (!state.category && !state.q) videos = mixByCategory(videos);
  const chips = ['', ...visibleCategories()].map((c) =>
    `<button class="chip ${state.category === c ? 'active' : ''}" data-cat="${esc(c)}">${c || 'All'}</button>`).join('');

  app.innerHTML = `
    <div class="filters">
      ${chips}
      <select id="sort">
        ${[['newest', 'Newest'], ['likes', 'Top rated'], ['longest', 'Longest'], ['oldest', 'Oldest']]
          .map(([v, l]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    ${state.q ? `<p class="meta">Results for “${esc(state.q)}” — ${videos.length} found</p>` : ''}
    ${curated ? (allVideos.length ? curatedHome(allVideos) : homeVideos([])) : homeVideos(videos)}`;

  app.querySelectorAll('.chip').forEach((b) => b.onclick = () => {
    state.category = b.dataset.cat;
    state.q = '';
    $('#search-input').value = '';
    go(state.category ? `/category/${encodeURIComponent(state.category)}` : '/');
  });
  app.querySelectorAll('.shelf-more').forEach((b) => b.onclick = () => {
    state.category = b.dataset.cat || '';
    state.q = '';
    $('#search-input').value = '';
    go(state.category ? `/category/${encodeURIComponent(state.category)}` : '/');
  });
  $('#sort').onchange = (e) => { state.sort = e.target.value; renderHome(); };
  renderCatMenu();
  wireHoverPreviews(app);
  applySiteAds();
}

async function renderWatch(id) {
  let data;
  try { data = await api(`/api/videos/${id}`); }
  catch { app.innerHTML = `<div class="empty"><h2>Video not found</h2><a class="btn ghost" href="/">Back home</a></div>`; return; }
  const { video: v, related } = data;
  rememberWatch(v);
  document.title = `${v.title} – Late Night Fun`;

  app.innerHTML = `
    <div class="watch">
      <section>
        <div class="player">
          <video id="player" src="${v.streamUrl}" controls playsinline preload="metadata" ${v.thumbnailUrl ? `poster="${v.thumbnailUrl}"` : ''}></video>
          <button type="button" class="player-big-play" id="player-big-play" aria-label="Play">▶</button>
          <div id="player-ad-gate" class="player-ad-gate hidden">
            <p class="player-ad-label" id="player-ad-label">Advertisement</p>
            <div id="player-ad-frame" class="player-ad-frame" aria-label="Advertisement"></div>
            <p class="player-ad-wait" id="player-ad-wait"></p>
            <button type="button" class="btn primary hidden" id="player-ad-continue">Continue watching</button>
          </div>
        </div>
        <h1>${esc(v.title)}</h1>
        <div class="actions">
          <span class="meta">${esc(v.category)}</span>
          <div class="group">
            <button class="btn ghost" id="like">👍 <span>${fmtNum(v.likes)}</span></button>
            <button class="btn ghost" id="dislike">👎 <span>${fmtNum(v.dislikes)}</span></button>
            <button class="btn ghost" id="share">Copy link</button>
          </div>
        </div>
        ${v.description || v.tags.length ? `<div class="desc">${esc(v.description)}
          ${v.tags.length ? `<div class="tags">${v.tags.map((t) => `<a class="tag" href="/tag/${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</div>` : ''}</div>` : ''}
      </section>
      <aside class="related"><h2 class="section-title">More like this</h2>${related.map(card).join('') || '<p class="meta">No related videos.</p>'}</aside>
    </div>`;

  // Count a view after 5s of actual playback
  const player = $('#player');
  wirePlayerAds(player);
  let counted = false;
  player.addEventListener('timeupdate', async () => {
    if (!counted && player.currentTime > 5) {
      counted = true;
      await api(`/api/videos/${v.id}/view`, { method: 'POST', headers: trackHeaders() });
    }
  });

  const voted = (() => { try { return JSON.parse(localStorage.getItem('votes') || '{}'); } catch { return {}; } })();
  for (const kind of ['like', 'dislike']) {
    const btn = $('#' + kind);
    if (voted[v.id]) btn.disabled = true;
    btn.onclick = async () => {
      const r = await api(`/api/videos/${v.id}/${kind}`, { method: 'POST' });
      $('#like span').textContent = fmtNum(r.likes);
      $('#dislike span').textContent = fmtNum(r.dislikes);
      voted[v.id] = kind;
      try { localStorage.setItem('votes', JSON.stringify(voted)); } catch {}
      $('#like').disabled = $('#dislike').disabled = true;
    };
  }
  $('#share').onclick = async () => {
    await navigator.clipboard?.writeText(location.href).catch(() => {});
    $('#share').textContent = 'Copied!';
  };
  wireHoverPreviews($('.related'));
  applySiteAds();
}

// ---------- router ----------
async function route() {
  document.title = 'Late Night Fun – Adult videos for 18+';
  window.scrollTo(0, 0);
  if (location.hash.startsWith('#/')) {
    const next = location.hash.slice(1) || '/';
    history.replaceState({}, '', next);
  }
  const path = location.pathname;
  const params = new URLSearchParams(location.search);
  let done;
  if (path.startsWith('/watch/')) done = renderWatch(decodeURIComponent(path.slice(7)));
  else {
    if (path.startsWith('/tag/')) {
      state.q = decodeURIComponent(path.slice(5));
      state.category = '';
      $('#search-input').value = state.q;
    } else if (path.startsWith('/category/')) {
      state.category = decodeURIComponent(path.slice(10));
      state.q = '';
      $('#search-input').value = '';
    } else {
      state.category = '';
      state.q = params.get('q') || '';
      $('#search-input').value = state.q;
    }
    done = renderHome();
  }
  await done;
  trackGenuinePage();
}
let pageTrackTimer = 0;
function trackGenuinePage() {
  clearTimeout(pageTrackTimer);
  pageTrackTimer = setTimeout(() => {
    if (!ageOk() || document.hidden) return;
    track('page');
  }, 4000);
}
window.addEventListener('popstate', route);
document.addEventListener('click', (e) => {
  const link = e.target.closest('a');
  if (!link || link.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const url = new URL(link.href, location.origin);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/admin') || url.pathname.startsWith('/stream') || url.pathname.startsWith('/thumbs')) return;
  if (!/^\/($|watch\/|tag\/|category\/)/.test(url.pathname) && url.pathname !== '/') return;
  e.preventDefault();
  go(url.pathname + url.search);
});

$('#search-form').onsubmit = (e) => {
  e.preventDefault();
  state.q = $('#search-input').value.trim();
  state.category = '';
  if (state.q) track('search', { q: state.q });
  go(state.q ? `/?q=${encodeURIComponent(state.q)}` : '/');
};
$('.topbar .logo').onclick = (e) => {
  e.preventDefault();
  state.q = '';
  state.category = '';
  state.sort = 'newest';
  $('#search-input').value = '';
  closeCatMenu();
  go('/');
};

function closeCatMenu() {
  const menu = $('#cat-menu');
  const btn = $('#cat-menu-btn');
  if (!menu || !btn) return;
  menu.classList.add('hidden');
  menu.classList.remove('open');
  btn.setAttribute('aria-expanded', 'false');
}
function renderCatMenu() {
  const menu = $('#cat-menu');
  if (!menu) return;
  menu.innerHTML = ['', ...visibleCategories()].map((c) =>
    `<button type="button" class="cat-menu-item ${state.category === c ? 'active' : ''}" data-cat="${esc(c)}">${c || 'All'}</button>`).join('');
  menu.querySelectorAll('.cat-menu-item').forEach((btn) => {
    btn.onclick = () => {
      state.category = btn.dataset.cat;
      state.q = '';
      $('#search-input').value = '';
      closeCatMenu();
      go(state.category ? `/category/${encodeURIComponent(state.category)}` : '/');
    };
  });
}
$('#cat-menu-btn').onclick = () => {
  const menu = $('#cat-menu');
  const open = menu.classList.contains('hidden');
  renderCatMenu();
  menu.classList.toggle('hidden', !open);
  menu.classList.toggle('open', open);
  $('#cat-menu-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
};
window.addEventListener('resize', () => { if (window.innerWidth > 600) closeCatMenu(); });

// ---------- boot ----------
(async () => {
  state.categories = await api('/api/categories');
  try {
    const allVideos = await api('/api/videos?sort=newest');
    state.usedCategories = state.categories.filter((name) => allVideos.some((video) => video.category === name));
  } catch {}
  renderCatMenu();
  route();
  startAds();
  setInterval(() => { if (!document.hidden) track('ping'); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) track('ping'); });
})();
