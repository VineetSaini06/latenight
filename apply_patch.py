#!/usr/bin/env python3
"""Applies every remaining fix: site hardening, legal pages, dedupe,
   tag backfill, IndexNow, the downloader agent, and the metadata rewriter."""
import re, sys, pathlib, stat

ROOT = pathlib.Path(__file__).parent
def read(p): return (ROOT / p).read_text(encoding="utf-8")
def write(p, s):
    (ROOT / p).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / p).write_text(s, encoding="utf-8")
def between(t, a, b, new, label):
    i = t.find(a); j = t.find(b, i + 1) if i != -1 else -1
    if i == -1 or j == -1: sys.exit(f"FAIL [{label}]")
    return t[:i] + new + t[j:]
def after(t, m, add, label):
    i = t.find(m)
    if i == -1: sys.exit(f"FAIL [{label}]")
    i += len(m); return t[:i] + add + t[i:]

s = read("server.js")

# --- debounced save for hot paths ---
s = after(s, "function saveDb() {", "", "saveDb-check")
i = s.find("function saveDb() {")
s = s[:i] + """let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveDb(); }, 2000);
}
""" + s[i:]
s = s.replace("      v.views += 1;\n      saveDb();", "      v.views += 1;\n      scheduleSave();", 1)

# --- phash + dedupe in ingest ---
s = s.replace("  const existing = findBySource(source, sourceId);\n  if (existing) return res.status(200).json({ duplicate: true, video: publicVideo(existing) });",
"""  const existing = findBySource(source, sourceId);
  if (existing) return res.status(200).json({ duplicate: true, video: publicVideo(existing) });
  const phash = String(b.phash || '').trim().slice(0, 32) || null;
  if (phash) {
    const twin = db.videos.find((v) => v.phash && v.phash === phash);
    if (twin) return res.status(200).json({ duplicate: true, reason: 'phash', video: publicVideo(twin) });
  }""", 1)
s = s.replace("    source, sourceId,", "    source, sourceId, phash,", 1)

# --- cache headers ---
s = s.replace("app.use('/thumbs', express.static(THUMB_DIR, { maxAge: '7d' }));",
              "app.use('/thumbs', express.static(THUMB_DIR, { maxAge: '30d', immutable: true }));", 1)
s = s.replace("  res.setHeader('Content-Disposition', 'inline');",
              "  res.setHeader('Content-Disposition', 'inline');\n  res.setHeader('Cache-Control', 'public, max-age=604800');", 1)

# --- admin password warning ---
s = s.replace("const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'vin123';",
"""const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'vin123';
if (ADMIN_PASSWORD === 'vin123') {
  console.warn('[!] ADMIN_PASSWORD is the default "vin123" - change it before going public');
}""", 1)

# --- tag backfill at boot ---
s = s.replace("ensurePopularCategories();\nenrichLibraryCategoriesFromTitles();",
"""ensurePopularCategories();
enrichLibraryCategoriesFromTitles();
(function backfillTags() {
  let changed = false;
  for (const v of db.videos) {
    const next = matchTags(v.title, v.description, (v.tags || []).join(' '));
    if (next.join('|') !== (v.tags || []).join('|')) { v.tags = next; changed = true; }
  }
  if (changed) { saveDb(); saveStockCatalog(); }
})();""", 1)

# --- IndexNow ping ---
s = after(s, "function siteOrigin(req) {", "", "origin-check")
i = s.find("function isoDuration(sec) {")
s = s[:i] + """const INDEXNOW_KEY = process.env.INDEXNOW_KEY || '';
function pingIndexNow(origin, url) {
  if (!INDEXNOW_KEY) return;
  fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      host: new URL(origin).host,
      key: INDEXNOW_KEY,
      keyLocation: `${origin}/${INDEXNOW_KEY}.txt`,
      urlList: [url],
    }),
  }).catch(() => {});
}

""" + s[i:]
s = s.replace("  if (mode === 'rehost') addVideoToStock(video);\n  res.status(201).json(publicVideo(video));",
              "  if (mode === 'rehost') addVideoToStock(video);\n  pingIndexNow(siteOrigin(req), `${siteOrigin(req)}/watch/${video.id}`);\n  res.status(201).json(publicVideo(video));", 1)

# --- legal pages ---
LEGAL = {
 "dmca": ("DMCA / Takedown", "Copyright holders can request removal of any clip."),
 "2257": ("18 U.S.C. 2257", "Records statement for the performers appearing on this site."),
 "privacy": ("Privacy Policy", "What is collected, and what is not."),
 "terms": ("Terms of Use", "Conditions for using this site."),
}
s = s.replace("app.get(['/', '/watch/:id', '/tag/:tag', '/category/:name'], sendPublicPage);",
"""const LEGAL = {
  dmca: ['DMCA / Takedown', 'Copyright holders can request removal of any clip.'],
  '2257': ['18 U.S.C. 2257', 'Records statement for the performers appearing on this site.'],
  privacy: ['Privacy Policy', 'What is collected, and what is not.'],
  terms: ['Terms of Use', 'Conditions for using this site.'],
};
app.get('/:page(dmca|2257|privacy|terms)', (req, res) => {
  const [heading, lede] = LEGAL[req.params.page];
  const email = process.env.CONTACT_EMAIL || 'dmca@latenight.fun';
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index,follow"><title>${heading} - Late Night Fun</title>
<link rel="stylesheet" href="/style.css"></head><body>
<header class="topbar"><a href="/" class="logo">Late Night Fun</a></header>
<main style="max-width:760px;margin:40px auto;padding:0 20px">
<h1>${heading}</h1><p class="meta">${lede}</p>
<p>All performers shown are 18 years of age or older. Contact:
<a href="mailto:${email}">${email}</a>.</p>
<p>To request removal, email the URL of the page and a statement of ownership.
Requests are actioned within 72 hours.</p>
<p><a href="/">Back to videos</a></p></main></body></html>`);
});
app.get(['/', '/watch/:id', '/tag/:tag', '/category/:name'], sendPublicPage);""", 1)

write("server.js", s)

# --- CSS: hide empty ad slots ---
with open(ROOT / "public/style.css", "a", encoding="utf-8") as f:
    f.write("\n.ad-slot:empty { display: none !important; }\n")

# --- footer legal links ---
h = read("public/index.html")
h = h.replace('<p>Adult videos for consenting adults 18+.</p>',
"""<p>Adult videos for consenting adults 18+.</p>
    <nav class="legal">
      <a href="/dmca">DMCA</a> <a href="/2257">2257</a>
      <a href="/privacy">Privacy</a> <a href="/terms">Terms</a>
    </nav>""", 1)
write("public/index.html", h)

# --- gitignore: keep example envs ---
g = read(".gitignore")
g = g.replace("!.env.example", "!.env.example\n!**/.env.example")
write(".gitignore", g)

# ---------------- agent ----------------
write("agent/package.json", '{\n  "name": "latenight-agent",\n  "private": true,\n  "version": "1.0.0",\n  "type": "commonjs",\n  "scripts": { "start": "node index.js" }\n}\n')

write("agent/.env.example", """SITE=https://latenight.fun
ADMIN_KEY=your-admin-password
INGEST_SECRET=the-ingest-secret-from-server-env
PER_RUN=4
MAX_REHOST_PER_RUN=1
UA=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36
""")

write("agent/sources.json", """[
  {
    "name": "eporner",
    "api": "https://www.eporner.com/api/v2/video/search/",
    "params": { "per_page": "40", "thumbsize": "big", "order": "top-weekly", "format": "json" },
    "listPath": ["videos"],
    "map": { "id": "id", "title": "title", "thumb": "default_thumb.src", "duration": "length_sec", "embed": "embed_url", "page": "url" }
  }
]
""")

write("agent/lib.js", """const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function env() {
  const out = {};
  const file = path.join(__dirname, '.env');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\\r?\\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m) out[m[1]] = m[2];
    }
  }
  return { ...out, ...process.env };
}
const E = env();

function dig(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}

function sh(bin, args, opts = {}) {
  return execFileSync(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, ...opts });
}

function phash(file) {
  try {
    const raw = sh('ffmpeg', ['-v', 'quiet', '-i', file, '-vf', 'scale=32:32,format=gray',
      '-frames:v', '1', '-f', 'rawvideo', '-']);
    let bits = '';
    for (let i = 0; i < raw.length; i += 1) bits += (raw[i] > 127 ? '1' : '0');
    return require('crypto').createHash('sha1').update(bits).digest('hex').slice(0, 24);
  } catch { return null; }
}

function pickFrames(file, outDir, count = 3) {
  const dur = Number(sh('ffprobe', ['-v', 'quiet', '-show_entries', 'format=duration',
    '-of', 'csv=p=0', file]).toString().trim()) || 0;
  if (dur < 5) throw new Error('too short');
  const frames = [];
  for (let i = 1; i <= count; i += 1) {
    const t = (dur * (0.2 + (0.5 / count) * i)).toFixed(2);
    const out = path.join(outDir, `f${i}.jpg`);
    sh('ffmpeg', ['-v', 'quiet', '-ss', t, '-i', file, '-frames:v', '1',
      '-vf', 'scale=-2:720', '-q:v', '3', out]);
    frames.push(out);
  }
  return frames;
}

function thumbFrom(file, out) {
  sh('ffmpeg', ['-v', 'quiet', '-ss', '00:00:03', '-i', file, '-frames:v', '1',
    '-vf', 'scale=-2:720', '-q:v', '2', out]);
}

function transcode(file, out, watermark) {
  const vf = 'scale=-2:720' + (watermark
    ? `,drawtext=text='${watermark}':fontsize=22:fontcolor=white@0.5:x=w-tw-24:y=h-th-24` : '');
  sh('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vf', vf, '-c:v', 'libx264',
    '-preset', 'veryfast', '-crf', '23', '-maxrate', '2200k', '-bufsize', '4400k',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', out]);
}

async function api(method, url, body, headers = {}) {
  const r = await fetch(`${E.SITE}${url}`, {
    method,
    headers: { 'x-admin-key': E.ADMIN_KEY, 'x-ingest-secret': E.INGEST_SECRET, ...headers },
    body,
  });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { ok: r.ok, status: r.status, data };
}

module.exports = { E, dig, sh, phash, pickFrames, thumbFrom, transcode, api };
""")

write("agent/index.js", """const fs = require('fs');
const os = require('os');
const path = require('path');
const { E, dig, sh, phash, pickFrames, thumbFrom, transcode, api } = require('./lib');

const STATE = path.join(__dirname, 'state');
fs.mkdirSync(STATE, { recursive: true });
const SEEN = path.join(STATE, 'seen.json');
const seen = fs.existsSync(SEEN) ? JSON.parse(fs.readFileSync(SEEN, 'utf8')) : {};
const saveSeen = () => fs.writeFileSync(SEEN, JSON.stringify(seen, null, 2));

const UA = E.UA || 'Mozilla/5.0 (compatible; latenight-agent/1.0)';
const PER_RUN = Number(E.PER_RUN || 4);
const MAX_REHOST = Number(E.MAX_REHOST_PER_RUN || 1);

async function discover(src) {
  const url = new URL(src.api);
  for (const [k, v] of Object.entries(src.params)) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${src.name} ${r.status}`);
  const json = await r.json();
  const list = dig(json, src.listPath.join('.')) || [];
  return list.map((item) => {
    const o = { source: src.name };
    for (const [key, dotted] of Object.entries(src.map)) o[key] = dig(item, dotted);
    o.page = o.page ? new URL(o.page, src.api).toString() : null;
    return o;
  }).filter((o) => o.id && o.page);
}

async function runOne(item, rehost) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lnf-'));
  try {
    sh('yt-dlp', ['-q', '--no-warnings', '-f', 'bv[height<=1080]+ba/b[height<=1080]/b',
      '--merge-output-format', 'mp4', '-o', path.join(dir, 'src.%(ext)s'),
      '--retries', '4', '--fragment-retries', '4', '--ratelimit', '8M', item.page]);
    const src = fs.readdirSync(dir).find((f) => f.startsWith('src.'));
    if (!src) throw new Error('download produced nothing');
    const file = path.join(dir, src);

    const thumb = path.join(dir, 'thumb.jpg');
    thumbFrom(file, thumb);

    const frames = pickFrames(file, dir, 3);
    const meta = await api('POST', '/api/admin/describe', JSON.stringify({
      frames: frames.map((f) => `data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}`),
      filename: path.basename(item.page),
      title: item.title || '',
    }), { 'Content-Type': 'application/json' });

    const body = new FormData();
    body.set('source', item.source);
    body.set('sourceId', String(item.id));
    body.set('embedUrl', item.embed || '');
    body.set('title', meta.data?.title || item.title || 'Untitled');
    body.set('description', meta.data?.description || '');
    body.set('tags', (meta.data?.tags || []).join(','));
    body.set('categories', (meta.data?.categories || []).join(','));
    body.set('duration', String(Number(item.duration) || 0));
    const h = phash(file); if (h) body.set('phash', h);
    body.set('thumbnail', new Blob([fs.readFileSync(thumb)], { type: 'image/jpeg' }), 'thumb.jpg');

    if (rehost) {
      const out = path.join(dir, '720.mp4');
      transcode(file, out, E.WATERMARK || 'latenight.fun');
      body.set('video', new Blob([fs.readFileSync(out)], { type: 'video/mp4' }), '720.mp4');
    }

    const res = await api('POST', '/api/ingest', body);
    if (res.data?.duplicate) return console.log(`  dup  ${item.id}`);
    if (!res.ok) throw new Error(`ingest ${res.status} ${JSON.stringify(res.data).slice(0, 160)}`);
    console.log(`  ok   ${res.data.slug || res.data.id} ${res.data.mode}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

(async () => {
  if (!E.SITE || !E.INGEST_SECRET) { console.error('missing SITE or INGEST_SECRET in agent/.env'); process.exit(1); }
  const sources = JSON.parse(fs.readFileSync(path.join(__dirname, 'sources.json'), 'utf8'));
  let taken = 0, rehosted = 0;
  for (const src of sources) {
    let items = [];
    try { items = await discover(src); } catch (e) { console.error(`${src.name}: ${e.message}`); continue; }
    for (const item of items) {
      if (taken >= PER_RUN) break;
      const key = `${item.source}:${item.id}`;
      if (seen[key]) continue;
      const rehost = rehosted < MAX_REHOST;
      console.log(`${key}${rehost ? ' [rehost]' : ' [embed]'}`);
      try {
        await runOne(item, rehost);
        seen[key] = Date.now(); saveSeen();
        taken += 1; if (rehost) rehosted += 1;
      } catch (e) { console.error(`  fail ${e.message}`); }
    }
  }
  console.log(`done: ${taken} handled, ${rehosted} re-hosted`);
})();
""")

write("agent/README.md", """# latenight agent

Needs `yt-dlp`, `ffmpeg` and `ffprobe` on PATH.
