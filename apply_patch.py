#!/usr/bin/env python3
"""Applies the embed-mode / ingest / SEO / governor patch set."""
import re, sys, pathlib

ROOT = pathlib.Path(__file__).parent
def read(p): return (ROOT / p).read_text(encoding="utf-8")
def write(p, s): (ROOT / p).write_text(s, encoding="utf-8")

def between(text, start, end, new, label):
    i = text.find(start)
    j = text.find(end, i + 1) if i != -1 else -1
    if i == -1 or j == -1:
        sys.exit(f"FAIL [{label}]: anchor not found")
    return text[:i] + new + text[j:]

def after(text, marker, add, label):
    i = text.find(marker)
    if i == -1:
        sys.exit(f"FAIL [{label}]: anchor not found")
    i += len(marker)
    return text[:i] + add + text[i:]

# ---------------- new files ----------------
write("tags.js", '''// tags.js - controlled tag vocabulary
const VOCAB = {
  acts: ['anal','blowjob','cumshot','creampie','doggy','missionary','cowgirl','dp','facial','pov','masturbation','toy','lesbian','threesome','group','footjob','handjob'],
  bodies: ['big-tits','big-ass','bbw','small-tits','hairy','shaved','tattoo','piercing','stockings','tights','lingerie','glasses','redhead','blonde','brunette','black-hair','short-hair'],
  people: ['milf','teen','mature','granny','asian','russian','latina','ebony','amateur','couple'],
  places: ['bathroom','bedroom','kitchen','office','outdoor','pool','shower','gym','car','hotel','couch'],
  vibes: ['homemade','casting','massage','first-person','close-up','hd','long'],
};
const ALIASES = {
  'big milkings':'big-tits','big breasts':'big-tits','big boobs':'big-tits','big melons':'big-tits',
  'big booty':'big-ass','booty':'big-ass','blow job':'blowjob','first person':'first-person',
  'group sex':'group','multiple partners':'group','mfm':'group','cream pie':'creampie',
  'bath':'bathroom','kitchen sex':'kitchen','rod':'anal','phallus':'anal',
};
const ALL = Object.values(VOCAB).flat();
const esc = (s) => s.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&').replace(/\\s+/g, '\\\\s+');

function matchTags(...parts) {
  const hay = parts.filter(Boolean).join(' ').toLowerCase();
  const hits = [];
  for (const [phrase, tag] of Object.entries(ALIASES)) {
    if (new RegExp(`(?:^|[^a-z0-9])${esc(phrase)}(?:$|[^a-z0-9])`).test(hay)) hits.push(tag);
  }
  for (const tag of ALL) {
    const phrase = tag.replace(/-/g, ' ');
    if (new RegExp(`(?:^|[^a-z0-9])(?:${esc(tag)}|${esc(phrase)})(?:$|[^a-z0-9])`).test(hay)) hits.push(tag);
  }
  return [...new Set(hits)].filter((t) => ALL.includes(t)).slice(0, 8);
}
module.exports = { matchTags, ALL };
''')

write("governor.js", '''// governor.js - disk guard + pruning of stale re-hosted files
const fs = require('fs');
const path = require('path');
const MIN_FREE_PCT = Number(process.env.MIN_FREE_PCT || 15);
const PRUNE_AFTER_DAYS = 60;

function freeBytes(dir = '/') {
  try { const s = fs.statfsSync(dir); return Number(s.bavail) * Number(s.bsize); }
  catch { return Number.MAX_SAFE_INTEGER; }
}
function freePct(dir = '/') {
  try { const s = fs.statfsSync(dir); return (Number(s.bavail) / Number(s.blocks)) * 100; }
  catch { return 100; }
}
function prune(db, saveDb, videoDir, thumbDir, limit = 25) {
  const cutoff = Date.now() - PRUNE_AFTER_DAYS * 864e5;
  const victims = db.videos
    .filter((v) => v.mode === 'rehost' && v.file && !v.views && v.createdAt < cutoff)
    .sort((a, b) => a.createdAt - b.createdAt).slice(0, limit);
  for (const v of victims) {
    fs.rm(path.join(videoDir, v.file), { force: true }, () => {});
    if (v.thumbnail) fs.rm(path.join(thumbDir, v.thumbnail), { force: true }, () => {});
    v.mode = 'embed'; v.file = null; v.mime = null; v.size = 0;
  }
  if (victims.length) saveDb();
  return victims.length;
}
module.exports = { freeBytes, freePct, prune, MIN_FREE_PCT };
''')

# ---------------- server.js ----------------
s = read("server.js")
s = after(s, "const { fastStartFile } = require('./faststart');",
    "\nconst { matchTags } = require('./tags');\nconst { freePct, prune, MIN_FREE_PCT } = require('./governor');\nconst INGEST_SECRET = process.env.INGEST_SECRET || '';", "requires")
s = after(s, "  if (SEARCH_BOT.test(ua)) return next();",
    "\n  if (INGEST_SECRET && req.get('x-ingest-secret') === INGEST_SECRET) return next();", "bot-allow")

s = between(s, "const publicVideo = (v) => ({", "// ---------- API ----------", '''const publicVideo = (v) => ({
  ...v,
  categories: videoCategories(v),
  category: videoCategories(v)[0],
  mode: v.mode || 'rehost',
  embedUrl: v.embedUrl || null,
  thumbnailUrl: v.thumbnail ? `/thumbs/${v.thumbnail}` : null,
  streamUrl: v.mode === 'embed' ? v.embedUrl : `/stream/${v.id}`,
  file: undefined,
});

''', "publicVideo")

s = between(s, "app.post('/api/videos', requireAdmin, upload.fields(", "app.post('/api/videos/:id/:action", '''function findBySource(source, sourceId) {
  if (!source || !sourceId) return null;
  return db.videos.find((v) => v.source === source && v.sourceId === sourceId) || null;
}

async function ingestVideo(req, res) {
  const b = req.body || {};
  const source = String(b.source || '').trim().toLowerCase().slice(0, 40) || null;
  const sourceId = String(b.sourceId || '').trim().slice(0, 80) || null;
  const existing = findBySource(source, sourceId);
  if (existing) return res.status(200).json({ duplicate: true, video: publicVideo(existing) });

  const embedUrl = String(b.embedUrl || '').trim().slice(0, 500);
  const videoFile = req.files?.video?.[0];
  const thumbFile = req.files?.thumbnail?.[0];
  if (!videoFile && !embedUrl) return res.status(400).json({ error: 'A video file or embedUrl is required' });

  let mode = videoFile ? 'rehost' : 'embed';
  if (mode === 'rehost' && embedUrl && freePct() < MIN_FREE_PCT) {
    fs.rm(path.join(VIDEO_DIR, videoFile.filename), { force: true }, () => {});
    mode = 'embed';
  }

  let size = 0;
  if (mode === 'rehost') {
    try { await fastStartFile(path.join(VIDEO_DIR, videoFile.filename)); } catch (e) { console.error('faststart', e.message); }
    try { size = fs.statSync(path.join(VIDEO_DIR, videoFile.filename)).size; } catch {}
  }

  const title = String(b.title || '').trim() || path.parse(videoFile?.originalname || 'video').name;
  const categories = mergeTitleCategories(title, parseVideoCategories(b));
  const tags = matchTags(title, b.description, String(b.tags || '').replace(/,/g, ' '));

  const video = {
    id: crypto.randomBytes(6).toString('hex'),
    title: title.slice(0, 150),
    description: String(b.description || '').slice(0, 5000),
    category: categories[0],
    categories,
    tags,
    duration: Number(b.duration) || 0,
    mode,
    embedUrl: mode === 'embed' ? embedUrl : null,
    source, sourceId,
    file: mode === 'rehost' ? videoFile.filename : null,
    mime: mode === 'rehost' ? (MIME[path.extname(videoFile.filename)] || videoFile.mimetype) : null,
    size,
    thumbnail: thumbFile ? thumbFile.filename : null,
    views: 0, likes: 0, dislikes: 0,
    createdAt: Date.now(),
  };
  db.videos.push(video);
  saveDb();
  if (mode === 'rehost') addVideoToStock(video);
  res.status(201).json(publicVideo(video));
}

const ingestUpload = upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]);
app.post('/api/videos', requireAdmin, ingestUpload, ingestVideo);

app.post('/api/ingest', ingestUpload, (req, res, next) => {
  if (!INGEST_SECRET) return res.status(503).json({ error: 'INGEST_SECRET is not set on the server' });
  if (req.get('x-ingest-secret') !== INGEST_SECRET) return res.status(401).json({ error: 'Bad ingest secret' });
  next();
}, ingestVideo);

''', "ingest-route")

s = after(s, "  const filePath = path.join(VIDEO_DIR, v.file);",
    "\n  if (v.mode === 'embed' && v.embedUrl && req.get('sec-fetch-dest') !== 'document') return res.redirect(302, v.embedUrl);", "stream-redirect")

s = between(s, "app.get('/sitemap.xml',", "app.get(['/', '/watch/:id'", '''app.get('/sitemap.xml', (req, res) => {
  const origin = siteOrigin(req);
  const now = new Date().toISOString();
  const urls = [
    { loc: `${origin}/`, pri: '1.0' },
    ...db.videos.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, 5000)
      .map((v) => ({ loc: `${origin}/watch/${v.id}`, mod: new Date(v.createdAt).toISOString(), pri: '0.8' })),
    ...db.categories.map((c) => ({ loc: `${origin}/category/${encodeURIComponent(c)}`, pri: '0.6' })),
    ...[...new Set(db.videos.flatMap((v) => v.tags || []))].slice(0, 500)
      .map((t) => ({ loc: `${origin}/tag/${encodeURIComponent(t)}`, pri: '0.4' })),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\\n${urls
    .map((u) => `  <url><loc>${htmlEsc(u.loc)}</loc><lastmod>${u.mod || now}</lastmod><priority>${u.pri}</priority></url>`)
    .join('\\n')}\\n</urlset>\\n`;
  res.type('application/xml').send(body);
});
''', "sitemap")

s = after(s, "  const sort = String(req.query.sort || 'newest');",
    "\n  const limit = Math.min(Number(req.query.limit) || 0, 100);\n  const page = Math.max(Number(req.query.page) || 1, 1);", "paging-vars")
s = s.replace("  res.json(list.map(publicVideo));",
    "  const total = list.length;\n  if (limit) list = list.slice((page - 1) * limit, page * limit);\n  res.json(limit ? { videos: list.map(publicVideo), total, page, pages: Math.ceil(total / limit) } : list.map(publicVideo));", 1)

s = after(s, "app.listen(PORT, () => {", "", "listen-noop")  # anchor check
i = s.find("app.listen(PORT, () => {")
s = s[:i] + '''setInterval(() => {
  const n = prune(db, saveDb, VIDEO_DIR, THUMB_DIR);
  if (n) console.log(`Pruned ${n} stale re-hosted videos, free ${freePct().toFixed(1)}%`);
}, 6 * 60 * 60 * 1000);

''' + s[i:]
write("server.js", s)

# ---------------- app.js ----------------
a = read("public/app.js")
m = re.search(r'<video id="player"[^>]*></video>', a)
if not m:
    print("WARN [app.js]: player tag not matched - patch manually")
else:
    orig = m.group(0)
    new = ("${v.mode === 'embed' && v.embedUrl\n"
           "    ? `<div class=\"player-frame\"><iframe src=\"${v.embedUrl}\" loading=\"lazy\" "
           "allowfullscreen allow=\"autoplay; fullscreen\" referrerpolicy=\"origin\"></iframe></div>`\n"
           "    : `" + orig + "`}")
    a = a[:m.start()] + new + a[m.end():]
if "wirePlayerAds(player)" in a:
    a = a.replace("wirePlayerAds(player)",
        "if (v.mode !== 'embed') wirePlayerAds(player);\n  else api(`/api/videos/${v.id}/view`, { method: 'POST', headers: trackHeaders() }).catch(() => {})", 1)
write("public/app.js", a)

# ---------------- style.css ----------------
css = ROOT / "public/style.css"
with open(css, "a", encoding="utf-8") as f:
    f.write("\n.player-frame { position: relative; aspect-ratio: 16 / 9; background: #000; border-radius: 12px; overflow: hidden; }\n"
            ".player-frame iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }\n")

print("OK - all patches applied. Now run the git commands.")