/*
 * GTA IV on the Web, hosted edition: the service worker.
 *
 * The upstream release runs from a small Python server on your own computer
 * (serve.py). This worker does that server's jobs inside the browser, so the
 * same build can be put on any static host (GitHub Pages, Cloudflare Pages,
 * Netlify) and played from a website:
 *
 *  - Adds the cross-origin isolation headers (COOP / COEP / CORP) that
 *    shared-memory WebAssembly needs, which static hosts usually can't send.
 *  - Lets the site live in a subfolder (user.github.io/repo/): the engine asks
 *    for absolute paths (/iso/..., /prompts/..., /app0/...), mapped here into
 *    the site's folder.
 *  - Answers /iso/gta4.iso and /iso/tu8 (with byte ranges) from the disc image
 *    and title update the player picked on the page. They never leave the
 *    computer: the page reads the bytes asked for and hands them over.
 *  - Answers the server's /host/... questions (an empty install folder) and
 *    takes /upload/... (developer captures) without keeping anything.
 *  - Puts files over the static hosts' size limits back together (split.json).
 *  - Keeps every site file in the browser's cache, so the game also starts
 *    with no internet once the site has been opened (and saved for offline).
 *
 * GPL-3.0, like the port it carries.
 */

const VERSION = '__VERSION__';
const CACHE = 'gta4-site-' + VERSION;
const BASE = new URL(self.registration.scope).pathname; // e.g. "/" or "/gta4-web-online/"

let splitTable = null; // { "gta4.wasm": { parts: [...], type: "application/wasm" } }

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // The page and the files needed to tell what's what, cached up front.
    const cache = await caches.open(CACHE);
    await cache.addAll([BASE, BASE + 'split.json', BASE + 'files.json']).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('gta4-site-') && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

function isolated(response, rel = '') {
  const headers = new Headers(response.headers);
  // (some hosts send .wgsl, .otf and the like as octet-stream or nothing)
  const type = headers.get('Content-Type') || '';
  if (rel && (!type || type.startsWith('application/octet-stream'))) headers.set('Content-Type', typeOf(rel));
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function plain(status, text = '', type = 'text/plain; charset=utf-8') {
  // (a 204 may not have a body, not even an empty one)
  return isolated(new Response(status === 204 ? null : text, { status, headers: { 'Content-Type': type } }));
}

const TYPES = {
  wasm: 'application/wasm', js: 'text/javascript', html: 'text/html; charset=utf-8',
  json: 'application/json', wgsl: 'text/plain; charset=utf-8', txt: 'text/plain; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', mp3: 'audio/mpeg', ogg: 'audio/ogg',
  ttf: 'font/ttf', otf: 'font/otf', css: 'text/css',
};
function typeOf(path) {
  return TYPES[path.split('.').pop().toLowerCase()] || 'application/octet-stream';
}

// A site file: from the cache, or the network (and then kept). Whole files
// only: a Range header is answered with the whole file, which the engine's
// fetch backend accepts.
async function siteFile(rel, { networkFirst = false } = {}) {
  const url = new URL(BASE + rel, self.location.origin).toString();
  const cache = await caches.open(CACHE);
  if (!networkFirst) {
    const hit = await cache.match(url);
    if (hit) return hit;
  }
  try {
    const response = await fetch(url, { cache: 'no-cache' });
    if (response.ok) {
      await cache.put(url, response.clone());
      return response;
    }
    if (networkFirst) return (await cache.match(url)) || response;
    return response;
  } catch (e) {
    const hit = await cache.match(url);
    if (hit) return hit;
    throw e;
  }
}

async function splits() {
  if (splitTable) return splitTable;
  try {
    const response = await siteFile('split.json');
    splitTable = response.ok ? await response.json() : {};
  } catch (e) {
    splitTable = {};
  }
  return splitTable;
}

// A file stored in parts (over a host's size limit): the parts, joined.
async function joined(entry) {
  const blobs = [];
  for (const part of entry.parts) {
    const response = await siteFile(part);
    if (!response.ok) throw new Error(part + ': HTTP ' + response.status);
    blobs.push(await response.blob());
  }
  const blob = new Blob(blobs, { type: entry.type });
  return new Response(blob, { status: 200, headers: { 'Content-Type': entry.type, 'Content-Length': String(blob.size) } });
}

// Bytes of a file the player picked, from whichever open page has it.
function askPage(client, name, start, end) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 20000);
    channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
    client.postMessage({ type: 'gta4-read', name, start, end }, [channel.port2]);
  });
}

async function pickedFile(request, name) {
  let start = 0, end = -1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
  if (range && range[1] !== '') {
    start = +range[1];
    end = range[2] !== '' ? +range[2] : -1;
  }
  const windows = await self.clients.matchAll({ type: 'window' });
  for (const client of windows) {
    const answer = await askPage(client, name, start, end);
    if (!answer || answer.missing) continue;
    if (answer.size === 0 || start >= answer.size) {
      return isolated(new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${answer.size}` } }));
    }
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(answer.buffer.byteLength),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };
    if (!range) return isolated(new Response(answer.buffer, { status: 200, headers }));
    headers['Content-Range'] = `bytes ${answer.start}-${answer.end}/${answer.size}`;
    return isolated(new Response(answer.buffer, { status: 206, headers }));
  }
  // (none picked: the game is installed already, or the page says to pick them)
  return plain(404, 'not picked: ' + name);
}

async function hostAnswer(rel) {
  if (rel === 'host/info') return plain(200, 'install\t(your browser)/\n');
  if (rel === 'host/free') {
    let free = 0;
    try {
      const { quota = 0, usage = 0 } = await navigator.storage.estimate();
      free = Math.max(0, quota - usage);
    } catch (e) {}
    return plain(200, free + '\n');
  }
  if (rel.startsWith('host/list/')) return plain(200, '\n');
  return plain(404);
}

async function route(request) {
  const url = new URL(request.url);
  let path = decodeURIComponent(url.pathname);
  // (the engine's absolute paths, put into the site's folder)
  const rel = path.startsWith(BASE) ? path.slice(BASE.length) : path.replace(/^\/+/, '');

  if (request.method === 'POST') {
    // developer captures (audio, screenshots): taken and dropped
    if (rel.startsWith('upload/')) return plain(204);
    return isolated(await fetch(request));
  }
  if (rel === 'iso/gta4.iso') return pickedFile(request, 'iso');
  if (rel === 'iso/tu8') return pickedFile(request, 'tu8');
  if (rel.startsWith('host/')) return hostAnswer(rel);
  if (rel === 'demo-cmd.json') return plain(404);
  if (rel === 'favicon.ico') return plain(204);

  const page = rel === '' || rel === 'index.html';
  const table = await splits();
  if (table[rel]) return isolated(await joined(table[rel]));
  const response = await siteFile(page ? '' : rel, { networkFirst: page });
  if (request.method === 'HEAD') {
    return isolated(new Response(null, { status: response.status, headers: response.headers }), rel);
  }
  return isolated(response, page ? 'index.html' : rel);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; // (none expected; left to the browser)
  event.respondWith(route(event.request).catch((e) => plain(503, 'offline and not saved yet: ' + e)));
});
