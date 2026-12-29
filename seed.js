// Adds placeholder "demo" cards so you can see the layout without real videos.
// Usage: npm run seed      (add demo cards)
//        npm run unseed    (remove them)
// Restart the server afterwards — it reads data/db.json on start.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = path.join(__dirname, 'data', 'db.json');
const THUMB_DIR = path.join(__dirname, 'uploads', 'thumbs');
fs.mkdirSync(THUMB_DIR, { recursive: true });

let db;
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { db = { videos: [] }; }

// Always clear old demo entries first
for (const v of db.videos.filter((v) => v.demo)) {
  if (v.thumbnail) fs.rmSync(path.join(THUMB_DIR, v.thumbnail), { force: true });
}
db.videos = db.videos.filter((v) => !v.demo);

if (process.argv[2] !== '--remove') {
  const cats = ['Amateur', 'Couples', 'Solo', 'Romantic', 'POV', 'Cosplay', 'Compilation'];
  const words = ['Late Night', 'Weekend', 'Hotel', 'Sunset', 'Rooftop', 'Velvet', 'Neon', 'Lazy Sunday', 'Getaway', 'Midnight', 'Beach House', 'After Party'];
  const nouns = ['Session', 'Rendezvous', 'Encounter', 'Special', 'Story', 'Tape', 'Moments', 'Vibes'];
  const tagPool = ['hd', '4k', 'amateur', 'couple', 'romantic', 'pov', 'cosplay', 'outdoor', 'vintage', 'new'];
  const rand = (a) => a[Math.floor(Math.random() * a.length)];

  for (let i = 0; i < 24; i++) {
    const h1 = Math.floor(Math.random() * 360), h2 = (h1 + 40 + Math.random() * 80) % 360;
    const file = `demo-${crypto.randomBytes(4).toString('hex')}.svg`;
    fs.writeFileSync(path.join(THUMB_DIR, file), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h1},55%,32%)"/><stop offset="1" stop-color="hsl(${h2},60%,18%)"/></linearGradient></defs>
<rect width="640" height="360" fill="url(#g)"/>
<circle cx="${120 + Math.random() * 400}" cy="${80 + Math.random() * 200}" r="${60 + Math.random() * 90}" fill="hsla(${h2},70%,60%,.25)"/>
<polygon points="295,145 295,215 355,180" fill="rgba(255,255,255,.55)"/>
<text x="20" y="340" font-family="sans-serif" font-size="18" fill="rgba(255,255,255,.4)">DEMO</text></svg>`);

    db.videos.push({
      id: crypto.randomBytes(6).toString('hex'),
      title: `${rand(words)} ${rand(nouns)}${Math.random() < 0.4 ? ' – Part ' + (2 + Math.floor(Math.random() * 3)) : ''}`,
      description: 'Placeholder demo entry (no video file).',
      category: rand(cats),
      tags: [...new Set([rand(tagPool), rand(tagPool), rand(tagPool)])],
      duration: 120 + Math.floor(Math.random() * 2400),
      file: 'missing-demo.mp4',
      mime: 'video/mp4',
      size: 0,
      thumbnail: file,
      views: Math.floor(Math.random() ** 3 * 2_500_000),
      likes: Math.floor(Math.random() * 20000),
      dislikes: Math.floor(Math.random() * 1500),
      createdAt: Date.now() - Math.floor(Math.random() * 400 * 86400000),
      demo: true,
    });
  }
}

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
console.log(process.argv[2] === '--remove' ? 'Demo cards removed.' : 'Added 24 demo cards.', 'Restart the server to see the change.');
