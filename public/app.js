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
function syncWatchLayout() {
  const landscape = window.innerWidth > window.innerHeight && window.innerHeight <= 540;
  document.body.classList.toggle('watch-landscape', landscape);
}
window.addEventListener('resize', syncWatchLayout);
window.addEventListener('orientationchange', syncWatchLayout);
syncWatchLayout();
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
  const airleafPlay = $('#player-airleaf-play');
  const airleafMode = typeof window.airleafWatchAd === 'function';
  let prerollDone = false;
  let showingAd = false;

  const hideGate = () => {
    gate.classList.add('hidden');
    gate.classList.remove('airleaf-lock');
    airleafPlay?.classList.add('hidden');
    cont.classList.add('hidden');
    wait.textContent = '';
    showingAd = false;
  };
  const showAirleafLock = (message = 'Watch a short ad to unlock this video.') => {
    player.pause();
    player.controls = false;
    player.preload = 'auto';
    bigPlay.classList.add('hidden');
    $('#player-controls')?.classList.add('hidden');
    gate.classList.remove('hidden');
    gate.classList.add('airleaf-lock');
    label.textContent = 'Watch ad to continue';
    $('#player-ad-frame').innerHTML = '';
    airleafPlay?.classList.remove('hidden');
    if (airleafPlay) airleafPlay.disabled = false;
    wait.textContent = message;
    cont.classList.add('hidden');
  };
  const showBigPlay = () => {
    if (!showingAd && player.paused) bigPlay.classList.remove('hidden');
  };

  async function runAirleafAd() {
    if (showingAd || prerollDone) return;
    showingAd = true;
    player.pause();
    player.controls = false;
    player.preload = 'auto';
    player.load();
    bigPlay.classList.add('hidden');
    $('#player-controls')?.classList.add('hidden');
    gate.classList.remove('hidden');
    gate.classList.add('airleaf-lock');
    label.textContent = 'Watch ad to continue';
    $('#player-ad-frame').innerHTML = '';
    airleafPlay?.classList.remove('hidden');
    if (airleafPlay) airleafPlay.disabled = true;
    wait.textContent = 'Loading ad… The video will start automatically when it ends.';
    cont.classList.add('hidden');
    const status = await window.airleafWatchAd();
    if (status === 'completed') {
      hideGate();
      prerollDone = true;
      bigPlay.classList.add('hidden');
      $('#player-controls')?.classList.remove('hidden');
      player.play().catch(() => { showBigPlay(); });
      return;
    }
    showingAd = false;
    showAirleafLock(status === 'unavailable'
      ? 'An ad is not available right now. Tap play to try again.'
      : 'Finish the ad to unlock the video. Tap play to try again.');
  }

  async function runPlayAds() {
    if (showingAd || prerollDone) return;
    if (airleafMode) {
      await runAirleafAd();
      return;
    }
    await ensureAdsConfig();
    const codes = playAdCodes();
    if (!codes.length) {
      prerollDone = true;
      bigPlay.classList.add('hidden');
      $('#player-controls')?.classList.remove('hidden');
      player.play().catch(() => {});
      return;
    }
    showingAd = true;
    prerollDone = false;
    player.pause();
    player.controls = false;
    player.preload = 'auto';
    bigPlay.classList.add('hidden');
    $('#player-controls')?.classList.add('hidden');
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
    bigPlay.classList.add('hidden');
    $('#player-controls')?.classList.remove('hidden');
    player.play().catch(() => {});
  }

  bigPlay.onclick = () => { runPlayAds(); };
  if (airleafPlay) airleafPlay.onclick = () => { runAirleafAd(); };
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
    player.controls = false;
    $('#player-controls')?.classList.remove('hidden');
  });
  player.addEventListener('pause', () => {
    if (showingAd || player.ended) return;
    if (prerollDone) {
      player.controls = false;
      bigPlay.classList.add('hidden');
      $('#player-controls')?.classList.remove('hidden');
      return;
    }
    showBigPlay();
  });
  player.addEventListener('ended', () => {
    prerollDone = false;
    hideGate();
    player.controls = false;
    $('#player-controls')?.classList.add('hidden');
    showBigPlay();
  });
  player.addEventListener('playing', () => {
    bigPlay.classList.add('hidden');
    player.controls = false;
    $('#player-controls')?.classList.remove('hidden');
  });
  if (airleafMode) showAirleafLock();
  wirePlayerControls(player);
}

function wirePlayerControls(player) {
  const bar = $('#player-controls');
  const toggle = $('#player-toggle');
  const seek = $('#player-seek');
  const time = $('#player-time');
  const mute = $('#player-mute');
  const full = $('#player-full');
  const loading = $('#player-loading');
  if (!bar || !toggle || !seek || !time || !mute || !full) return;
  const showLoading = () => loading?.classList.remove('hidden');
  const hideLoading = () => loading?.classList.add('hidden');

  const paint = () => {
    const duration = Number.isFinite(player.duration) ? player.duration : 0;
    const current = Number.isFinite(player.currentTime) ? player.currentTime : 0;
    seek.value = duration ? String(Math.round((current / duration) * 1000)) : '0';
    time.textContent = `${fmtDur(current)} / ${fmtDur(duration)}`;
    toggle.classList.toggle('paused', player.paused);
    toggle.setAttribute('aria-label', player.paused ? 'Play' : 'Pause');
    mute.classList.toggle('muted', player.muted || player.volume === 0);
    mute.setAttribute('aria-label', player.muted || player.volume === 0 ? 'Unmute' : 'Mute');
  };

  toggle.onclick = (e) => {
    e.stopPropagation();
    if (player.paused) player.play().catch(() => {});
    else player.pause();
  };
  mute.onclick = (e) => {
    e.stopPropagation();
    player.muted = !player.muted;
    paint();
  };
  full.onclick = async (e) => {
    e.stopPropagation();
    const root = player.closest('.player') || player;
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        screen.orientation?.unlock?.();
        await (document.exitFullscreen?.() || document.webkitExitFullscreen?.());
        return;
      }
      if (root.requestFullscreen) await root.requestFullscreen();
      else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
      else player.webkitEnterFullscreen?.();
      await screen.orientation?.lock?.('landscape').catch(() => {});
    } catch {
      player.webkitEnterFullscreen?.();
    }
  };
  seek.oninput = (e) => {
    e.stopPropagation();
    if (!Number.isFinite(player.duration) || !player.duration) return;
    player.currentTime = (Number(seek.value) / 1000) * player.duration;
    paint();
  };
  seek.onclick = (e) => e.stopPropagation();
  bar.onclick = (e) => e.stopPropagation();
  player.addEventListener('click', () => {
    if ($('#player-ad-gate') && !$('#player-ad-gate').classList.contains('hidden')) return;
    if (bar.classList.contains('hidden')) {
      $('#player-big-play')?.click();
      return;
    }
    if (player.paused) player.play().catch(() => {});
    else player.pause();
  });
  player.addEventListener('contextmenu', (e) => e.preventDefault());
  player.addEventListener('timeupdate', paint);
  player.addEventListener('loadedmetadata', paint);
  player.addEventListener('play', paint);
  player.addEventListener('pause', paint);
  player.addEventListener('waiting', showLoading);
  player.addEventListener('stalled', showLoading);
  player.addEventListener('seeking', showLoading);
  player.addEventListener('playing', hideLoading);
  player.addEventListener('canplay', hideLoading);
  player.addEventListener('seeked', hideLoading);
  player.addEventListener('ended', hideLoading);
  player.addEventListener('error', hideLoading);
  paint();
}

// ---------- cards ----------
function card(v) {
  return `
  <a class="card" href="/watch/${v.id}" data-stream="${v.streamUrl}">
    <div class="thumb">
      ${v.thumbnailUrl ? `<img src="${v.thumbnailUrl}" alt="" loading="lazy">` : ''}
      <button type="button" class="preview-btn" aria-label="Preview"></button>
      ${v.duration ? `<span class="dur">${fmtDur(v.duration)}</span>` : ''}
    </div>
    <div>
      <h3>${esc(v.title)}</h3>
      <p class="meta">${fmtNum(v.views || 0)} views${v.createdAt ? ` · ${ago(v.createdAt)}` : ''}</p>
    </div>
  </a>`;
}

// One muted preview at a time, and only after the preview button is pressed.
let activePreview = null;
function stopPreview() {
  if (!activePreview) return;
  const { card, vid } = activePreview;
  if (vid) {
    vid.pause();
    vid.removeAttribute('src');
    vid.load();
    vid.remove();
  }
  card.classList.remove('previewing');
  card.querySelector('.preview-btn')?.setAttribute('aria-label', 'Preview');
  activePreview = null;
}
function startPreview(card) {
  if (!card?.dataset.stream) return;
  if (activePreview?.card === card && activePreview.vid) return;
  stopPreview();
  const thumb = $('.thumb', card);
  if (!thumb) return;
  const vid = document.createElement('video');
  Object.assign(vid, { src: card.dataset.stream, muted: true, playsInline: true, loop: true, preload: 'auto', controls: false });
  vid.setAttribute('muted', '');
  vid.setAttribute('playsinline', '');
  vid.setAttribute('controlslist', 'nodownload noplaybackrate noremoteplayback');
  vid.setAttribute('disablepictureinpicture', '');
  vid.addEventListener('contextmenu', (e) => e.preventDefault());
  vid.addEventListener('loadeddata', () => { vid.play().catch(() => {}); });
  vid.addEventListener('playing', () => {
    vid.classList.add('ready');
    card.classList.add('previewing');
  });
  thumb.appendChild(vid);
  card.querySelector('.preview-btn')?.setAttribute('aria-label', 'Stop preview');
  activePreview = { card, vid };
  vid.play().catch(() => {});
}
function wireHoverPreviews(root) {
  stopPreview();
  root.querySelectorAll('.preview-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const card = btn.closest('.card');
      if (activePreview?.card === card) stopPreview();
      else startPreview(card);
    });
  });
}

function videoCats(video) {
  const list = Array.isArray(video?.categories) && video.categories.length ? video.categories : [video?.category];
  return list.filter(Boolean);
}
function visibleCategories() {
  const used = new Set(state.usedCategories || []);
  if (state.category) used.add(state.category);
  return state.categories.filter((name) => used.has(name));
}

function seenVideoIds() {
  const ids = new Set();
  try {
    for (const id of JSON.parse(localStorage.getItem('lnf-seen') || '[]')) if (id) ids.add(id);
    for (const item of JSON.parse(localStorage.getItem('lnf-continue') || '[]')) if (item?.id) ids.add(item.id);
  } catch {}
  return ids;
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
    const seen = [video.id, ...seenVideoIds()].filter((id, index, all) => id && all.indexOf(id) === index);
    localStorage.setItem('lnf-seen', JSON.stringify(seen.slice(0, 500)));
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
        <p class="meta">${esc(videoCats(video).join(', ') || 'Other')}${video.duration ? ` · ${fmtDur(video.duration)}` : ''}</p>
      </div>
      <span class="hero-play">▶ Watch now</span>
    </a>`;
}

function curatedHome(allVideos) {
  return homeVideos(mixByCategory(allVideos));
}

function mixByCategory(videos) {
  const groups = new Map();
  for (const name of state.categories) groups.set(name, []);
  for (const video of videos) {
    const key = videoCats(video)[0] || 'Other';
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
    const seenAll = !state.q && !state.category && (state.allVideos || []).length;
    return `<div class="empty"><h2>${seenAll ? 'No new videos' : 'No videos yet'}</h2><p>${seenAll ? 'Videos you already watched are hidden from the home page.' : (state.q || state.category ? 'Try a different search or category.' : 'Add videos from the admin page at /admin.')}</p></div>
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
  state.usedCategories = state.categories.filter((name) => allVideos.some((video) => videoCats(video).includes(name)));
  const curated = !state.category && !state.q && state.sort === 'newest';
  const params = new URLSearchParams({ q: state.q, category: state.category, sort: state.sort });
  let videos = curated ? allVideos : await api('/api/videos?' + params);
  if (!state.category && !state.q) {
    const seen = seenVideoIds();
    videos = videos.filter((video) => !seen.has(video.id));
  }
  if (!state.category && !state.q) videos = mixByCategory(videos);
  const chips = ['', ...visibleCategories()].map((c) =>
    `<button class="chip ${state.category === c ? 'active' : ''}" data-cat="${esc(c)}">${c || 'All'}</button>`).join('');
  const heading = state.q ? `Results for “${esc(state.q)}”` : (state.category || 'Latest videos');

  app.innerHTML = `
    <div class="filters">${chips}</div>
    <div class="list-head">
      <h1>${heading}</h1>
      <select id="sort">
        ${[['newest', 'Newest'], ['likes', 'Top rated'], ['longest', 'Longest'], ['oldest', 'Oldest']]
          .map(([v, l]) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    ${state.q ? `<p class="meta">${videos.length} found</p>` : ''}
    ${curated ? curatedHome(videos) : homeVideos(videos)}`;
  document.querySelectorAll('.site-tab[data-sort]').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.sort === state.sort && !state.q);
  });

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
          <video id="player" src="${v.streamUrl}" playsinline preload="none" controlslist="nodownload noplaybackrate noremoteplayback" disablepictureinpicture disableremoteplayback ${v.thumbnailUrl ? `poster="${v.thumbnailUrl}"` : ''}></video>
          <div class="player-loading hidden" id="player-loading" role="status" aria-label="Video loading"></div>
          <button type="button" class="player-big-play" id="player-big-play" aria-label="Play"></button>
          <div class="player-controls hidden" id="player-controls">
            <button type="button" class="player-toggle paused" id="player-toggle" aria-label="Play"></button>
            <input type="range" id="player-seek" min="0" max="1000" value="0" aria-label="Seek" />
            <span class="player-time" id="player-time">0:00 / 0:00</span>
            <button type="button" class="player-mute" id="player-mute" aria-label="Mute"></button>
            <button type="button" class="player-full" id="player-full" aria-label="Full screen"></button>
          </div>
          <div id="player-ad-gate" class="player-ad-gate hidden">
            <p class="player-ad-label" id="player-ad-label">Advertisement</p>
            <div id="player-ad-frame" class="player-ad-frame" aria-label="Advertisement"></div>
            <button type="button" class="player-airleaf-play hidden" id="player-airleaf-play" aria-label="Watch ad and play video"></button>
            <p class="player-ad-wait" id="player-ad-wait"></p>
            <button type="button" class="btn primary hidden" id="player-ad-continue">Continue watching</button>
          </div>
        </div>
        <h1>${esc(v.title)}</h1>
        <div class="actions">
          <span class="meta">${esc(videoCats(v).join(', '))} · ${fmtNum(v.views || 0)} views${v.createdAt ? ` · ${ago(v.createdAt)}` : ''}</span>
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
  stopPreview();
  if (location.hash.startsWith('#/')) {
    const next = location.hash.slice(1) || '/';
    history.replaceState({}, '', next);
  }
  const path = location.pathname;
  document.body.classList.toggle('watching', path.startsWith('/watch/'));
  syncWatchLayout();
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
  window.scrollTo(0, 0);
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
  if (e.target.closest('.preview-btn')) return;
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
document.addEventListener('click', (e) => {
  const menu = $('#cat-menu');
  if (!menu || menu.classList.contains('hidden')) return;
  if (e.target.closest('#cat-menu, #cat-menu-btn, #tab-categories')) return;
  closeCatMenu();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCatMenu(); });
window.addEventListener('resize', () => { if (window.innerWidth > 700) closeCatMenu(); });
$('#search-toggle').onclick = () => {
  const header = $('.site-header');
  const open = !header.classList.contains('search-open');
  header.classList.toggle('search-open', open);
  $('#search-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) $('#search-input').focus();
};
document.querySelectorAll('.site-tab[data-sort]').forEach((tab) => {
  tab.onclick = () => {
    state.sort = tab.dataset.sort;
    state.q = '';
    state.category = '';
    $('#search-input').value = '';
    go('/');
  };
});
$('#tab-categories').onclick = () => $('#cat-menu-btn').click();

// ---------- boot ----------
(async () => {
  state.categories = await api('/api/categories');
  try {
    const allVideos = await api('/api/videos?sort=newest');
    state.usedCategories = state.categories.filter((name) => allVideos.some((video) => videoCats(video).includes(name)));
  } catch {}
  renderCatMenu();
  route();
  startAds();
  setInterval(() => { if (!document.hidden) track('ping'); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) track('ping'); });
})();
