// Merges local stock videos into the live site without deleting videos already on the server.
const fs = require('fs');
const path = require('path');

const stockDir = process.argv[2];
const appDir = process.argv[3];
if (!stockDir || !appDir) {
  console.error('Usage: node merge-stock.js STOCK_DIR APP_DIR');
  process.exit(1);
}

const catalogFile = path.join(stockDir, 'catalog.json');
const dbFile = path.join(appDir, 'data', 'db.json');
const liveVideoDir = path.join(appDir, 'uploads', 'videos');
const liveThumbDir = path.join(appDir, 'uploads', 'thumbs');
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
fs.mkdirSync(liveVideoDir, { recursive: true });
fs.mkdirSync(liveThumbDir, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
let db;
try { db = JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch { db = { videos: [], categories: [] }; }
if (!Array.isArray(db.videos)) db.videos = [];
if (!Array.isArray(db.categories)) db.categories = [];

function copyIfNeeded(from, to) {
  if (!from || !fs.existsSync(from)) return false;
  if (!fs.existsSync(to)) fs.copyFileSync(from, to);
  return true;
}

let added = 0;
let updated = 0;
for (const name of catalog.categories || []) {
  if (name && !db.categories.includes(name)) db.categories.push(name);
}
for (const video of catalog.videos || []) {
  if (!video?.id || !video.file) continue;
  const copied = copyIfNeeded(path.join(stockDir, 'videos', video.file), path.join(liveVideoDir, video.file));
  if (!copied) {
    console.log('Skipped missing file for', video.title || video.id);
    continue;
  }
  if (video.thumbnail) copyIfNeeded(path.join(stockDir, 'thumbs', video.thumbnail), path.join(liveThumbDir, video.thumbnail));
  const existing = db.videos.find((item) => item.id === video.id);
  if (!existing) {
    db.videos.push(video);
    added++;
  } else {
    existing.title = video.title;
    existing.description = video.description;
    existing.category = video.category;
    existing.tags = video.tags;
    existing.duration = video.duration;
    existing.file = video.file;
    existing.mime = video.mime;
    existing.size = video.size;
    existing.thumbnail = video.thumbnail;
    updated++;
  }
}

const tmp = dbFile + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
fs.renameSync(tmp, dbFile);
console.log(`Stock merged. Added ${added}, updated ${updated}, live videos now ${db.videos.length}.`);
