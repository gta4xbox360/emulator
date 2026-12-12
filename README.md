# GTA IV on the Web, hosted edition

[itzzace/gta4-web](https://github.com/itzzace/gta4-web), the Xbox 360 GTA IV recompiled to WebAssembly and WebGPU, turned into a **website**. The upstream release has to run from a Python server on your own computer. This version runs from any static host (GitHub Pages, Cloudflare Pages, Netlify). You open the site, pick your own disc image and Title Update 8, and play.

No game files are in this repository or on the website. Each player picks their own files in the browser, and those files never leave their computer.

## Put it online (GitHub Pages)

1. Make a new repository on GitHub and upload everything in this folder to it (keep the `.github` folder).
2. In the repository, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab. The "Build and deploy to GitHub Pages" workflow runs on every push, and you can also start it with **Run workflow**. It downloads the upstream release, builds `site/` and publishes it.
4. The site goes up at `https://<your-name>.github.io/<repository>/`.

On another host, run `python3 build.py` and upload the `site/` folder. No special server settings are needed.

## Play

1. Open the site in **Chrome or Edge** on a computer with about 8 GB of free memory and 9 GB of free disk space.
2. Click **Disc image…** and pick your GTA IV **USA Xbox 360** `.iso` (7,835,492,352 bytes).
3. Click **Title Update 8…** and pick `TU_1A581VI_000000K000000.0000000000205` (3,715,072 bytes).
4. Click **Play**. The first start installs the game into the browser, which takes a few minutes and about 8 GB. After that it starts in seconds, and you don't need the files again.

**Without internet:** while online, click **Save the site for offline** once (about 120 MB). After that the site starts in that browser with no connection. The browser keeps the install and your saves.

Controls, saves, the hub and the FPS counter (F8) work as in the [upstream README](https://github.com/itzzace/gta4-web#play-it).

## How it works

The upstream page expects its server (`serve.py`) to do a few jobs. A service worker (`hosted/sw.js`) does them in the browser instead:

| The server did | Here |
|---|---|
| Sent the COOP/COEP headers that threads (SharedArrayBuffer) need | The service worker adds them to every response, so no host settings are needed |
| Served `/iso/gta4.iso` and `/iso/tu8` with byte ranges from your disk | The service worker asks the page, which reads those bytes from the files you picked |
| Served `/app0/...`, `/prompts/...` and `/iso/aes_key` | Static files in `site/`, with absolute paths mapped into the site's folder (so it works in a subfolder like `/<repository>/`) |
| `/host/...` (an extra install folder) and `/upload/...` (developer captures) | Answered with an empty folder, and uploads are dropped |

`hosted/hosted.js` shows the start screen: the computer checks, the file pickers, and the offline and remove buttons. It loads the engine (`gta4.js`) only once you press Play. `build.py` splits `gta4.wasm` (63 MB) into 20 MiB parts so it fits every host's file size limit, and the service worker joins them back together.

To move to a newer upstream release, change `RELEASE` in `build.py`.

## Credits and license

Web port by [itzzace](https://github.com/itzzace), built on [Liberty Recompiled](https://github.com/OZORDI/LibertyRecomp) (OZORDI), [LibertyRecompAndroid](https://github.com/vaduur/LibertyRecompAndroid) (vaduur), [the PS5 port](https://github.com/elripalda/gta4-ps5) (elripalda) and [ReXGlue](https://github.com/rexglue/rexglue-sdk). Go star them.

GPL-3.0, like the port it builds on (see `LICENSE`). The engine's source is at [itzzace/gta4-web](https://github.com/itzzace/gta4-web). The license doesn't cover the game, its artwork or its music.

*An unofficial fan project, not affiliated with or endorsed by Rockstar Games, Take-Two Interactive or Microsoft. No game files are included: you need your own copy of GTA IV for Xbox 360.*
