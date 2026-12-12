/*
 * GTA IV on the Web, hosted edition: the page's side.
 *
 * Runs before the game page's own scripts. It starts the service worker
 * (sw.js, which gives the page the cross-origin isolation the engine needs),
 * shows a start screen where the player picks their own disc image and Title
 * Update 8 from their computer (or a USB stick), answers the service worker's
 * requests for bytes of those files, and only then loads the engine
 * (gta4.js, gameinput.js, demo.js), which the build took out of the page.
 *
 * GPL-3.0, like the port it carries.
 */
(() => {
  const DISC_SIZE = 7835492352;
  const UPDATE_NAME = 'TU_1A581VI_000000K000000.0000000000205';
  const UPDATE_SIZE = 3715072;
  const ENGINE = ['gta4.js', 'gameinput.js', 'demo.js'];
  const picked = { iso: null, tu8: null };

  // ---- 1. The service worker, and cross-origin isolation through it ----
  if (!('serviceWorker' in navigator)) {
    addEventListener('DOMContentLoaded', () => fatal('This browser has no service workers (a private window, or an old browser). Use Chrome or Edge in a normal window.'));
    return;
  }
  const swReady = navigator.serviceWorker.register('sw.js', { scope: './' }).then(() => navigator.serviceWorker.ready);
  swReady.then(() => {
    if (navigator.serviceWorker.controller && self.crossOriginIsolated) {
      sessionStorage.removeItem('gta4-reloads');
      return;
    }
    // (the first visit isn't under the worker yet: once more, now it is)
    const tries = +(sessionStorage.getItem('gta4-reloads') || 0);
    if (tries < 2) {
      sessionStorage.setItem('gta4-reloads', String(tries + 1));
      location.reload();
    }
  }).catch((e) => addEventListener('DOMContentLoaded', () => fatal('The service worker could not start: ' + e)));

  // The worker asks for bytes of the picked files: read them and hand them over.
  navigator.serviceWorker.addEventListener('message', async (e) => {
    if (!e.data || e.data.type !== 'gta4-read' || !e.ports[0]) return;
    const port = e.ports[0];
    const file = picked[e.data.name];
    if (!file) { port.postMessage({ missing: true }); return; }
    const size = file.size;
    const start = Math.min(e.data.start, size);
    const end = e.data.end < 0 || e.data.end >= size ? size - 1 : e.data.end;
    if (start > end) { port.postMessage({ size, start, end, buffer: new ArrayBuffer(0) }); return; }
    try {
      const buffer = await file.slice(start, end + 1).arrayBuffer();
      port.postMessage({ size, start, end, buffer }, [buffer]);
    } catch (err) {
      // (the file went away: the USB stick was pulled out, or the file moved)
      port.postMessage({ missing: true });
    }
  });
  navigator.serviceWorker.startMessages && navigator.serviceWorker.startMessages();

  // ---- 2. What this browser and computer have ----
  function hasMemory64() {
    // (a module with one 64-bit memory)
    try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 5, 3, 1, 4, 0])); }
    catch (e) { return false; }
  }
  async function opfsRoot() {
    try { return await navigator.storage.getDirectory(); } catch (e) { return null; }
  }
  async function installed() {
    const root = await opfsRoot();
    if (!root) return false;
    try {
      const game = await root.getDirectoryHandle('game');
      await game.getFileHandle('default.xex');
      return true;
    } catch (e) { return false; }
  }
  const gb = (bytes) => (bytes / 2 ** 30).toFixed(1) + ' GB';

  // ---- 3. The start screen ----
  const css = `
  #gta4-start{position:fixed;inset:0;z-index:2147483000;overflow:auto;background:radial-gradient(ellipse at top,#2a2418,#0b0b0b 70%);
    color:#ddd;font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;display:flex;justify-content:center;padding:32px 16px}
  #gta4-start .card{max-width:620px;width:100%}
  #gta4-start h1{font:700 34px/1.1 Oswald,Impact,system-ui,sans-serif;letter-spacing:.5px;margin:0 0 4px;color:#fff}
  #gta4-start .sub{color:#aaa;margin:0 0 22px}
  #gta4-start section{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);border-radius:10px;padding:14px 16px;margin:0 0 14px}
  #gta4-start h2{font-size:13px;text-transform:uppercase;letter-spacing:1.2px;color:#f0b030;margin:0 0 10px}
  #gta4-start ul{list-style:none;margin:0;padding:0}
  #gta4-start li{margin:4px 0}
  #gta4-start .ok::before{content:'✓ ';color:#6c6}
  #gta4-start .bad::before{content:'✗ ';color:#e55}
  #gta4-start .warn::before{content:'! ';color:#f0b030;font-weight:700}
  #gta4-start label.pick{display:flex;gap:10px;align-items:center;margin:8px 0;cursor:pointer}
  #gta4-start label.pick span.name{flex:1;color:#aaa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #gta4-start label.pick b{display:inline-block;min-width:118px;padding:7px 10px;border-radius:6px;background:#333;color:#fff;text-align:center;font-weight:600}
  #gta4-start input[type=file]{display:none}
  #gta4-start button{font:600 15px system-ui,sans-serif;border:0;border-radius:8px;padding:11px 18px;cursor:pointer;margin:4px 8px 4px 0}
  #gta4-start button.primary{background:#f0b030;color:#111;font-size:17px;padding:13px 28px}
  #gta4-start button.quiet{background:#333;color:#ddd}
  #gta4-start button:disabled{opacity:.4;cursor:default}
  #gta4-start .note{color:#999;font-size:13px;margin:6px 0 0}
  #gta4-start .msg{min-height:1.4em;margin:6px 0 0;color:#f0b030}
  #gta4-start a{color:#f0b030}`;

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }
  let screen;
  function fatal(text) {
    const box = el(`<div id="gta4-start"><div class="card"><h1>GTA IV on the Web</h1><section><p class="bad"></p></section></div></div>`);
    box.querySelector('p').textContent = text;
    document.body.appendChild(box);
  }

  async function show() {
    document.head.appendChild(el(`<style>${css}</style>`));
    screen = el(`
<div id="gta4-start"><div class="card">
  <h1>GTA IV on the Web</h1>
  <p class="sub">The Xbox 360 game, recompiled to WebAssembly and drawn with WebGPU, played from your own copy of the disc.</p>
  <section><h2>This computer</h2><ul id="gta4-checks"><li>Checking…</li></ul></section>
  <section>
    <h2>Your game files</h2>
    <p id="gta4-state">…</p>
    <label class="pick"><b>Disc image…</b><span class="name" id="gta4-iso-name">GTA IV (USA) Xbox 360 .iso</span>
      <input type="file" id="gta4-iso" accept=".iso"></label>
    <label class="pick"><b>Title Update 8…</b><span class="name" id="gta4-tu8-name">${UPDATE_NAME}</span>
      <input type="file" id="gta4-tu8"></label>
    <p class="note">The files stay on your computer: the game reads them from here and installs into this browser (about 8 GB) the first time.</p>
  </section>
  <button class="primary" id="gta4-play" disabled>Play</button>
  <p class="msg" id="gta4-msg"></p>
  <section>
    <h2>Offline and storage</h2>
    <button class="quiet" id="gta4-offline">Save the site for offline</button>
    <button class="quiet" id="gta4-remove" hidden>Remove the installed game</button>
    <p class="note" id="gta4-offline-note">Saves the game's code (about 120 MB) in this browser, so it starts later with no internet. Saves stay when you remove the game.</p>
  </section>
  <p class="note">Unofficial fan project, not affiliated with Rockstar Games or Take-Two. No game files are included.
  Web port by itzzace, built on Liberty Recompiled, LibertyRecompAndroid, the PS5 port and ReXGlue (GPL-3.0).
  <a href="https://github.com/itzzace/gta4-web" target="_blank" rel="noopener">Source</a></p>
</div></div>`);
    document.body.appendChild(screen);
    const $ = (id) => screen.querySelector('#' + id);
    const msg = (text) => { $('gta4-msg').textContent = text; };

    // The checks.
    const checks = [];
    const add = (cls, text) => checks.push(`<li class="${cls}">${text}</li>`);
    let canRun = true;
    let gpuOk = false;
    if (navigator.gpu) {
      try { gpuOk = !!(await navigator.gpu.requestAdapter()); } catch (e) {}
    }
    add(gpuOk ? 'ok' : 'bad', gpuOk ? 'WebGPU' : 'No WebGPU: use Chrome or Edge, with graphics drivers up to date');
    canRun = canRun && gpuOk;
    const m64 = hasMemory64();
    add(m64 ? 'ok' : 'bad', m64 ? '64-bit WebAssembly' : 'No 64-bit WebAssembly (memory64): update Chrome or Edge');
    canRun = canRun && m64;
    await swReady.catch(() => {});
    const iso = self.crossOriginIsolated;
    add(iso ? 'ok' : 'bad', iso ? 'Cross-origin isolation (threads)' : 'Not cross-origin isolated yet: reload the page');
    canRun = canRun && iso;
    if (navigator.deviceMemory) {
      const mem = navigator.deviceMemory;
      add(mem >= 8 ? 'warn' : 'bad', `${mem >= 8 ? 'At least' : 'About'} ${mem} GB of memory (the game wants about 8 GB free: close other tabs and programs)`);
    }
    let free = 0;
    try {
      const { quota = 0, usage = 0 } = await navigator.storage.estimate();
      free = quota - usage;
      add(free > 9 * 2 ** 30 ? 'ok' : 'warn', `${gb(free)} of browser storage free (the install needs about 8 GB)`);
    } catch (e) {}
    $('gta4-checks').innerHTML = checks.join('');

    // The install, and the files.
    let isInstalled = await installed();
    const refresh = () => {
      $('gta4-state').textContent = isInstalled
        ? 'Installed in this browser. You only need the files again to reinstall.'
        : 'Not installed in this browser yet. Pick your USA Xbox 360 disc image and its Title Update 8.';
      $('gta4-remove').hidden = !isInstalled;
      $('gta4-play').disabled = !canRun || !(isInstalled || (picked.iso && picked.tu8));
    };
    const pick = (input, name, label, size, what) => {
      $(input).addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        picked[name] = file;
        $(label).textContent = file.name + ' (' + gb(file.size) + ')';
        msg(file.size === size ? '' : `${file.name} is ${file.size.toLocaleString()} bytes; ${what} is ${size.toLocaleString()}. Another edition or a bad copy may not work.`);
        refresh();
      });
    };
    pick('gta4-iso', 'iso', 'gta4-iso-name', DISC_SIZE, 'the USA disc');
    pick('gta4-tu8', 'tu8', 'gta4-tu8-name', UPDATE_SIZE, 'Title Update 8');
    refresh();

    $('gta4-remove').addEventListener('click', async (e) => {
      const button = e.target;
      if (!button.dataset.sure) {
        button.dataset.sure = '1';
        button.textContent = 'Click again to remove it';
        return;
      }
      button.disabled = true;
      try {
        await (await opfsRoot()).removeEntry('game', { recursive: true });
        msg('Removed. Your saves are still here.');
      } catch (err) { msg('Could not remove it: ' + err); }
      isInstalled = await installed();
      button.disabled = false; delete button.dataset.sure; button.textContent = 'Remove the installed game';
      refresh();
    });

    $('gta4-offline').addEventListener('click', async (e) => {
      const button = e.target;
      button.disabled = true;
      const note = $('gta4-offline-note');
      try {
        const files = await (await fetch('files.json', { cache: 'no-cache' })).json();
        let done = 0, failed = 0;
        const queue = files.slice();
        const worker = async () => {
          while (queue.length) {
            const file = queue.shift();
            try { const r = await fetch(file); if (!r.ok) failed++; await r.arrayBuffer(); } catch (err) { failed++; }
            done++;
            if (done % 20 === 0 || done === files.length) note.textContent = `Saving for offline: ${done} / ${files.length} files…`;
          }
        };
        await Promise.all(Array.from({ length: 6 }, worker));
        note.textContent = failed ? `Saved, but ${failed} files failed: try again while online.` : 'Saved: this site now starts without internet in this browser.';
      } catch (err) {
        note.textContent = 'Could not save for offline: ' + err;
      }
      button.disabled = false;
    });

    $('gta4-play').addEventListener('click', async () => {
      $('gta4-play').disabled = true;
      // (asks the browser not to clear the 8 GB install when space runs low)
      try { await navigator.storage.persist(); } catch (e) {}
      screen.remove();
      for (const src of ENGINE) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = src;
          script.onload = resolve;
          script.onerror = () => reject(new Error('could not load ' + src));
          document.body.appendChild(script);
        });
      }
    });
  }

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', show);
  else show();
})();
