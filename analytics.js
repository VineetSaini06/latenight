const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RETAIN_MS = 90 * 24 * 60 * 60 * 1000;
const LIVE_MS = 5 * 60 * 1000;
const SESSION_MS = 30 * 60 * 1000;
const MAX_EVENTS = 200000;
const RANGES = {
  today: () => startOfDay(Date.now()),
  yesterday: () => startOfDay(Date.now()) - 86400000,
  '7d': () => Date.now() - 7 * 86400000,
  '30d': () => Date.now() - 30 * 86400000,
  '90d': () => Date.now() - 90 * 86400000,
  all: () => 0,
};

function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function createAnalytics(dataDir) {
  const eventsFile = path.join(dataDir, 'analytics.jsonl');
  const saltFile = path.join(dataDir, 'analytics-salt');
  fs.mkdirSync(dataDir, { recursive: true });

  let salt = '';
  try { salt = fs.readFileSync(saltFile, 'utf8').trim(); } catch {}
  if (!salt) {
    salt = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(saltFile, salt, { mode: 0o600 });
  }

  let events = loadEvents();
  const recentHits = new Map();

  function loadEvents() {
    if (!fs.existsSync(eventsFile)) return [];
    const cutoff = Date.now() - RETAIN_MS;
    const out = [];
    for (const line of fs.readFileSync(eventsFile, 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const ev = JSON.parse(line);
        if (ev && ev.t >= cutoff) out.push(ev);
      } catch {}
    }
    return out.slice(-MAX_EVENTS);
  }

  function persistAll() {
    const tmp = eventsFile + '.tmp';
    fs.writeFileSync(tmp, events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : ''));
    fs.renameSync(tmp, eventsFile);
  }

  function prune() {
    const cutoff = Date.now() - RETAIN_MS;
    const before = events.length;
    events = events.filter((e) => e.t >= cutoff).slice(-MAX_EVENTS);
    if (events.length !== before) persistAll();
  }

  function hashIp(ip) {
    return crypto.createHash('sha256').update(salt + '|' + String(ip || '')).digest('hex').slice(0, 16);
  }

  function clientIp(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || req.ip || req.socket?.remoteAddress || '';
  }

  function isBot(ua) {
    return /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegram|preview|wget|curl|python-requests|headless|phantom|selenium|puppeteer|playwright|lighthouse|pagespeed|monitor|scrapy/i.test(ua || '');
  }

  function parseUa(ua) {
    const s = String(ua || '');
    const device = /ipad|tablet|playbook|silk/i.test(s) ? 'tablet'
      : /mobi|iphone|android/i.test(s) ? 'mobile' : 'desktop';
    const browser = /edg\//i.test(s) ? 'Edge'
      : /opr\/|opera/i.test(s) ? 'Opera'
      : /chrome|crios/i.test(s) ? 'Chrome'
      : /firefox|fxios/i.test(s) ? 'Firefox'
      : /safari/i.test(s) ? 'Safari'
      : 'Other';
    const os = /windows/i.test(s) ? 'Windows'
      : /android/i.test(s) ? 'Android'
      : /iphone|ipad|ios/i.test(s) ? 'iOS'
      : /mac os/i.test(s) ? 'macOS'
      : /linux/i.test(s) ? 'Linux'
      : 'Other';
    return { device, browser, os };
  }

  function clean(str, max) {
    return String(str || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
  }

  function sourceFromReferrer(ref, host) {
    const raw = clean(ref, 300);
    if (!raw) return { src: 'Direct', ref: '' };
    try {
      const u = new URL(raw);
      const h = u.hostname.replace(/^www\./, '').toLowerCase();
      if (host && (h === host || h.endsWith('.' + host))) return { src: 'Internal', ref: h };
      if (/google\./.test(h)) return { src: 'Google', ref: h };
      if (/bing\./.test(h)) return { src: 'Bing', ref: h };
      if (/yahoo\./.test(h)) return { src: 'Yahoo', ref: h };
      if (/duckduckgo\./.test(h)) return { src: 'DuckDuckGo', ref: h };
      if (/yandex\./.test(h)) return { src: 'Yandex', ref: h };
      if (/facebook\.|fb\./.test(h)) return { src: 'Facebook', ref: h };
      if (/instagram\./.test(h)) return { src: 'Instagram', ref: h };
      if (/twitter\.|x\.com$/.test(h)) return { src: 'X / Twitter', ref: h };
      if (/reddit\./.test(h)) return { src: 'Reddit', ref: h };
      if (/t\.co$/.test(h)) return { src: 'X / Twitter', ref: h };
      if (/youtube\.|youtu\.be$/.test(h)) return { src: 'YouTube', ref: h };
      if (/tiktok\./.test(h)) return { src: 'TikTok', ref: h };
      return { src: h || 'Referral', ref: h };
    } catch {
      return { src: 'Referral', ref: '' };
    }
  }

  function allow(key) {
    const now = Date.now();
    const bucket = recentHits.get(key) || [];
    const fresh = bucket.filter((t) => now - t < 60000);
    if (fresh.length >= 80) { recentHits.set(key, fresh); return false; }
    fresh.push(now);
    recentHits.set(key, fresh);
    if (recentHits.size > 5000) {
      for (const [k, times] of recentHits) {
        if (!times.some((t) => now - t < 60000)) recentHits.delete(k);
      }
    }
    return true;
  }

  const genuineSeen = new Map();
  function alreadyCounted(key, windowMs) {
    const now = Date.now();
    const prev = genuineSeen.get(key) || 0;
    if (now - prev < windowMs) return true;
    genuineSeen.set(key, now);
    if (genuineSeen.size > 20000) {
      for (const [item, t] of genuineSeen) if (now - t > windowMs) genuineSeen.delete(item);
    }
    return false;
  }

  function track(req, body) {
    const ua = String(req.headers['user-agent'] || '');
    if (isBot(ua)) return { ok: true, ignored: true };
    if (body?.genuine !== true && body?.type !== 'ping') return { ok: true, ignored: true };

    const ipHash = hashIp(clientIp(req));
    if (!allow(ipHash)) return { ok: false, error: 'Too many requests' };

    const type = ['page', 'ping', 'search', 'play'].includes(body?.type) ? body.type : 'page';
    const vid = clean(body?.vid, 64) || ipHash;
    const sid = clean(body?.sid, 64) || vid;
    const pathName = clean(body?.path, 180) || '/';
    if (type === 'page' && alreadyCounted(`page|${vid}|${pathName}`, 30 * 60 * 1000)) return { ok: true, ignored: true };
    if (type === 'play' && alreadyCounted(`play|${vid}|${clean(body?.videoId, 32)}`, 30 * 60 * 1000)) return { ok: true, ignored: true };
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
    const { src, ref } = sourceFromReferrer(body?.referrer, host);
    const parsed = parseUa(ua);
    const ev = {
      t: Date.now(),
      type,
      vid,
      sid,
      ip: ipHash,
      path: clean(body?.path, 180) || '/',
      title: clean(body?.title, 150),
      src,
      ref,
      device: parsed.device,
      browser: parsed.browser,
      os: parsed.os,
      tz: clean(body?.tz, 60) || 'Unknown',
      lang: clean(body?.lang, 16) || 'Unknown',
      q: type === 'search' ? clean(body?.q, 80).toLowerCase() : '',
      videoId: clean(body?.videoId, 32),
      dur: Math.max(0, Math.min(86400, Number(body?.dur) || 0)),
    };
    if (ev.src === 'Internal') ev.src = 'Direct';
    events.push(ev);
    fs.appendFileSync(eventsFile, JSON.stringify(ev) + '\n');
    if (events.length > MAX_EVENTS || events.length % 500 === 0) prune();
    return { ok: true };
  }

  function stampHour(t) {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:00`;
  }

  function uniqueEvents(list, keyFn) {
    const seen = new Set();
    const out = [];
    for (const e of list) {
      const key = keyFn(e);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(e);
    }
    return out;
  }

  function stampDay(t) {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function fillSeries(seriesMap, from, to, hourly) {
    const start = from || (seriesMap.size ? Math.min(...[...seriesMap.keys()].map((k) => new Date(k.replace(' ', 'T')).getTime())) : Date.now());
    const end = Math.min(to - 1, Date.now());
    const step = hourly ? 3600000 : 86400000;
    const out = [];
    let cursor = hourly ? new Date(start) : new Date(startOfDay(start));
    if (hourly) cursor.setMinutes(0, 0, 0);
    while (cursor.getTime() <= end) {
      const key = hourly ? stampHour(cursor.getTime()) : stampDay(cursor.getTime());
      const row = seriesMap.get(key);
      out.push({ t: key, pageviews: row ? row.pageviews : 0, visitors: row ? row.visitors.size : 0 });
      cursor = new Date(cursor.getTime() + step);
    }
    return out.length ? out : [...seriesMap.values()]
      .sort((a, b) => a.t.localeCompare(b.t))
      .map((r) => ({ t: r.t, pageviews: r.pageviews, visitors: r.visitors.size }));
  }

  function rangeBounds(range) {
    const key = RANGES[range] ? range : '7d';
    const from = RANGES[key]();
    const to = key === 'yesterday' ? startOfDay(Date.now()) : Date.now() + 1;
    return { key, from, to };
  }

  function topMap(map, limit = 12) {
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
      .slice(0, limit)
      .map(([name, count]) => ({ name, count }));
  }

  function bump(map, key, n = 1) {
    if (!key) return;
    map.set(key, (map.get(key) || 0) + n);
  }

  function report(range, videos) {
    prune();
    const { key, from, to } = rangeBounds(range);
    const inRange = events.filter((e) => e.t >= from && e.t < to);
    const pages = uniqueEvents(inRange.filter((e) => e.type === 'page'), (e) => `${e.vid}|${e.path}|${stampDay(e.t)}`);
    const firstSeen = new Map();
    for (const e of events) {
      if (!firstSeen.has(e.vid) || e.t < firstSeen.get(e.vid)) firstSeen.set(e.vid, e.t);
    }

    const visitors = new Set(pages.map((e) => e.vid));
    const sessions = new Map();
    for (const e of inRange) {
      if (!sessions.has(e.sid)) sessions.set(e.sid, []);
      sessions.get(e.sid).push(e);
    }

    let bounce = 0;
    let durationSum = 0;
    let durationCount = 0;
    for (const list of sessions.values()) {
      list.sort((a, b) => a.t - b.t);
      const pageCount = list.filter((e) => e.type === 'page').length;
      if (pageCount <= 1) bounce++;
      const pingDur = Math.max(0, ...list.map((e) => e.dur || 0));
      const span = Math.round((list[list.length - 1].t - list[0].t) / 1000);
      const dur = Math.max(pingDur, span);
      if (dur > 0) { durationSum += dur; durationCount++; }
    }

    const pageMap = new Map();
    const pageVisitors = new Map();
    for (const e of pages) {
      bump(pageMap, e.path);
      if (!pageVisitors.has(e.path)) pageVisitors.set(e.path, new Set());
      pageVisitors.get(e.path).add(e.vid);
    }

    const srcMap = new Map();
    const deviceMap = new Map();
    const browserMap = new Map();
    const osMap = new Map();
    const tzMap = new Map();
    const langMap = new Map();
    const searchMap = new Map();
    const seenSession = new Set();
    for (const e of pages) {
      if (seenSession.has(e.sid)) continue;
      seenSession.add(e.sid);
      bump(srcMap, e.src);
      bump(deviceMap, e.device);
      bump(browserMap, e.browser);
      bump(osMap, e.os);
      bump(tzMap, e.tz);
      bump(langMap, e.lang);
    }
    for (const e of inRange) if (e.type === 'search' && e.q) bump(searchMap, e.q);

    const videoPlays = uniqueEvents(inRange.filter((e) => e.type === 'play'), (e) => `${e.vid}|${e.videoId}|${stampDay(e.t)}`).length;
    const searches = inRange.filter((e) => e.type === 'search').length;
    let returning = 0;
    for (const vid of visitors) if ((firstSeen.get(vid) || 0) < from) returning++;

    const hourly = key === 'today' || key === 'yesterday';
    const seriesMap = new Map();
    for (const e of pages) {
      const d = new Date(e.t);
      const stamp = hourly
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:00`
        : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!seriesMap.has(stamp)) seriesMap.set(stamp, { t: stamp, pageviews: 0, visitors: new Set() });
      const row = seriesMap.get(stamp);
      row.pageviews++;
      row.visitors.add(e.vid);
    }
    const series = fillSeries(seriesMap, from, to, hourly);

    const hours = Array.from({ length: 24 }, () => 0);
    for (const e of pages) hours[new Date(e.t).getHours()]++;

    const now = Date.now();
    const liveEvents = events.filter((e) => now - e.t <= LIVE_MS);
    const liveVisitors = new Set(liveEvents.map((e) => e.vid));
    const livePages = new Map();
    for (const e of liveEvents.filter((x) => x.type === 'page' || x.type === 'ping')) bump(livePages, e.path);

    const videoTitles = new Map((videos || []).map((v) => [v.id, v.title]));
    const playMap = new Map();
    for (const e of uniqueEvents(inRange.filter((e) => e.type === 'play' && e.videoId), (e) => `${e.vid}|${e.videoId}|${stampDay(e.t)}`)) bump(playMap, e.videoId);

    const recent = events.slice(-40).reverse().map((e) => ({
      t: e.t,
      type: e.type,
      path: e.path,
      src: e.src,
      device: e.device,
      tz: e.tz,
    }));

    return {
      range: key,
      live: {
        visitors: liveVisitors.size,
        pages: topMap(livePages, 8),
      },
      totals: {
        pageviews: pages.length,
        visitors: visitors.size,
        sessions: sessions.size,
        bounceRate: sessions.size ? Math.round((bounce / sessions.size) * 1000) / 10 : 0,
        avgDuration: durationCount ? Math.round(durationSum / durationCount) : 0,
        videoPlays,
        searches,
        newVisitors: visitors.size - returning,
        returningVisitors: returning,
      },
      series,
      hours,
      pages: [...pageMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([pathName, views]) => ({ path: pathName, views, visitors: pageVisitors.get(pathName)?.size || 0 })),
      videos: [...playMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([id, plays]) => ({ id, title: videoTitles.get(id) || id, plays })),
      sources: topMap(srcMap),
      devices: topMap(deviceMap),
      browsers: topMap(browserMap),
      systems: topMap(osMap),
      timezones: topMap(tzMap),
      languages: topMap(langMap),
      searches: topMap(searchMap),
      recent,
    };
  }

  function csv(range, videos) {
    const data = report(range, videos);
    const lines = ['time,pageviews,visitors'];
    for (const row of data.series) lines.push(`${row.t},${row.pageviews},${row.visitors}`);
    return lines.join('\n') + '\n';
  }

  return { track, report, csv };
}

module.exports = { createAnalytics };
