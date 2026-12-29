const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const fmtBytes = (n) => {
  const value = Number(n) || 0;
  if (value >= 1e9) return (value / 1e9).toFixed(1) + ' GB';
  if (value >= 1e6) return (value / 1e6).toFixed(1) + ' MB';
  if (value >= 1e3) return (value / 1e3).toFixed(1) + ' KB';
  return value + ' B';
};
async function loadStock() {
  const stock = await api('/api/admin/stock');
  const banner = $('#stock-banner');
  if (!banner) return;
  banner.textContent = stock.count
    ? `${stock.count} video${stock.count === 1 ? '' : 's'} saved on this computer (${fmtBytes(stock.bytes)}). Folder: ${stock.folder}. These stay here as stock for when the site goes live. Free space: ${fmtBytes(stock.freeBytes)}.`
    : `No real videos in local stock yet. Uploads are saved on this computer in ${stock.folder} and kept for when the site goes live. Free space: ${fmtBytes(stock.freeBytes)}.`;
}

// ---------- auth ----------
let key = (() => { try { return sessionStorage.getItem('admin-key') || ''; } catch { return ''; } })();
const setKey = (k) => { key = k; try { k ? sessionStorage.setItem('admin-key', k) : sessionStorage.removeItem('admin-key'); } catch {} };

async function api(url, opts = {}) {
  const headers = { 'x-admin-key': key, ...(opts.headers || {}) };
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
  const r = await fetch(url, { ...opts, headers });
  if (r.status === 401) { showLogin(); throw new Error('Not signed in'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}

function showLogin() { $('#login').classList.remove('hidden'); $('#login-pass').focus(); }
$('#login-form').onsubmit = async (e) => {
  e.preventDefault();
  const pass = $('#login-pass').value;
  const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'x-admin-key': pass } });
  if (!r.ok) { $('#login-error').textContent = 'Wrong password'; return; }
  setKey(pass);
  $('#login').classList.add('hidden');
  $('#login-pass').value = ''; $('#login-error').textContent = '';
  boot();
};
$('#logout').onclick = () => { setKey(''); showLogin(); };

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2500);
}

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + name));
  history.replaceState(null, '', '#' + name);
  if (name === 'videos') loadVideos();
  if (name === 'categories') loadCategories();
  if (name === 'traffic') loadTraffic();
  else stopTrafficRefresh();
  if (name === 'ads') loadAds();
  if (name === 'bulk') loadAiStatus().catch(() => {});
  loadStock().catch(() => {});
}
document.querySelectorAll('.tab').forEach((t) => t.onclick = () => showTab(t.dataset.tab));

// ---------- categories (shared) ----------
let categories = [];
const CATEGORY_TAGS = {
  Amateur: ['amateur', 'homemade', 'real'],
  Couples: ['couple', 'couples', 'together'],
  Solo: ['solo', 'alone'],
  Romantic: ['romantic', 'intimate', 'soft'],
  POV: ['pov', 'point of view'],
  Fetish: ['fetish', 'kink'],
  Cosplay: ['cosplay', 'costume', 'roleplay'],
  Lesbian: ['lesbian', 'girl girl'],
  Gay: ['gay', 'male'],
  Trans: ['trans'],
  Compilation: ['compilation', 'mix'],
  GangBang: ['gangbang', 'group'],
  Russian: ['russian'],
  MILF: ['milf'],
  Mature: ['mature'],
  Blonde: ['blonde'],
  Brunette: ['brunette'],
  Redhead: ['redhead'],
  Latina: ['latina'],
  Ebony: ['ebony'],
  Interracial: ['interracial'],
  Threesome: ['threesome'],
  Creampie: ['creampie'],
  'Big Ass': ['big ass', 'booty'],
  Massage: ['massage'],
  Hardcore: ['hardcore'],
  Lingerie: ['lingerie'],
  Outdoor: ['outdoor'],
  Squirt: ['squirt'],
  BBW: ['bbw'],
  Indian: ['indian'],
  Casting: ['casting'],
  'Big tits': ['big tits'],
  'Blow job': ['blowjob'],
  Bathroom: ['bathroom'],
};
function autoTagsFor(category) {
  if (CATEGORY_TAGS[category]) return CATEGORY_TAGS[category].slice();
  const tag = String(category || '').trim().toLowerCase();
  return tag && tag !== 'other' ? [tag] : [];
}
function splitTags(value) {
  return [...new Set(String(value || '').split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))];
}
function applyCategoryTags(input, category) {
  return applyCategoriesTags(input, Array.isArray(category) ? category : [category]);
}
function applyCategoriesTags(input, names) {
  const previous = splitTags(input.dataset.autoTags || '');
  const next = [...new Set((names || []).flatMap((name) => autoTagsFor(name)))];
  const kept = splitTags(input.value).filter((tag) => !previous.includes(tag));
  const merged = [...next];
  for (const tag of kept) if (!merged.includes(tag)) merged.push(tag);
  input.value = merged.join(', ');
  input.dataset.autoTags = next.join(', ');
  return input.value;
}
function videoCats(video) {
  const list = Array.isArray(video?.categories) && video.categories.length ? video.categories : [video?.category];
  return list.filter(Boolean);
}
const TITLE_HINTS = {
  Amateur: ['amateur', 'homemade', 'home made'],
  Couples: ['couple', 'couples'],
  Solo: ['solo', 'masturbat'],
  Romantic: ['romantic'],
  POV: ['pov', 'first person'],
  Fetish: ['fetish'],
  Cosplay: ['cosplay'],
  Lesbian: ['lesbian'],
  Gay: ['gay'],
  Trans: ['trans'],
  Compilation: ['compilation'],
  GangBang: ['gangbang', 'gang bang', 'group sex', 'group intimacy', 'multiple partners', 'mfm'],
  Russian: ['russian'],
  Anal: ['anal'],
  Asian: ['asian'],
  MILF: ['milf'],
  Mature: ['mature'],
  Blonde: ['blonde', 'blond'],
  Brunette: ['brunette'],
  Redhead: ['redhead', 'red haired', 'red-haired'],
  Latina: ['latina', 'latino'],
  Ebony: ['ebony'],
  Interracial: ['interracial'],
  Threesome: ['threesome', '3some'],
  Creampie: ['creampie', 'cream pie'],
  'Big Ass': ['big ass', 'big booty', 'booty'],
  Massage: ['massage'],
  Hardcore: ['hardcore'],
  Lingerie: ['lingerie'],
  Outdoor: ['outdoor', 'pool'],
  Squirt: ['squirt'],
  BBW: ['bbw'],
  Indian: ['indian'],
  Casting: ['casting'],
  'Big tits': ['big tits', 'big breasts', 'big boobs'],
  'Blow job': ['blow job', 'blowjob'],
  Bathroom: ['bathroom'],
};
function titleHasHint(title, hint) {
  const lower = String(title || '').toLowerCase();
  const needle = String(hint || '').toLowerCase().trim();
  if (!needle) return false;
  if (needle.endsWith('masturbat')) return lower.includes('masturbat');
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(lower);
}
function categoriesFromTitle(title) {
  return categories.filter((name) => {
    if (!name || name === 'Other') return false;
    return [name, ...(TITLE_HINTS[name] || [])].some((hint) => titleHasHint(title, hint));
  });
}
function categoriesForTitle(title, chosen) {
  const names = [];
  for (const name of [...categoriesFromTitle(title), ...(chosen || [])]) {
    if (!name || name === 'Other') continue;
    if (!names.includes(name)) names.push(name);
  }
  return names.length ? names : (categories.includes('Other') ? ['Other'] : categories.slice(0, 1));
}
function categoryChecks(selected) {
  const picked = new Set(selected || []);
  return categories.map((name) => `<label class="cat-pick"><input type="checkbox" value="${esc(name)}" ${picked.has(name) ? 'checked' : ''}>${esc(name)}</label>`).join('');
}
function selectedCategories(root) {
  const names = [...(root?.querySelectorAll('input[type="checkbox"]:checked') || [])].map((input) => input.value);
  return names.length ? names : (categories.includes('Other') ? ['Other'] : categories.slice(0, 1));
}
function setCategoryChecks(root, selected) {
  if (!root) return;
  root.innerHTML = categoryChecks(selected);
}
async function refreshCategorySelects() {
  categories = await api('/api/categories');
  const uploadPicked = selectedCategories($('#upload-categories'));
  setCategoryChecks($('#upload-categories'), uploadPicked.length ? uploadPicked : [categories[0]].filter(Boolean));
  const editPicked = selectedCategories($('#edit-categories'));
  if ($('#edit-categories')?.children.length) setCategoryChecks($('#edit-categories'), editPicked);
  const f = $('#video-cat-filter'), fv = f.value;
  f.innerHTML = '<option value="">All categories</option>' + categories.map((c) => `<option>${esc(c)}</option>`).join('');
  f.value = categories.includes(fv) ? fv : '';
  const bulkDefaults = $('#bulk-default-categories');
  if (bulkDefaults) {
    const keepDefault = [...bulkDefaults.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value);
    setCategoryChecks(bulkDefaults, keepDefault.length ? keepDefault : [categories.includes('Other') ? 'Other' : categories[0]].filter(Boolean));
  }
  document.querySelectorAll('.bulk-categories').forEach((box) => {
    const item = bulkQueue.find((entry) => entry.id === box.closest('.bulk-card')?.dataset.id);
    setCategoryChecks(box, item?.categories || selectedCategories(box));
  });
  if (form?.tags && !form.tags.value.trim()) applyCategoriesTags(form.tags, selectedCategories($('#upload-categories')));
}

$('#add-cat-upload').onclick = async () => {
  const input = $('#new-cat-name');
  const name = input.value.trim();
  $('#upload-cat-error').textContent = '';
  if (!name) { $('#upload-cat-error').textContent = 'Enter a category name.'; return; }
  try {
    const created = await api('/api/admin/categories', { method: 'POST', json: { name } });
    await refreshCategorySelects();
    const picked = [...new Set([...selectedCategories($('#upload-categories')), created.name])];
    setCategoryChecks($('#upload-categories'), picked);
    applyCategoriesTags(form.tags, picked);
    input.value = '';
    toast(`Added “${created.name}”`);
  } catch (err) { $('#upload-cat-error').textContent = err.message; }
};
$('#new-cat-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#add-cat-upload').click(); }
});

// ---------- upload ----------
const form = $('#upload-form');
const videoInput = $('#video-input');
const preview = $('#preview');
const drop = $('#drop');
let meta = { duration: 0, thumbBlob: null, thumbs: [], selected: 0 };

function waitFor(el, event) {
  return new Promise((resolve, reject) => {
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error('Could not read frames from this video.')); };
    const cleanup = () => { el.removeEventListener(event, ok); el.removeEventListener('error', bad); };
    el.addEventListener(event, ok, { once: true });
    el.addEventListener('error', bad, { once: true });
  });
}
function frameBlob(video) {
  const c = document.createElement('canvas');
  const w = Math.min(video.videoWidth, 640) || 640;
  c.width = w;
  c.height = Math.round(w * (video.videoHeight / video.videoWidth)) || 360;
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.82));
}
async function captureAt(video, time) {
  if (Math.abs(video.currentTime - time) > 0.04) {
    video.currentTime = time;
    await waitFor(video, 'seeked');
  }
  return frameBlob(video);
}
async function captureFive(video) {
  if (video.readyState < 1) await waitFor(video, 'loadedmetadata');
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
  const frames = [];
  for (const point of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const time = Math.min(Math.max(duration * point, 0.05), Math.max(duration - 0.05, 0));
    const blob = await captureAt(video, time);
    if (blob) frames.push({ blob, url: URL.createObjectURL(blob) });
  }
  return frames;
}
function randomTimes(duration, count) {
  const times = [];
  let guard = 0;
  while (times.length < count && guard++ < 50) {
    const time = Math.min(Math.max(duration * (0.06 + Math.random() * 0.88), 0.05), Math.max(duration - 0.05, 0));
    if (times.every((other) => Math.abs(other - time) > Math.max(duration * 0.05, 0.12))) times.push(time);
  }
  while (times.length < count) {
    times.push(Math.min(Math.max(duration * ((times.length + 1) / (count + 1)), 0.05), Math.max(duration - 0.05, 0)));
  }
  return times;
}
function loadThumbImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not combine thumbnail frames')); };
    img.src = url;
  });
}
function drawCover(ctx, img, x, y, w, h) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}
async function combineThree(blobs) {
  const images = await Promise.all(blobs.map(loadThumbImage));
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, 640, 360);
  const gap = 4;
  const leftW = Math.round(640 * 0.58);
  drawCover(ctx, images[0], 0, 0, leftW, 360);
  const rightX = leftW + gap;
  const rightW = 640 - rightX;
  const topH = Math.round((360 - gap) / 2);
  drawCover(ctx, images[1], rightX, 0, rightW, topH);
  drawCover(ctx, images[2], rightX, topH + gap, rightW, 360 - topH - gap);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84));
}
function pickThree(pool) {
  const copy = pool.slice();
  const picked = [];
  while (picked.length < 3 && copy.length) {
    picked.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }
  while (picked.length < 3 && pool.length) picked.push(pool[picked.length % pool.length]);
  return picked;
}
async function captureThumbnails(video) {
  const frames = await captureFive(video);
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
  const pool = [];
  for (const time of randomTimes(duration, 9)) {
    const blob = await captureAt(video, time);
    if (blob) pool.push(blob);
  }
  const source = pool.length >= 3 ? pool : frames.map((frame) => frame.blob);
  for (let i = 0; i < 3; i++) {
    const blob = await combineThree(pickThree(source));
    if (blob) frames.push({ blob, url: URL.createObjectURL(blob), combined: true });
  }
  return frames;
}
function thumbChoicesHtml(frames, selected) {
  if (!frames.length) return '<p class="meta">Reading video…</p>';
  const button = (frame, i) =>
    `<button type="button" class="thumb-choice ${i === selected ? 'active' : ''}" data-act="thumb" data-i="${i}"><img src="${frame.url}" alt="${frame.combined ? 'Combined thumbnail' : 'Thumbnail'} ${i + 1}"></button>`;
  const singles = frames.slice(0, 5);
  const combined = frames.slice(5);
  return `<div class="thumb-block">
    <div class="thumb-choices">${singles.map((frame, i) => button(frame, i)).join('')}</div>
    ${combined.length ? `<p class="meta">Combined thumbnails</p><div class="thumb-choices thumb-combined">${combined.map((frame, i) => button(frame, i + 5)).join('')}</div>` : ''}
  </div>`;
}
function renderThumbChoices(el, frames, selected, onPick) {
  el.innerHTML = thumbChoicesHtml(frames, selected);
  el.onclick = (e) => {
    const btn = e.target.closest('.thumb-choice');
    if (!btn) return;
    onPick(Number(btn.dataset.i));
  };
}

function resetUpload() {
  meta.thumbs.forEach((t) => URL.revokeObjectURL(t.url));
  meta = { duration: 0, thumbBlob: null, thumbs: [], selected: 0 };
  videoInput.value = '';
  preview.pause(); preview.removeAttribute('src'); preview.load();
  preview.classList.add('hidden');
  $('#drop-text').classList.remove('hidden');
  $('#thumb-preview-wrap').classList.add('hidden');
  $('#thumb-choices-wrap').classList.add('hidden');
  $('#thumb-choices').innerHTML = '';
  $('#progress').classList.add('hidden');
  $('#progress-bar').style.width = '0';
  $('#upload-error').textContent = '';
}
form.addEventListener('reset', () => setTimeout(resetUpload));

async function analyse(file) {
  meta.thumbs.forEach((t) => URL.revokeObjectURL(t.url));
  meta = { duration: 0, thumbBlob: null, thumbs: [], selected: 0 };
  $('#upload-ok').textContent = '';
  $('#upload-error').textContent = '';
  preview.src = URL.createObjectURL(file);
  preview.classList.remove('hidden');
  $('#drop-text').classList.add('hidden');
  if (!form.title.value) form.title.value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const titleCats = categoriesForTitle(form.title.value, []);
  if (titleCats.length && titleCats[0] !== 'Other') {
    setCategoryChecks($('#upload-categories'), titleCats);
    applyCategoriesTags(form.tags, titleCats);
  }
  try {
    meta.thumbs = await captureThumbnails(preview);
    meta.duration = preview.duration || 0;
    if (!meta.thumbs.length) throw new Error('Could not generate thumbnails from this video.');
    meta.selected = 0;
    meta.thumbBlob = meta.thumbs[0].blob;
    $('#thumb-choices-wrap').classList.remove('hidden');
    const pickUploadThumb = (i) => {
      meta.selected = i;
      meta.thumbBlob = meta.thumbs[i].blob;
      form.thumbnail.value = '';
      renderThumbChoices($('#thumb-choices'), meta.thumbs, i, pickUploadThumb);
      showThumb(meta.thumbs[i].url);
    };
    renderThumbChoices($('#thumb-choices'), meta.thumbs, 0, pickUploadThumb);
    if (!form.thumbnail.files.length) showThumb(meta.thumbs[0].url);
    const ai = await api('/api/admin/ai');
    if (ai.enabled && ai.hasKey) {
      $('#upload-ok').textContent = 'Writing a short description and tags…';
      const details = await describeVideo(file, meta.thumbs.filter((frame) => !frame.combined), form.title.value);
      form.description.value = details.description;
      form.tags.value = details.tags.join(', ');
      form.tags.dataset.autoTags = '';
      const picked = categoriesForTitle(form.title.value, details.categories || []);
      if (picked.length) setCategoryChecks($('#upload-categories'), picked);
      applyCategoriesTags(form.tags, selectedCategories($('#upload-categories')));
      $('#upload-ok').textContent = 'Description, tags, and categories filled from this video. Check them, then upload.';
    } else {
      $('#upload-ok').textContent = ai.enabled ? 'Thumbnails ready. Add details, then upload.' : 'AI API is stopped. Thumbnails are ready. Add details, then upload.';
    }
  } catch (err) {
    const titleCats = categoriesForTitle(form.title.value, selectedCategories($('#upload-categories')));
    if (titleCats.length) {
      setCategoryChecks($('#upload-categories'), titleCats);
      applyCategoriesTags(form.tags, titleCats);
    }
    $('#upload-error').textContent = err.message;
  }
}
function showThumb(url) { $('#thumb-preview').src = url; $('#thumb-preview-wrap').classList.remove('hidden'); }
form.thumbnail.onchange = () => {
  const f = form.thumbnail.files[0];
  if (f) {
    document.querySelectorAll('#thumb-choices .thumb-choice').forEach((b) => b.classList.remove('active'));
    showThumb(URL.createObjectURL(f));
  } else if (meta.thumbBlob) showThumb(meta.thumbs[meta.selected]?.url);
};

$('#upload-categories').addEventListener('change', () => applyCategoriesTags(form.tags, selectedCategories($('#upload-categories'))));
form.title.addEventListener('change', () => {
  const picked = categoriesForTitle(form.title.value, selectedCategories($('#upload-categories')));
  if (picked.length === 1 && picked[0] === 'Other') return;
  setCategoryChecks($('#upload-categories'), picked);
  applyCategoriesTags(form.tags, picked);
});
videoInput.onchange = () => videoInput.files[0] && analyse(videoInput.files[0]);
drop.addEventListener('click', (e) => { if (e.target === preview) e.preventDefault(); });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f && f.type.startsWith('video/')) { const dt = new DataTransfer(); dt.items.add(f); videoInput.files = dt.files; analyse(f); }
});

form.onsubmit = (e) => {
  e.preventDefault();
  const file = videoInput.files[0];
  $('#upload-error').textContent = ''; $('#upload-ok').textContent = '';
  if (!file) { $('#upload-error').textContent = 'Choose a video first.'; return; }

  const fd = new FormData();
  fd.set('video', file);
  for (const n of ['title', 'description', 'tags']) fd.set(n, form[n].value);
  fd.set('categories', selectedCategories($('#upload-categories')).join(','));
  fd.set('duration', meta.duration || 0);
  if (form.thumbnail.files[0]) fd.set('thumbnail', form.thumbnail.files[0]);
  else if (meta.thumbBlob) fd.set('thumbnail', meta.thumbBlob, 'thumb.jpg');

  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/videos');
  xhr.setRequestHeader('x-admin-key', key);
  $('#progress').classList.remove('hidden');
  $('#submit-upload').disabled = true;
  xhr.upload.onprogress = (ev) => {
    if (!ev.lengthComputable) return;
    const p = Math.round(ev.loaded / ev.total * 100);
    $('#progress-bar').style.width = p + '%';
    $('#progress-text').textContent = p < 100 ? `${p}%` : 'Processing…';
  };
  xhr.onload = () => {
    $('#submit-upload').disabled = false;
    if (xhr.status === 401) { $('#progress').classList.add('hidden'); return showLogin(); }
    if (xhr.status === 201) {
      const v = JSON.parse(xhr.responseText);
      const cat = selectedCategories($('#upload-categories'));
      form.reset();
      setTimeout(() => {
        setCategoryChecks($('#upload-categories'), cat);
        $('#upload-ok').innerHTML = `Uploaded “${esc(v.title)}”. <a href="/watch/${v.id}" target="_blank">View on site ↗</a>`;
      });
      toast('Video uploaded');
      loadStock().catch(() => {});
      openThumbEditor(v);
    } else {
      $('#upload-error').textContent = (JSON.parse(xhr.responseText || '{}').error) || 'Upload failed';
    }
  };
  xhr.onerror = () => { $('#submit-upload').disabled = false; $('#upload-error').textContent = 'Network error'; };
  xhr.send(fd);
};

// ---------- videos ----------
let videos = [];
async function loadVideos() {
  videos = await api('/api/videos?sort=newest');
  renderVideos();
}
function renderVideos() {
  const q = $('#video-search').value.trim().toLowerCase();
  const cat = $('#video-cat-filter').value;
  const list = videos.filter((v) =>
    (!cat || videoCats(v).includes(cat)) &&
    (!q || v.title.toLowerCase().includes(q) || v.tags.some((t) => t.includes(q))));
  $('#video-count').textContent = `${list.length} of ${videos.length} videos`;
  $('#video-rows').innerHTML = list.map((v) => `
    <tr data-id="${v.id}">
      <td>${v.thumbnailUrl ? `<img class="mini" src="${v.thumbnailUrl}" alt="">` : '<div class="mini"></div>'}</td>
      <td class="title">${esc(v.title)}${v.tags.length ? `<div class="meta">${v.tags.map((t) => '#' + esc(t)).join(' ')}</div>` : ''}</td>
      <td>${esc(videoCats(v).join(', '))}</td>
      <td>${fmtNum(v.views)}</td>
      <td class="meta">${fmtDate(v.createdAt)}</td>
      <td><div class="row-actions">
        <a class="btn ghost sm" href="/watch/${v.id}" target="_blank">View</a>
        <button class="btn ghost sm" data-act="edit">Edit</button>
        <button class="btn ghost sm" data-act="thumb">Thumbnail</button>
        <button class="btn danger sm" data-act="delete">Delete</button>
      </div></td>
    </tr>`).join('') || `<tr><td colspan="6" class="meta" style="text-align:center;padding:40px">No videos.</td></tr>`;
}
$('#video-search').oninput = renderVideos;
$('#video-cat-filter').onchange = renderVideos;

$('#video-rows').onclick = async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('tr').dataset.id;
  const v = videos.find((x) => x.id === id);
  if (btn.dataset.act === 'delete') {
    if (!confirm(`Delete “${v.title}” permanently? The video file is removed and this can't be undone.`)) return;
    await api(`/api/videos/${id}`, { method: 'DELETE' });
    toast('Video deleted');
    loadVideos();
    loadStock().catch(() => {});
  } else if (btn.dataset.act === 'thumb') {
    openThumbEditor(v);
  } else {
    openEdit(v);
  }
};

const editDlg = $('#edit-dialog');
const editForm = $('#edit-form');
let editing = null;
function openEdit(v) {
  editing = v;
  editForm.title.value = v.title;
  editForm.description.value = v.description || '';
  setCategoryChecks($('#edit-categories'), videoCats(v));
  editForm.tags.value = v.tags.join(', ');
  editForm.tags.dataset.autoTags = [...new Set(videoCats(v).flatMap((name) => autoTagsFor(name)))].filter((tag) => v.tags.includes(tag)).join(', ');
  $('#edit-error').textContent = '';
  editDlg.showModal();
}
$('#edit-categories').addEventListener('change', () => applyCategoriesTags(editForm.tags, selectedCategories($('#edit-categories'))));
editForm.title.addEventListener('change', () => {
  const picked = categoriesForTitle(editForm.title.value, selectedCategories($('#edit-categories')));
  if (picked.length === 1 && picked[0] === 'Other') return;
  setCategoryChecks($('#edit-categories'), picked);
  applyCategoriesTags(editForm.tags, picked);
});
$('#edit-cancel').onclick = () => editDlg.close();
editForm.onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api(`/api/videos/${editing.id}`, { method: 'PATCH', json: {
      title: editForm.title.value, description: editForm.description.value,
      categories: selectedCategories($('#edit-categories')), tags: editForm.tags.value,
    } });
    editDlg.close();
    toast('Saved');
    loadVideos();
  } catch (err) { $('#edit-error').textContent = err.message; }
};

const thumbDlg = $('#thumb-dialog');
const thumbSource = $('#thumb-source');
let thumbEditing = null;
let editThumbs = [];
let editThumbBlob = null;
function clearEditThumbs() {
  editThumbs.forEach((t) => URL.revokeObjectURL(t.url));
  editThumbs = [];
  editThumbBlob = null;
  $('#edit-thumb-choices').innerHTML = '';
  $('#thumb-custom').value = '';
}
async function openThumbEditor(v) {
  thumbEditing = v;
  clearEditThumbs();
  $('#thumb-dialog-title').textContent = v.title;
  $('#thumb-error').textContent = '';
  $('#thumb-current').src = v.thumbnailUrl || '';
  thumbDlg.showModal();
  if (!v.streamUrl) {
    $('#thumb-error').textContent = 'This video file is missing, so only a custom image can be uploaded.';
    return;
  }
  try {
    thumbSource.src = v.streamUrl;
    editThumbs = await captureThumbnails(thumbSource);
    if (!editThumbs.length) throw new Error('Could not generate thumbnails from this video.');
    editThumbBlob = editThumbs[0].blob;
    const pickEditThumb = (i) => {
      editThumbBlob = editThumbs[i].blob;
      $('#thumb-custom').value = '';
      $('#thumb-current').src = editThumbs[i].url;
      renderThumbChoices($('#edit-thumb-choices'), editThumbs, i, pickEditThumb);
    };
    renderThumbChoices($('#edit-thumb-choices'), editThumbs, 0, pickEditThumb);
  } catch (err) {
    $('#thumb-error').textContent = err.message + ' You can still upload a custom image.';
  }
}
$('#thumb-cancel').onclick = () => { thumbDlg.close(); clearEditThumbs(); };
$('#thumb-custom').onchange = () => {
  const f = $('#thumb-custom').files[0];
  if (!f) return;
  editThumbBlob = f;
  document.querySelectorAll('#edit-thumb-choices .thumb-choice').forEach((b) => b.classList.remove('active'));
  $('#thumb-current').src = URL.createObjectURL(f);
};
$('#thumb-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!thumbEditing) return;
  if (!editThumbBlob) { $('#thumb-error').textContent = 'Choose a thumbnail first.'; return; }
  const fd = new FormData();
  fd.set('thumbnail', editThumbBlob, editThumbBlob.name || 'thumb.jpg');
  try {
    const r = await fetch(`/api/admin/videos/${thumbEditing.id}/thumbnail`, {
      method: 'POST',
      headers: { 'x-admin-key': key },
      body: fd,
    });
    if (r.status === 401) { thumbDlg.close(); return showLogin(); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Could not save thumbnail');
    thumbDlg.close();
    clearEditThumbs();
    toast('Thumbnail updated');
    if (!$('#tab-videos').classList.contains('hidden')) loadVideos();
  } catch (err) { $('#thumb-error').textContent = err.message; }
};

// ---------- categories tab ----------
async function loadCategories() {
  const cats = await api('/api/admin/categories');
  $('#cat-list').innerHTML = cats.map((c, i) => `
    <li data-name="${esc(c.name)}">
      <div class="move">
        <button data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">▲</button>
        <button data-act="down" ${i === cats.length - 1 ? 'disabled' : ''} aria-label="Move down">▼</button>
      </div>
      <span class="name">${esc(c.name)}</span>
      <span class="count">${c.count} video${c.count === 1 ? '' : 's'}</span>
      ${c.locked ? '<span class="meta">default</span>' : `
        <button class="btn ghost sm" data-act="rename">Rename</button>
        <button class="btn danger sm" data-act="delete">Delete</button>`}
    </li>`).join('');
}

$('#cat-form').onsubmit = async (e) => {
  e.preventDefault();
  $('#cat-error').textContent = '';
  try {
    const { name } = await api('/api/admin/categories', { method: 'POST', json: { name: $('#cat-name').value } });
    $('#cat-name').value = '';
    toast(`Added “${name}”`);
    await Promise.all([loadCategories(), refreshCategorySelects()]);
  } catch (err) { $('#cat-error').textContent = err.message; }
};

$('#cat-list').onclick = async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const li = btn.closest('li');
  const name = li.dataset.name;
  const act = btn.dataset.act;
  try {
    if (act === 'up' || act === 'down') {
      const order = [...document.querySelectorAll('#cat-list li')].map((x) => x.dataset.name);
      const i = order.indexOf(name), j = act === 'up' ? i - 1 : i + 1;
      [order[i], order[j]] = [order[j], order[i]];
      await api('/api/admin/categories/reorder', { method: 'POST', json: { order } });
    } else if (act === 'rename') {
      const next = prompt('Rename category', name);
      if (!next || next.trim() === name) return;
      await api(`/api/admin/categories/${encodeURIComponent(name)}`, { method: 'PATCH', json: { name: next } });
      toast('Renamed');
    } else if (act === 'delete') {
      if (!confirm(`Delete category “${name}”? Its videos will move to “Other”.`)) return;
      const r = await api(`/api/admin/categories/${encodeURIComponent(name)}`, { method: 'DELETE' });
      toast(`Deleted${r.moved ? ` — ${r.moved} video(s) moved to Other` : ''}`);
    }
    await Promise.all([loadCategories(), refreshCategorySelects()]);
  } catch (err) { toast(err.message); }
};

// ---------- traffic ----------
let trafficRange = '7d';
let trafficTimer = 0;
const fmtDur = (s) => {
  s = Math.round(s || 0);
  const m = Math.floor(s / 60), sec = s % 60;
  return m ? `${m}m ${sec}s` : `${sec}s`;
};
const ago = (t) => {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return fmtDate(t);
};

function stopTrafficRefresh() {
  clearInterval(trafficTimer);
  trafficTimer = 0;
}

function renderStatList(el, rows, labelKey = 'name', countKey = 'count') {
  if (!rows.length) { el.innerHTML = '<p class="empty-stat">No data yet.</p>'; return; }
  const max = Math.max(...rows.map((r) => r[countKey] || 0), 1);
  el.innerHTML = rows.map((r) => `
    <div class="stat-row">
      <span class="name">${esc(r[labelKey])}</span>
      <span class="count">${fmtNum(r[countKey])}</span>
      <div class="stat-bar"><i style="width:${Math.round((r[countKey] / max) * 100)}%"></i></div>
    </div>`).join('');
}

function drawChart(series) {
  const canvas = $('#traffic-chart');
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth || 800;
  const height = 220;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!series.length) {
    ctx.fillStyle = '#9a93a5';
    ctx.fillText('No traffic in this period yet.', 12, 28);
    return;
  }
  const pad = { l: 36, r: 12, t: 16, b: 28 };
  const max = Math.max(...series.map((r) => Math.max(r.pageviews, r.visitors)), 1);
  const x = (i) => pad.l + (i * (width - pad.l - pad.r)) / Math.max(series.length - 1, 1);
  const y = (v) => pad.t + (1 - v / max) * (height - pad.t - pad.b);
  ctx.strokeStyle = '#2e2a35';
  ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, height - pad.b); ctx.lineTo(width - pad.r, height - pad.b); ctx.stroke();
  const plot = (key, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    series.forEach((r, i) => { const px = x(i), py = y(r[key]); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke();
  };
  plot('pageviews', '#e0457b');
  plot('visitors', '#7ddea8');
  series.forEach((r, i) => {
    ctx.fillStyle = '#e0457b';
    ctx.beginPath(); ctx.arc(x(i), y(r.pageviews), 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7ddea8';
    ctx.beginPath(); ctx.arc(x(i), y(r.visitors), 3, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = '#9a93a5'; ctx.font = '11px sans-serif';
  ctx.fillText(series[0].t, pad.l, height - 8);
  ctx.fillText(series[series.length - 1].t, Math.max(pad.l, width - 140), height - 8);
  ctx.fillStyle = '#e0457b'; ctx.fillText('Page views', pad.l, 12);
  ctx.fillStyle = '#7ddea8'; ctx.fillText('Visitors', pad.l + 78, 12);
}

async function loadTraffic() {
  const data = await api('/api/admin/analytics?range=' + encodeURIComponent(trafficRange));
  $('#traffic-live').textContent = `Live now: ${data.live.visitors}`;
  const t = data.totals;
  $('#traffic-kpis').innerHTML = [
    ['Page views', fmtNum(t.pageviews)],
    ['Visitors', fmtNum(t.visitors)],
    ['Sessions', fmtNum(t.sessions)],
    ['New visitors', fmtNum(t.newVisitors)],
    ['Returning', fmtNum(t.returningVisitors)],
    ['Bounce rate', t.bounceRate + '%'],
    ['Avg. time', fmtDur(t.avgDuration)],
    ['Video plays', fmtNum(t.videoPlays)],
    ['Searches', fmtNum(t.searches)],
  ].map(([label, value]) => `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div></div>`).join('');
  $('#chart-label').textContent = trafficRange === 'today' || trafficRange === 'yesterday' ? 'Hourly' : 'Daily';
  drawChart(data.series);
  const maxHour = Math.max(...data.hours, 1);
  $('#hour-bars').innerHTML = data.hours.map((n, h) =>
    `<div class="bar" title="${h}:00 — ${n} views" style="height:${Math.max(2, Math.round((n / maxHour) * 100))}%"><span>${h}</span></div>`).join('');
  renderStatList($('#top-pages'), data.pages.map((p) => ({ name: p.path + ` · ${p.visitors} visitors`, count: p.views })));
  renderStatList($('#top-videos'), data.videos.map((v) => ({ name: v.title, count: v.plays })));
  renderStatList($('#top-sources'), data.sources);
  renderStatList($('#top-searches'), data.searches);
  renderStatList($('#top-devices'), data.devices);
  renderStatList($('#top-browsers'), data.browsers);
  renderStatList($('#top-systems'), data.systems);
  renderStatList($('#top-timezones'), data.timezones);
  renderStatList($('#top-languages'), data.languages);
  renderStatList($('#live-pages'), data.live.pages);
  $('#recent-rows').innerHTML = data.recent.map((e) => `
    <tr>
      <td class="meta">${ago(e.t)}</td>
      <td>${esc(e.type)}</td>
      <td>${esc(e.path)}</td>
      <td>${esc(e.src)}</td>
      <td>${esc(e.device)}</td>
      <td class="meta">${esc(e.tz)}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="meta" style="text-align:center;padding:24px">No activity yet.</td></tr>';
  if (!trafficTimer) trafficTimer = setInterval(() => { if (!$('#tab-traffic').classList.contains('hidden')) loadTraffic().catch(() => {}); }, 15000);
}

$('#range-chips').onclick = (e) => {
  const btn = e.target.closest('button[data-range]');
  if (!btn) return;
  trafficRange = btn.dataset.range;
  document.querySelectorAll('#range-chips .chip').forEach((c) => c.classList.toggle('active', c === btn));
  loadTraffic();
};
$('#traffic-refresh').onclick = () => loadTraffic();
$('#traffic-export').onclick = async () => {
  const r = await fetch('/api/admin/analytics.csv?range=' + encodeURIComponent(trafficRange), { headers: { 'x-admin-key': key } });
  if (r.status === 401) return showLogin();
  const blob = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `traffic-${trafficRange}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
};

// ---------- ads ----------
async function loadAds() {
  const ads = await api('/api/admin/ads');
  const form = $('#ads-form');
  $('#ads-enabled').checked = Boolean(ads.enabled);
  for (const name of ['adsTxt', 'popunder', 'socialBar', 'headerBanner', 'homeNative', 'playerBanner', 'footerBanner', 'smartlink', 'playAd1', 'playAd2', 'pauseAd']) {
    form[name].value = ads[name] || '';
  }
  $('#ads-error').textContent = '';
  $('#ads-ok').textContent = '';
}
$('#ads-form').onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  $('#ads-error').textContent = '';
  $('#ads-ok').textContent = '';
  try {
    await api('/api/admin/ads', { method: 'PUT', json: {
      enabled: $('#ads-enabled').checked,
      adsTxt: form.adsTxt.value,
      popunder: form.popunder.value,
      socialBar: form.socialBar.value,
      headerBanner: form.headerBanner.value,
      homeNative: form.homeNative.value,
      playerBanner: form.playerBanner.value,
      footerBanner: form.footerBanner.value,
      smartlink: form.smartlink.value,
      playAd1: form.playAd1.value,
      playAd2: form.playAd2.value,
      pauseAd: form.pauseAd.value,
    } });
    $('#ads-ok').textContent = 'Ads saved. Open the website to check the placements.';
    toast('Ads saved');
  } catch (err) { $('#ads-error').textContent = err.message; }
};

// ---------- bulk upload agent ----------
const BULK_STOP = new Set(['the', 'and', 'for', 'with', 'video', 'mp4', 'webm', 'mov', 'mkv', 'm4v', 'hd', '4k', '1080p', '720p', 'part', 'final', 'new', 'full', 'scene', 'clip']);
let bulkQueue = [];
let bulkBusy = false;

function titleCase(text) {
  return text.replace(/\b[a-z0-9]+\b/gi, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read a video frame'));
    reader.readAsDataURL(blob);
  });
}
async function describeVideo(file, thumbs, title) {
  const singles = thumbs.filter((frame) => !frame.combined);
  const source = singles.length ? singles : thumbs;
  const picks = [source[0], source[Math.floor(source.length / 2)], source[source.length - 1]].filter(Boolean);
  const frames = [];
  for (const pick of picks) frames.push(await blobToDataUrl(pick.blob));
  return api('/api/admin/describe', { method: 'POST', json: { filename: file.name, title: title || file.name, frames } });
}
let aiEnabled = true;
async function loadAiStatus() {
  const cfg = await api('/api/admin/ai');
  aiEnabled = cfg.enabled !== false;
  $('#ai-provider').value = cfg.provider;
  $('#ai-stop').disabled = !aiEnabled;
  $('#ai-enable').disabled = aiEnabled;
  if (!cfg.hasKey) $('#ai-status').textContent = 'Save an OpenAI or Gemini API key so the agent can watch the videos.';
  else if (!aiEnabled) $('#ai-status').textContent = 'AI API is stopped. Enable it when you want the agent to fill details.';
  else $('#ai-status').textContent = `AI key saved for ${cfg.provider === 'gemini' ? 'Gemini' : 'OpenAI'}. The agent writes a short description and tags.`;
}
async function setAiEnabled(enabled) {
  await api('/api/admin/ai/enabled', { method: 'PUT', json: { enabled } });
  await loadAiStatus();
  toast(enabled ? 'AI API enabled' : 'AI API stopped');
}
$('#ai-stop').onclick = () => setAiEnabled(false).catch((err) => { $('#ai-status').textContent = err.message; });
$('#ai-enable').onclick = () => setAiEnabled(true).catch((err) => { $('#ai-status').textContent = err.message; });
$('#ai-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('/api/admin/ai', { method: 'PUT', json: { provider: $('#ai-provider').value, apiKey: $('#ai-key').value } });
    $('#ai-key').value = '';
    await loadAiStatus();
    toast('AI key saved');
  } catch (err) { $('#ai-status').textContent = err.message; }
};

function suggestFromFile(file) {
  const cleaned = file.name.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  const lower = cleaned.toLowerCase();
  const words = [...new Set(lower.split(' ')
    .map((word) => word.replace(/[^a-z0-9]/g, ''))
    .filter((word) => word.length > 2 && !BULK_STOP.has(word) && !/^\d+$/.test(word)))];
  const matched = categoriesFromTitle(cleaned);
  const fallback = selectedCategories($('#bulk-default-categories'));
  const picked = matched.length ? matched : fallback;
  const category = picked[0];
  const tags = [...new Set(picked.flatMap((name) => autoTagsFor(name)))];
  for (const word of words.filter((word) => !picked.some((name) => name.toLowerCase() === word))) {
    if (!tags.includes(word) && tags.length < 8) tags.push(word);
  }
  const title = titleCase(cleaned).slice(0, 150) || file.name;
  const description = words.length
    ? `${title}.${matched ? ` A ${matched} video.` : ''}`.slice(0, 500)
    : '';
  return { title, description, category, categories: picked, tags: tags.join(', '), autoTags: tags.slice(), useful: words.length > 0 };
}
function canUploadItem(item) {
  return (item.status === 'ready' || item.status === 'error') && item.title;
}
function bulkStatus() {
  const ready = bulkQueue.filter(canUploadItem).length;
  $('#bulk-status').textContent = bulkQueue.length ? `${ready} ready · ${bulkQueue.length} waiting` : '';
  $('#bulk-upload').disabled = bulkBusy || !bulkQueue.some(canUploadItem);
}
function dropBulkItem(item) {
  item.thumbs.forEach((frame) => URL.revokeObjectURL(frame.url));
  bulkQueue = bulkQueue.filter((entry) => entry.id !== item.id);
}
function renderBulk() {
  $('#bulk-list').innerHTML = bulkQueue.map((item) => `
    <article class="bulk-card ${item.status}" data-id="${item.id}">
      <div>
        ${thumbChoicesHtml(item.thumbs, item.selected)}
        <p class="meta">${esc(item.status === 'error' ? item.error : item.status)}${item.useful ? '' : ' · add details so they match this video'}</p>
        <div class="progress bulk-card-progress ${item.status === 'uploading' ? '' : 'hidden'}">
          <div class="bulk-card-bar" style="width:${item.progress || 0}%"></div>
          <span>${`${item.progress || 0}%`}</span>
        </div>
      </div>
      <div class="fields">
        <input class="bulk-title" maxlength="150" value="${esc(item.title)}" placeholder="Title" />
        <textarea class="bulk-description" rows="3" maxlength="500" placeholder="Description (optional)">${esc(item.description)}</textarea>
        <p class="meta">Categories</p>
        <div class="cat-picks bulk-categories">${categoryChecks(item.categories || [item.category])}</div>
        <input class="bulk-tags" value="${esc(item.tags)}" placeholder="comma, separated, tags" />
      </div>
    </article>`).join('');
  bulkStatus();
}
function readBulkCard(card, item) {
  item.title = card.querySelector('.bulk-title').value.trim().slice(0, 150);
  item.description = card.querySelector('.bulk-description').value.trim().slice(0, 500);
  item.categories = selectedCategories(card.querySelector('.bulk-categories'));
  item.category = item.categories[0];
  item.tags = card.querySelector('.bulk-tags').value;
}
$('#bulk-list').addEventListener('change', (e) => {
  if (!e.target.matches('.bulk-categories input')) return;
  const card = e.target.closest('.bulk-card');
  const item = bulkQueue.find((entry) => entry.id === card?.dataset.id);
  const tagsInput = card?.querySelector('.bulk-tags');
  if (!item || !tagsInput) return;
  tagsInput.dataset.autoTags = (item.autoTags || []).join(', ');
  item.categories = selectedCategories(card.querySelector('.bulk-categories'));
  item.category = item.categories[0];
  item.tags = applyCategoriesTags(tagsInput, item.categories);
  item.autoTags = splitTags(tagsInput.dataset.autoTags);
  bulkStatus();
});
$('#bulk-list').oninput = (e) => {
  const card = e.target.closest('.bulk-card');
  const item = bulkQueue.find((entry) => entry.id === card?.dataset.id);
  if (item) {
    readBulkCard(card, item);
    if (e.target.classList.contains('bulk-title')) {
      const matched = categoriesForTitle(item.title, item.categories || []);
      if (matched.length && !(matched.length === 1 && matched[0] === 'Other')) {
        item.categories = matched;
        item.category = matched[0];
        setCategoryChecks(card.querySelector('.bulk-categories'), item.categories);
      }
    }
  }
  bulkStatus();
};
$('#bulk-list').onclick = (e) => {
  const btn = e.target.closest('[data-act="thumb"]');
  if (!btn) return;
  const card = btn.closest('.bulk-card');
  const item = bulkQueue.find((entry) => entry.id === card.dataset.id);
  if (!item) return;
  item.selected = Number(btn.dataset.i);
  renderBulk();
};
async function prepareBulkFile(file) {
  const suggestion = suggestFromFile(file);
  const item = {
    id: Math.random().toString(36).slice(2),
    file,
    ...suggestion,
    duration: 0,
    thumbs: [],
    selected: 2,
    status: 'reading',
    error: '',
  };
  bulkQueue.push(item);
  renderBulk();
  const video = $('#bulk-preview');
  const url = URL.createObjectURL(file);
  try {
    video.src = url;
    item.thumbs = await captureThumbnails(video);
    item.duration = video.duration || 0;
    item.selected = Math.min(2, Math.max(item.thumbs.length - 1, 0));
    item.status = 'writing';
    renderBulk();
    if (aiEnabled) {
      const details = await describeVideo(file, item.thumbs.filter((frame) => !frame.combined), item.title);
      item.description = details.description;
      const picked = categoriesForTitle(item.title, [...(details.categories || []), ...(item.categories || [])]);
      if (picked.length) {
        item.categories = picked;
        item.category = picked[0];
      }
      item.autoTags = [];
      item.tags = applyCategoriesTags({ value: details.tags.join(', '), dataset: {} }, item.categories || [item.category]);
      item.autoTags = [...new Set((item.categories || [item.category]).flatMap((name) => autoTagsFor(name)))];
      item.useful = true;
    }
    item.status = 'ready';
  } catch (err) {
    item.status = 'error';
    item.error = err.message;
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
  renderBulk();
}
async function addBulkFiles(files) {
  const list = [...files].filter((file) => file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(file.name));
  if (!list.length) { toast('Choose video files'); return; }
  await loadAiStatus().catch(() => {});
  bulkBusy = true;
  bulkStatus();
  for (const file of list) await prepareBulkFile(file);
  bulkBusy = false;
  renderBulk();
}
function setBulkProgress(percent, label) {
  const wrap = $('#bulk-progress');
  wrap.classList.remove('hidden');
  $('#bulk-progress-bar').style.width = `${percent}%`;
  $('#bulk-progress-text').textContent = label || `${percent}%`;
}
function setCardProgress(item, percent) {
  item.progress = percent;
  const card = document.querySelector(`.bulk-card[data-id="${item.id}"]`);
  if (!card) return;
  const bar = card.querySelector('.bulk-card-bar');
  const text = card.querySelector('.bulk-card-progress span');
  if (bar) bar.style.width = `${percent}%`;
  if (text) text.textContent = percent < 100 ? `${percent}%` : 'Processing…';
}
function uploadBulkItem(item, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.set('video', item.file);
    fd.set('title', item.title);
    fd.set('description', item.description);
    fd.set('categories', (item.categories || [item.category]).join(','));
    fd.set('tags', item.tags);
    fd.set('duration', item.duration || 0);
    const thumb = item.thumbs[item.selected]?.blob;
    if (thumb) fd.set('thumbnail', thumb, 'thumb.jpg');
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos');
    xhr.setRequestHeader('x-admin-key', key);
    xhr.upload.onprogress = (ev) => {
      const total = ev.lengthComputable ? ev.total : item.file.size;
      const loaded = ev.lengthComputable ? ev.loaded : 0;
      const percent = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
      onProgress?.(percent, loaded, total);
    };
    xhr.onload = () => {
      if (xhr.status === 401) { showLogin(); reject(new Error('Not signed in')); return; }
      if (xhr.status === 201) resolve(JSON.parse(xhr.responseText));
      else reject(new Error((JSON.parse(xhr.responseText || '{}').error) || 'Upload failed'));
    };
    xhr.onerror = () => reject(new Error('Network error'));
    xhr.send(fd);
  });
}
$('#bulk-apply-categories').onclick = () => {
  if (bulkBusy) return;
  const picked = selectedCategories($('#bulk-default-categories'));
  const pending = bulkQueue.filter((item) => item.status !== 'done' && item.status !== 'uploading');
  if (!pending.length) { toast('Add videos first'); return; }
  pending.forEach((item) => {
    item.categories = picked.slice();
    item.category = picked[0];
    const tagsInput = { value: item.tags, dataset: { autoTags: (item.autoTags || []).join(', ') } };
    item.tags = applyCategoriesTags(tagsInput, item.categories);
    item.autoTags = splitTags(tagsInput.dataset.autoTags);
  });
  renderBulk();
  toast(`Applied ${picked.join(', ')} to ${pending.length} video${pending.length === 1 ? '' : 's'}`);
};
$('#bulk-input').onchange = () => { addBulkFiles($('#bulk-input').files); $('#bulk-input').value = ''; };
$('#bulk-drop').addEventListener('dragover', (e) => { e.preventDefault(); $('#bulk-drop').classList.add('over'); });
$('#bulk-drop').addEventListener('dragleave', () => $('#bulk-drop').classList.remove('over'));
$('#bulk-drop').addEventListener('drop', (e) => {
  e.preventDefault();
  $('#bulk-drop').classList.remove('over');
  addBulkFiles(e.dataTransfer.files);
});
$('#bulk-clear').onclick = () => {
  if (bulkBusy) return;
  bulkQueue.forEach((item) => item.thumbs.forEach((frame) => URL.revokeObjectURL(frame.url)));
  bulkQueue = [];
  $('#bulk-progress').classList.add('hidden');
  $('#bulk-progress-bar').style.width = '0';
  $('#bulk-progress-text').textContent = '0%';
  renderBulk();
};
$('#bulk-upload').onclick = async () => {
  if (bulkBusy) return;
  bulkQueue.forEach((item) => {
    const card = document.querySelector(`.bulk-card[data-id="${item.id}"]`);
    if (card) readBulkCard(card, item);
  });
  const pending = bulkQueue.filter(canUploadItem);
  const missing = pending.filter((item) => !item.title);
  if (missing.length) {
    toast('Add a title for every video first');
    return;
  }
  bulkBusy = true;
  bulkStatus();
  const totalBytes = pending.reduce((sum, item) => sum + (item.file.size || 0), 0) || 1;
  let doneBytes = 0;
  let uploaded = 0;
  setBulkProgress(0, '0%');
  for (const item of pending) {
    item.status = 'uploading';
    item.progress = 0;
    renderBulk();
    try {
      await uploadBulkItem(item, (percent, loaded) => {
        setCardProgress(item, percent);
        const overall = Math.min(100, Math.round(((doneBytes + loaded) / totalBytes) * 100));
        setBulkProgress(overall, `${overall}%`);
        $('#bulk-status').textContent = `Uploading ${uploaded + 1} of ${pending.length} · ${overall}%`;
      });
      doneBytes += item.file.size || 0;
      uploaded++;
      dropBulkItem(item);
      const overall = Math.min(100, Math.round((doneBytes / totalBytes) * 100));
      setBulkProgress(overall, overall < 100 ? `${overall}%` : '100%');
    } catch (err) {
      item.status = 'error';
      item.error = err.message;
      doneBytes += item.file.size || 0;
    }
    renderBulk();
  }
  bulkBusy = false;
  renderBulk();
  toast(uploaded ? `Uploaded ${uploaded} video${uploaded === 1 ? '' : 's'}` : 'Nothing uploaded');
  loadStock().catch(() => {});
};

// ---------- boot ----------
async function boot() {
  try {
    await api('/api/admin/login', { method: 'POST' });
  } catch { return; }
  await refreshCategorySelects();
  const tab = location.hash.slice(1);
  showTab(['upload', 'bulk', 'videos', 'categories', 'traffic', 'ads'].includes(tab) ? tab : 'upload');
}
key ? boot() : showLogin();
