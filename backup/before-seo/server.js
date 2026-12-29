const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createAnalytics } = require('./analytics');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const VIDEO_DIR = path.join(UPLOAD_DIR, 'videos');
const THUMB_DIR = path.join(UPLOAD_DIR, 'thumbs');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const STOCK_DIR = path.join(ROOT, 'stock');
const STOCK_VIDEO_DIR = path.join(STOCK_DIR, 'videos');
const STOCK_THUMB_DIR = path.join(STOCK_DIR, 'thumbs');
const STOCK_CATALOG = path.join(STOCK_DIR, 'catalog.json');

for (const dir of [VIDEO_DIR, THUMB_DIR, DATA_DIR, STOCK_VIDEO_DIR, STOCK_THUMB_DIR]) fs.mkdirSync(dir, { recursive: true });
const analytics = createAnalytics(DATA_DIR);

// ---------- tiny JSON "database" ----------
function loadDb() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { videos: [] };
  }
}
let db = loadDb();
function saveDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
function isStockVideo(video) {
  return Boolean(video && video.file && video.file !== 'missing-demo.mp4' && !video.demo);
}
function keepStockFile(src, destDir, filename) {
  if (!filename) return;
  const from = path.join(src, filename);
  const to = path.join(destDir, filename);
  if (!fs.existsSync(from) || fs.existsSync(to)) return;
  try { fs.linkSync(from, to); }
  catch { fs.copyFileSync(from, to); }
}
function saveStockCatalog() {
  const videos = db.videos.filter(isStockVideo);
  const catalog = {
    savedAt: Date.now(),
    folder: STOCK_DIR,
    categories: db.categories,
    videos,
  };
  const tmp = STOCK_CATALOG + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(catalog, null, 2));
  fs.renameSync(tmp, STOCK_CATALOG);
}
function addVideoToStock(video) {
  if (!isStockVideo(video)) return;
  keepStockFile(VIDEO_DIR, STOCK_VIDEO_DIR, video.file);
  keepStockFile(THUMB_DIR, STOCK_THUMB_DIR, video.thumbnail);
  saveStockCatalog();
}
function removeVideoFromStock(video) {
  if (!video) return;
  if (video.file) fs.rmSync(path.join(STOCK_VIDEO_DIR, video.file), { force: true });
  if (video.thumbnail) fs.rmSync(path.join(STOCK_THUMB_DIR, video.thumbnail), { force: true });
  saveStockCatalog();
}
function syncStockFromDb() {
  for (const video of db.videos.filter(isStockVideo)) {
    keepStockFile(VIDEO_DIR, STOCK_VIDEO_DIR, video.file);
    keepStockFile(THUMB_DIR, STOCK_THUMB_DIR, video.thumbnail);
  }
  saveStockCatalog();
}
function stockReport() {
  const videos = db.videos.filter(isStockVideo);
  let bytes = 0;
  for (const video of videos) {
    try { bytes += fs.statSync(path.join(STOCK_VIDEO_DIR, video.file)).size; } catch {}
    if (video.thumbnail) {
      try { bytes += fs.statSync(path.join(STOCK_THUMB_DIR, video.thumbnail)).size; } catch {}
    }
  }
  let freeBytes = 0;
  try {
    const disk = fs.statfsSync(ROOT);
    freeBytes = Number(disk.bavail) * Number(disk.bsize);
  } catch {}
  return {
    folder: STOCK_DIR,
    uploadsFolder: VIDEO_DIR,
    count: videos.length,
    bytes,
    freeBytes,
  };
}
syncStockFromDb();

const DEFAULT_CATEGORIES = [
  'Amateur', 'Couples', 'Solo', 'Romantic', 'POV', 'Fetish',
  'Cosplay', 'Lesbian', 'Gay', 'Trans', 'Compilation', 'Other',
];
const FALLBACK_CATEGORY = 'Other';
if (!Array.isArray(db.categories)) { db.categories = DEFAULT_CATEGORIES.slice(); saveDb(); }
if (!db.categories.includes(FALLBACK_CATEGORY)) { db.categories.push(FALLBACK_CATEGORY); saveDb(); }

const BANNER_468 = `<script>
  atOptions = {
    'key' : 'acca15b2932ef99891aacb5ccc19adee',
    'format' : 'iframe',
    'height' : 60,
    'width' : 468,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://carwheelcn.com/22/acca15b2932ef99891aacb5ccc19adee"></script>`;
const DEFAULT_ADS = {
  enabled: true,
  adsTxt: '',
  popunder: '<script data-cfasync="false" src="https://sufae.com/1/cb442d3f23c217d2a029550fed9109f7"></script>',
  socialBar: '<script data-cfasync="false" src="https://carwheelcn.com/14/0b9c5c9cd1e51c5ef71670b43964ce66"></script>',
  headerBanner: BANNER_468,
  homeNative: '<script async fetchpriority="high" data-cfasync="false" src="https://carwheelcn.com/21/aa0e494d4504389cecc2618ecb8b63fd"></script><div id="container-aa0e494d4504389cecc2618ecb8b63fd"></div>',
  playerBanner: BANNER_468,
  footerBanner: BANNER_468,
  smartlink: 'https://apiguinee.org/4/09bb3a67b7e039efca75f249c6bbaa30',
  playAd1: '<script async fetchpriority="high" data-cfasync="false" src="https://carwheelcn.com/21/aa0e494d4504389cecc2618ecb8b63fd"></script><div id="container-aa0e494d4504389cecc2618ecb8b63fd"></div>',
  playAd2: BANNER_468,
  pauseAd: BANNER_468,
};
if (!db.ads || typeof db.ads !== 'object') { db.ads = { ...DEFAULT_ADS }; saveDb(); }
else {
  let adsChanged = false;
  for (const [k, v] of Object.entries(DEFAULT_ADS)) {
    if (db.ads[k] === undefined) { db.ads[k] = v; adsChanged = true; }
  }
  const adsEmpty = !db.ads.popunder && !db.ads.socialBar && !db.ads.homeNative && !db.ads.headerBanner;
  if (adsEmpty) {
    db.ads = { ...db.ads, ...DEFAULT_ADS, adsTxt: db.ads.adsTxt || '' };
    adsChanged = true;
  }
  if (adsChanged) saveDb();
}
const cleanAdCode = (s) => String(s || '').replace(/\u0000/g, '').slice(0, 20000);
function publicAds() {
  if (!db.ads.enabled) return { enabled: false };
  return {
    enabled: true,
    popunder: db.ads.popunder || '',
    socialBar: db.ads.socialBar || '',
    headerBanner: db.ads.headerBanner || '',
    homeNative: db.ads.homeNative || '',
    playerBanner: db.ads.playerBanner || '',
    footerBanner: db.ads.footerBanner || '',
    smartlink: db.ads.smartlink || '',
    playAd1: db.ads.playAd1 || '',
    playAd2: db.ads.playAd2 || '',
    pauseAd: db.ads.pauseAd || '',
  };
}

// ---------- admin auth (local test: password from env, default "vin123") ----------
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'vin123';
function requireAdmin(req, res, next) {
  if (adminBlocked(req)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  const key = Buffer.from(String(req.get('x-admin-key') || ''));
  const pass = Buffer.from(ADMIN_PASSWORD);
  if (key.length === pass.length && crypto.timingSafeEqual(key, pass)) {
    clearAdminFail(req);
    return next();
  }
  noteAdminFail(req);
  res.status(401).json({ error: 'Admin password required' });
}

// ---------- uploads ----------
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v', '.ogv', '.mkv']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, file.fieldname === 'thumbnail' ? THUMB_DIR : VIDEO_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || (file.fieldname === 'thumbnail' ? '.jpg' : '.mp4');
    cb(null, crypto.randomUUID() + ext);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 * 1024 }, // 4 GB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.fieldname === 'video' && (VIDEO_EXT.has(ext) || file.mimetype.startsWith('video/'))) return cb(null, true);
    if (file.fieldname === 'thumbnail' && (IMAGE_EXT.has(ext) || file.mimetype.startsWith('image/'))) return cb(null, true);
    cb(new Error(`Unsupported file for field "${file.fieldname}"`));
  },
});

const MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.ogv': 'video/ogg', '.mkv': 'video/x-matroska',
};

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});
const adminFails = new Map();
function adminClient(req) {
  return String(req.ip || req.socket.remoteAddress || 'unknown');
}
function adminBlocked(req) {
  const row = adminFails.get(adminClient(req));
  return Boolean(row && row.until > Date.now());
}
function noteAdminFail(req) {
  const id = adminClient(req);
  const row = adminFails.get(id) || { n: 0, until: 0 };
  row.n += 1;
  if (row.n >= 8) row.until = Date.now() + 15 * 60 * 1000;
  adminFails.set(id, row);
}
function clearAdminFail(req) {
  adminFails.delete(adminClient(req));
}
const BOT_UA = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|whatsapp\/|telegrambot|wget|curl|python-requests|python-urllib|go-http-client|java\/|libwww|scrapy|headless|phantom|selenium|puppeteer|playwright|lighthouse|pagespeed|ahrefs|semrush|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|amazonbot|applebot|yandex|baiduspider|duckduckbot|ia_archiver|httpclient|scrapy/i;
app.use((req, res, next) => {
  if (req.path === '/ads.txt') return next();
  const ua = String(req.headers['user-agent'] || '').trim();
  if (!ua || BOT_UA.test(ua)) return res.status(403).type('text/plain').send('Access denied');
  next();
});
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/thumbs', express.static(THUMB_DIR, { maxAge: '7d' }));

const publicVideo = (v) => ({
  ...v,
  thumbnailUrl: v.thumbnail ? `/thumbs/${v.thumbnail}` : null,
  streamUrl: `/stream/${v.id}`,
  file: undefined,
});

// ---------- API ----------
app.get('/api/categories', (req, res) => res.json(db.categories));
app.get('/api/ads', (req, res) => res.json(publicAds()));
app.get('/ads.txt', (req, res) => {
  res.type('text/plain').send(String(db.ads.adsTxt || '').trim() + (db.ads.adsTxt ? '\n' : ''));
});

// ---------- traffic tracking ----------
app.post('/api/track', (req, res) => {
  const result = analytics.track(req, req.body || {});
  if (!result.ok) return res.status(429).json(result);
  res.json({ ok: true });
});

// ---------- admin API ----------
app.post('/api/admin/login', requireAdmin, (req, res) => res.json({ ok: true }));
app.get('/api/admin/stock', requireAdmin, (req, res) => res.json(stockReport()));

app.get('/api/admin/analytics', requireAdmin, (req, res) => {
  res.json(analytics.report(String(req.query.range || '7d'), db.videos));
});

const AI_FILE = path.join(DATA_DIR, 'ai.json');
function loadAi() {
  try {
    const cfg = JSON.parse(fs.readFileSync(AI_FILE, 'utf8'));
    if (/^(AIza|AQ\.)/.test(String(cfg.apiKey || ''))) cfg.provider = 'gemini';
    if (cfg.enabled === undefined) cfg.enabled = true;
    return cfg;
  } catch { return { provider: 'openai', apiKey: '', enabled: true }; }
}
function saveAi(cfg) {
  fs.writeFileSync(AI_FILE, JSON.stringify(cfg), { mode: 0o600 });
}
function frameData(frame) {
  const raw = String(frame || '');
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) return null;
  return { mime: match[1], data: match[2] };
}
function parseAgentJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('The agent did not return video details');
  return JSON.parse(raw.slice(start, end + 1));
}
async function describeWithOpenAI(apiKey, frames, categories, filename) {
  const content = [
    { type: 'text', text: agentPrompt(categories, filename) },
    ...frames.map((frame) => ({ type: 'image_url', image_url: { url: `data:${frame.mime};base64,${frame.data}` } })),
  ];
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.7,
      messages: [{ role: 'user', content }],
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error?.message || 'OpenAI could not read this video');
  return parseAgentJson(data.choices?.[0]?.message?.content);
}
async function describeWithGemini(apiKey, frames, categories, filename) {
  const models = ['gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
  let lastError = 'Gemini could not read this video';
  for (const model of models) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: agentPrompt(categories, filename) },
            ...frames.map((frame) => ({ inline_data: { mime_type: frame.mime, data: frame.data } })),
          ],
        }],
        safetySettings: [
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
        ],
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      lastError = data.error?.message || lastError;
      if (r.status === 404 || r.status === 503 || r.status === 429) continue;
      throw new Error(lastError);
    }
    const candidate = data.candidates?.[0];
    const text = candidate?.content?.parts?.map((part) => part.text).join('\n');
    if (!text) {
      lastError = candidate?.finishReason === 'SAFETY'
        ? 'Gemini refused these frames. Try another video, or paste an OpenAI key.'
        : 'Gemini returned no details for this video';
      continue;
    }
    return parseAgentJson(text);
  }
  throw new Error(lastError);
}
function agentPrompt(categories, filename) {
  return `You are cataloguing one adult video for an 18+ site. Look only at the attached frames from this same video.
Return JSON only with keys: title, description, tags, category, blocked, reason.
Rules:
- Everyone visible must be an adult. If anyone looks under 18, or the frames are not a real video, set blocked true and explain in reason.
- title: curious and attractive, 4 to 12 words, must match what is visible. Do not invent people, places, or acts you cannot see.
- description: 2 short sentences that match the frames and make a viewer want to watch. No fake claims.
- tags: 5 to 8 short lowercase tags that match the frames.
- category: exactly one name from this list if it fits: ${categories.join(', ')}. If none fit, return a new short category name.
- filename hint: ${filename}
- Do not mention minors, coercion, or hidden cameras.`;
}
function cleanAgentResult(raw, categories) {
  if (raw?.blocked) {
    const err = new Error(raw.reason || 'This video cannot be catalogued');
    err.status = 422;
    throw err;
  }
  const title = String(raw?.title || '').trim().slice(0, 150);
  const description = String(raw?.description || '').trim().slice(0, 500);
  const tags = (Array.isArray(raw?.tags) ? raw.tags : String(raw?.tags || '').split(','))
    .map((tag) => String(tag).trim().toLowerCase()).filter(Boolean).slice(0, 8);
  let category = String(raw?.category || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!title || !tags.length || !category) throw new Error('The agent left out title, tags, or category');
  const existing = categories.find((name) => name.toLowerCase() === category.toLowerCase());
  if (existing) category = existing;
  else {
    categories.push(category);
    db.categories = categories;
    saveDb();
  }
  return { title, description, tags, category };
}

app.get('/api/admin/ai', requireAdmin, (req, res) => {
  const cfg = loadAi();
  res.json({ provider: cfg.provider === 'gemini' ? 'gemini' : 'openai', hasKey: Boolean(cfg.apiKey), enabled: cfg.enabled !== false });
});
app.put('/api/admin/ai', requireAdmin, (req, res) => {
  const current = loadAi();
  const apiKey = String(req.body?.apiKey || '').trim() || current.apiKey || '';
  if (!apiKey) return res.status(400).json({ error: 'Paste an API key first' });
  const looksGemini = /^(AIza|AQ\.)/.test(apiKey);
  const provider = looksGemini ? 'gemini' : (req.body?.provider === 'gemini' ? 'gemini' : 'openai');
  saveAi({ provider, apiKey, enabled: current.enabled !== false });
  res.json({ provider, hasKey: true, enabled: current.enabled !== false });
});
app.put('/api/admin/ai/enabled', requireAdmin, (req, res) => {
  const current = loadAi();
  const enabled = Boolean(req.body?.enabled);
  saveAi({ provider: current.provider === 'gemini' ? 'gemini' : 'openai', apiKey: current.apiKey || '', enabled });
  res.json({ provider: current.provider === 'gemini' ? 'gemini' : 'openai', hasKey: Boolean(current.apiKey), enabled });
});
app.post('/api/admin/describe', requireAdmin, async (req, res) => {
  try {
    const cfg = loadAi();
    if (cfg.enabled === false) return res.status(403).json({ error: 'AI API is stopped. Enable it on the Bulk tab to fill details.' });
    if (!cfg.apiKey) return res.status(400).json({ error: 'Add an AI API key on the Bulk tab first' });
    const frames = (Array.isArray(req.body?.frames) ? req.body.frames : []).map(frameData).filter(Boolean).slice(0, 3);
    if (!frames.length) return res.status(400).json({ error: 'No video frames were sent' });
    const filename = String(req.body?.filename || '').slice(0, 180);
    const raw = cfg.provider === 'gemini'
      ? await describeWithGemini(cfg.apiKey, frames, db.categories.slice(), filename)
      : await describeWithOpenAI(cfg.apiKey, frames, db.categories.slice(), filename);
    res.json(cleanAgentResult(raw, db.categories.slice()));
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message || 'The agent could not describe this video' });
  }
});

app.get('/api/admin/ads', requireAdmin, (req, res) => res.json(db.ads));
app.put('/api/admin/ads', requireAdmin, (req, res) => {
  const b = req.body || {};
  db.ads = {
    enabled: Boolean(b.enabled),
    adsTxt: cleanAdCode(b.adsTxt),
    popunder: cleanAdCode(b.popunder),
    socialBar: cleanAdCode(b.socialBar),
    headerBanner: cleanAdCode(b.headerBanner),
    homeNative: cleanAdCode(b.homeNative),
    playerBanner: cleanAdCode(b.playerBanner),
    footerBanner: cleanAdCode(b.footerBanner),
    smartlink: cleanAdCode(b.smartlink),
    playAd1: cleanAdCode(b.playAd1),
    playAd2: cleanAdCode(b.playAd2),
    pauseAd: cleanAdCode(b.pauseAd),
  };
  saveDb();
  res.json(db.ads);
});

app.get('/api/admin/analytics.csv', requireAdmin, (req, res) => {
  const range = String(req.query.range || '7d');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="traffic-${range}.csv"`);
  res.send(analytics.csv(range, db.videos));
});

app.get('/api/admin/categories', requireAdmin, (req, res) => {
  res.json(db.categories.map((name) => ({
    name,
    count: db.videos.filter((v) => v.category === name).length,
    locked: name === FALLBACK_CATEGORY,
  })));
});

const cleanCategory = (s) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, 40);
const findCategory = (name) => db.categories.find((c) => c.toLowerCase() === name.toLowerCase());

app.post('/api/admin/categories', requireAdmin, (req, res) => {
  const name = cleanCategory(req.body.name);
  if (!name) return res.status(400).json({ error: 'Category name is required' });
  if (findCategory(name)) return res.status(409).json({ error: `"${name}" already exists` });
  db.categories.push(name);
  saveDb();
  saveStockCatalog();
  res.status(201).json({ name });
});

app.patch('/api/admin/categories/:name', requireAdmin, (req, res) => {
  const old = req.params.name;
  const idx = db.categories.indexOf(old);
  if (idx === -1) return res.status(404).json({ error: 'Category not found' });
  if (old === FALLBACK_CATEGORY) return res.status(400).json({ error: `"${FALLBACK_CATEGORY}" can't be renamed` });
  const name = cleanCategory(req.body.name);
  if (!name) return res.status(400).json({ error: 'Category name is required' });
  const clash = findCategory(name);
  if (clash && clash !== old) return res.status(409).json({ error: `"${name}" already exists` });
  db.categories[idx] = name;
  db.videos.forEach((v) => { if (v.category === old) v.category = name; });
  saveDb();
  saveStockCatalog();
  res.json({ name });
});

app.post('/api/admin/categories/reorder', requireAdmin, (req, res) => {
  const order = Array.isArray(req.body.order) ? req.body.order : [];
  if (order.length !== db.categories.length || !order.every((c) => db.categories.includes(c))) {
    return res.status(400).json({ error: 'Order must list every category once' });
  }
  db.categories = order;
  saveDb();
  saveStockCatalog();
  res.json(db.categories);
});

app.delete('/api/admin/categories/:name', requireAdmin, (req, res) => {
  const name = req.params.name;
  if (name === FALLBACK_CATEGORY) return res.status(400).json({ error: `"${FALLBACK_CATEGORY}" can't be deleted` });
  if (!db.categories.includes(name)) return res.status(404).json({ error: 'Category not found' });
  db.categories = db.categories.filter((c) => c !== name);
  let moved = 0;
  db.videos.forEach((v) => { if (v.category === name) { v.category = FALLBACK_CATEGORY; moved++; } });
  saveDb();
  saveStockCatalog();
  res.json({ ok: true, moved });
});

app.post('/api/admin/videos/:id/thumbnail', requireAdmin, upload.single('thumbnail'), (req, res) => {
  const v = db.videos.find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  if (!req.file) return res.status(400).json({ error: 'A thumbnail image is required' });
  const previous = v.thumbnail;
  v.thumbnail = req.file.filename;
  saveDb();
  if (previous && previous !== v.thumbnail) {
    fs.rm(path.join(THUMB_DIR, previous), { force: true }, () => {});
    fs.rm(path.join(STOCK_THUMB_DIR, previous), { force: true }, () => {});
  }
  addVideoToStock(v);
  res.json(publicVideo(v));
});

app.patch('/api/videos/:id', requireAdmin, (req, res) => {
  const v = db.videos.find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  const b = req.body || {};
  if (typeof b.title === 'string' && b.title.trim()) v.title = b.title.trim().slice(0, 150);
  if (typeof b.description === 'string') v.description = b.description.slice(0, 5000);
  if (typeof b.category === 'string' && db.categories.includes(b.category)) v.category = b.category;
  if (typeof b.tags === 'string') v.tags = b.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 20);
  saveDb();
  saveStockCatalog();
  res.json(publicVideo(v));
});

app.get('/api/videos', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const category = String(req.query.category || '');
  const tag = String(req.query.tag || '').toLowerCase();
  const sort = String(req.query.sort || 'newest');

  let list = db.videos.slice();
  if (q) {
    list = list.filter((v) =>
      v.title.toLowerCase().includes(q) ||
      (v.description || '').toLowerCase().includes(q) ||
      v.tags.some((t) => t.includes(q)));
  }
  if (category) list = list.filter((v) => v.category === category);
  if (tag) list = list.filter((v) => v.tags.includes(tag));

  const sorters = {
    newest: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    views: (a, b) => b.views - a.views,
    likes: (a, b) => b.likes - a.likes,
    longest: (a, b) => (b.duration || 0) - (a.duration || 0),
  };
  list.sort(sorters[sort] || sorters.newest);
  res.json(list.map(publicVideo));
});

app.get('/api/videos/:id', (req, res) => {
  const v = db.videos.find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  const related = db.videos
    .filter((x) => x.id !== v.id)
    .map((x) => ({ x, score: (x.category === v.category ? 2 : 0) + x.tags.filter((t) => v.tags.includes(t)).length }))
    .sort((a, b) => b.score - a.score || b.x.views - a.x.views)
    .slice(0, 12)
    .map(({ x }) => publicVideo(x));
  res.json({ video: publicVideo(v), related });
});

app.post('/api/videos', requireAdmin, upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]), (req, res) => {
  const videoFile = req.files?.video?.[0];
  if (!videoFile) return res.status(400).json({ error: 'A video file is required' });
  const thumbFile = req.files?.thumbnail?.[0];

  const title = String(req.body.title || '').trim() || path.parse(videoFile.originalname).name;
  const tags = String(req.body.tags || '')
    .split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 20);
  const category = db.categories.includes(req.body.category) ? req.body.category : FALLBACK_CATEGORY;

  const video = {
    id: crypto.randomBytes(6).toString('hex'),
    title: title.slice(0, 150),
    description: String(req.body.description || '').slice(0, 5000),
    category,
    tags,
    duration: Number(req.body.duration) || 0,
    file: videoFile.filename,
    mime: MIME[path.extname(videoFile.filename)] || videoFile.mimetype,
    size: videoFile.size,
    thumbnail: thumbFile ? thumbFile.filename : null,
    views: 0,
    likes: 0,
    dislikes: 0,
    createdAt: Date.now(),
  };
  db.videos.push(video);
  saveDb();
  addVideoToStock(video);
  res.status(201).json(publicVideo(video));
});

app.post('/api/videos/:id/:action(view|like|dislike)', (req, res) => {
  const v = db.videos.find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  const field = { view: 'views', like: 'likes', dislike: 'dislikes' }[req.params.action];
  if (req.params.action === 'view') {
    const tracked = analytics.track(req, {
      type: 'play',
      vid: req.get('x-visitor-id'),
      sid: req.get('x-session-id'),
      path: `/#/watch/${v.id}`,
      title: v.title,
      videoId: v.id,
      genuine: true,
    });
    if (!tracked.ignored) {
      v.views += 1;
      saveDb();
    }
  } else {
    v[field] += 1;
    saveDb();
  }
  res.json({ views: v.views, likes: v.likes, dislikes: v.dislikes });
});

app.delete('/api/videos/:id', requireAdmin, (req, res) => {
  const idx = db.videos.findIndex((x) => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  const [v] = db.videos.splice(idx, 1);
  saveDb();
  fs.rm(path.join(VIDEO_DIR, v.file), { force: true }, () => {});
  if (v.thumbnail) fs.rm(path.join(THUMB_DIR, v.thumbnail), { force: true }, () => {});
  removeVideoFromStock(v);
  res.json({ ok: true });
});

// ---------- HTTP range streaming (seekable playback) ----------
app.get('/stream/:id', (req, res) => {
  const v = db.videos.find((x) => x.id === req.params.id);
  if (!v) return res.sendStatus(404);
  const filePath = path.join(VIDEO_DIR, v.file);
  let stat;
  try { stat = fs.statSync(filePath); } catch { return res.sendStatus(404); }

  const total = stat.size;
  const range = req.headers.range;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', v.mime || 'video/mp4');

  if (!range) {
    res.setHeader('Content-Length', total);
    return fs.createReadStream(filePath).pipe(res);
  }

  const match = /bytes=(\d*)-(\d*)/.exec(range);
  let start = match && match[1] ? parseInt(match[1], 10) : 0;
  let end = match && match[2] ? parseInt(match[2], 10) : total - 1;
  if (match && !match[1] && match[2]) { // suffix range: last N bytes
    start = Math.max(0, total - parseInt(match[2], 10));
    end = total - 1;
  }
  end = Math.min(end, total - 1);
  if (!match || start > end || start >= total) {
    res.setHeader('Content-Range', `bytes */${total}`);
    return res.sendStatus(416);
  }

  res.status(206);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
  res.setHeader('Content-Length', end - start + 1);
  fs.createReadStream(filePath, { start, end }).pipe(res);
});

// Admin page
app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(ROOT, 'public', 'admin.html')));

// SPA fallback
app.get(/^\/(?!api|stream|thumbs|ads\.txt).*/, (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Request failed' });
});

app.listen(PORT, () => console.log(`Streaming platform running at http://localhost:${PORT}`));
