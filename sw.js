/* Shelf Life offline helper (service worker).
   - The site itself (page, scripts, icons) is saved on the device, so it opens with no signal.
     The page is always fetched fresh when there is a connection, so updates arrive straight away.
   - Covers and fonts are saved as they're seen, so a shelf you've browsed looks right offline.
   - Google sign-in, the spreadsheet and the book lookups are never saved here; they always go to the network.
   The shelf's books themselves are saved by setup.js (cache "shelf-copies"). */
const VERSION = '62';
const APP = 'shelf-v' + VERSION, AWARDS = 'shelf-awards', COVERS = 'shelf-covers', OPAQUE = 'shelf-covers-o', FONTS = 'shelf-fonts';
const FILES = ['./', './js/import.js?v=' + VERSION, './js/data.js?v=' + VERSION, './js/setup.js?v=' + VERSION, './js/games.js?v=' + VERSION,
  './manifest.json', './icon-192.png', './icon-512.png'];
const MAX_COVERS = 2500, MAX_OPAQUE = 300;

self.addEventListener('install', e => {
  // 'reload' skips the browser's short-term copy, so the saved files are really the newest ones
  e.waitUntil(caches.open(APP).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // only this site's old copies; other sites on the same address keep theirs
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^shelf-v\d/.test(k) && k !== APP).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const scope = new URL(self.registration.scope);
const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), ms))]);

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === scope.origin) {
    if (!url.pathname.startsWith(scope.pathname)) return;
    if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
    if (/\/(js\/[\w-]+\.js|manifest\.json|icon-\d+\.png)$/.test(url.pathname)) { e.respondWith(appFile(req)); return; }
    if (/\/awards\.json$/.test(url.pathname)) { e.respondWith(awardsFile(req)); return; }
    return;
  }
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') { e.respondWith(font(req)); return; }
  if (req.destination === 'image') { e.respondWith(cover(req)); return; }
  // everything else (Google sign-in, Sheets, Open Library and Google Books lookups) goes straight to the network
});

/* The page: fresh from the network when possible (waiting up to 6 seconds on a weak signal), else the saved copy */
async function page(req) {
  const c = await caches.open(APP);
  try {
    // 'no-cache' asks GitHub whether the page changed instead of reusing the browser's 10-minute copy (17.1)
    const r = await timeout(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }), 6000);
    if (r.redirected) return fetch(req);   // a page that moved: let the browser follow it itself
    if (r.ok && !/\/(about|privacy|changes)\.html$/.test(new URL(req.url).pathname)) c.put('./', r.clone());   // v55: the About / Privacy (and What's new) pages are never saved as the app's offline copy
    return r;
  } catch (er) {
    return (await c.match('./')) || (await c.match(req, { ignoreSearch: true })) || Response.error();
  }
}
/* Scripts carry ?v=N, so a saved copy of the same version is always right */
async function appFile(req) {
  const c = await caches.open(APP), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) c.put(req, r.clone());
  return r;
}
/* awards.json (v28): the saved copy straight away, and a fresh copy fetched in the background for next time.
   It's updated a few times a year on its own, without a new site version, so it isn't tied to ?v=N. */
async function awardsFile(req) {
  const c = await caches.open(AWARDS), key = new URL('awards.json', scope).href, hit = await c.match(key);
  const net = fetch(key, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}
async function font(req) {
  const c = await caches.open(FONTS), hit = await c.match(req);
  const net = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}
/* Covers: saved copy first. Tries a normal (CORS) download so the saved copy stays small;
   some image hosts don't allow that, so those are saved as-is, up to a limit. */
let opaqueCount = -1;
const NOCORS = new Set();
async function cover(req) {
  const c = await caches.open(COVERS), o = await caches.open(OPAQUE), hit = (await c.match(req.url)) || (await o.match(req.url));
  if (hit) return hit;
  const host = new URL(req.url).hostname;
  try {
    if (NOCORS.has(host)) throw 0;
    const r = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (r.ok) { c.put(req.url, r.clone()).then(trim).catch(() => {}); }
    return r;
  } catch (er) {
    if (er !== 0 && navigator.onLine) NOCORS.add(host);
    const r = await fetch(req);
    // "?default=false" asks Open Library for a 404 when it has no cover; an opaque copy would hide that, so don't keep it
    if (r.type === 'opaque' && !/default=false/.test(req.url)) {
      if (opaqueCount < 0) opaqueCount = (await o.keys()).length;
      if (opaqueCount < MAX_OPAQUE) { opaqueCount++; o.put(req.url, r.clone()).catch(() => {}); }
    }
    return r;
  }
}
let trimming = false;
async function trim() {
  if (trimming) return; trimming = true;
  try { const c = await caches.open(COVERS), ks = await c.keys(); for (let i = 0; i < ks.length - MAX_COVERS; i++) await c.delete(ks[i]); }
  finally { trimming = false; }
}
