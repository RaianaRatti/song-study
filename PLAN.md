# PLAN.md: Tab Audio Relay

A browser extension that links two tabs. You mark one tab as **primary** and one as **secondary**. When the primary tab's audio stops or pauses, the secondary tab resumes playback from where it left off. When the primary tab starts playing again, the secondary tab is paused, again preserving position.

"Deployable via CLI" is interpreted as: the repo builds and packages from the command line with `npm run build` / `npm run package:*`, and installs into Firefox or Chrome from the produced artifact. A standalone CLI process cannot control audio inside a browser tab without an extension, so the extension is the only workable core.

---

## 1. Behavior specification

| Event on primary tab | Action on secondary tab |
| --- | --- |
| Media starts playing | Pause immediately, remember the elements paused |
| Media pauses, ends, or goes silent | After `resumeDelayMs` (default 400 ms), call `play()` on the elements previously paused |
| Media pauses then resumes within the delay window | Resume is cancelled, secondary stays paused |
| Tab closed or navigated | Role cleared, paused-element memory cleared |
| User manually starts the secondary tab | Extension forgets it paused that tab, so it will not fight the user |

Position is preserved because `HTMLMediaElement.pause()` does not reset `currentTime`. Calling `play()` continues from the same offset.

## 2. Technical approach

- **Manifest V3 WebExtension**, one codebase, two build targets (Chrome and Firefox). Chrome uses `background.service_worker`, Firefox uses `background.scripts`. A build script writes the correct `manifest.json` per target.
- **Signal source**: a content script injected into the two chosen tabs listens for `play`, `playing`, `pause`, `ended`, `volumechange` and `emptied` in the capture phase at `document` level. This catches media elements created after page load without polling. Fallback signal for the primary tab is the `tab.audible` flag from `tabs.onUpdated`, used only when no content script signal has ever arrived from that tab.
- **Control**: the content script in the secondary tab calls `pause()` and `play()` on the specific elements it paused.
- **State**: kept in `storage.session` so it survives service worker termination in Chrome and event page suspension in Firefox. Tab IDs are meaningless across restarts, so session storage is the correct scope.
- **Frames**: content scripts are injected with `allFrames: true`. The background records which `frameId` reported playback so commands go to the right frame instead of being broadcast blindly.

## 3. File structure

```
tab-audio-relay/
  package.json
  README.md
  PLAN.md
  manifest.base.json
  scripts/
    build.mjs
    zip.mjs
  src/
    common/
      browser.js
      constants.js
    background/
      state.js
      index.js
    content/
      media-agent.js
    popup/
      popup.html
      popup.css
      popup.js
  icons/
    icon-48.png
    icon-128.png
  dist/            (generated)
    chrome/
    firefox/
    artifacts/
```

---

## Step 1: Repository and build tooling

**Files touched:** `package.json`, `.gitignore`

```bash
mkdir tab-audio-relay && cd tab-audio-relay
git init
npm init -y
npm i -D esbuild web-ext archiver
mkdir -p src/common src/background src/content src/popup scripts icons
```

`package.json`:

```json
{
  "name": "tab-audio-relay",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "node scripts/build.mjs",
    "dev:firefox": "npm run build && web-ext run --source-dir dist/firefox --browser-console",
    "package:firefox": "npm run build && web-ext build --source-dir dist/firefox --artifacts-dir dist/artifacts --overwrite-dest",
    "package:chrome": "npm run build && node scripts/zip.mjs chrome"
  },
  "devDependencies": {
    "archiver": "^7.0.1",
    "esbuild": "^0.23.0",
    "web-ext": "^8.2.0"
  }
}
```

`.gitignore`:

```
node_modules/
dist/
web-ext-artifacts/
```

## Step 2: Manifest base and per-target build

**Files touched:** `manifest.base.json`, `scripts/build.mjs`, `scripts/zip.mjs`

`manifest.base.json`:

```json
{
  "manifest_version": 3,
  "name": "Tab Audio Relay",
  "version": "0.1.0",
  "description": "Resume a secondary tab's audio when the primary tab's audio stops.",
  "permissions": ["tabs", "storage", "scripting"],
  "host_permissions": ["<all_urls>"],
  "action": {
    "default_title": "Tab Audio Relay",
    "default_popup": "popup/popup.html"
  },
  "icons": {
    "48": "icons/icon-48.png",
    "128": "icons/icon-128.png"
  }
}
```

`scripts/build.mjs`:

```js
import { build } from "esbuild";
import { readFile, writeFile, mkdir, rm, cp } from "node:fs/promises";

const TARGETS = ["chrome", "firefox"];

function manifestFor(base, target) {
  const m = structuredClone(base);
  if (target === "chrome") {
    m.background = { service_worker: "background.js" };
  } else {
    m.background = { scripts: ["background.js"] };
    m.browser_specific_settings = {
      gecko: { id: "tab-audio-relay@local", strict_min_version: "115.0" }
    };
  }
  return m;
}

async function buildTarget(base, target) {
  const outdir = `dist/${target}`;
  await rm(outdir, { recursive: true, force: true });
  await mkdir(`${outdir}/popup`, { recursive: true });

  await build({
    entryPoints: {
      background: "src/background/index.js",
      content: "src/content/media-agent.js",
      "popup/popup": "src/popup/popup.js"
    },
    bundle: true,
    format: "iife",
    target: ["chrome110", "firefox115"],
    outdir,
    logLevel: "warning"
  });

  await cp("src/popup/popup.html", `${outdir}/popup/popup.html`);
  await cp("src/popup/popup.css", `${outdir}/popup/popup.css`);
  await cp("icons", `${outdir}/icons`, { recursive: true });
  await writeFile(
    `${outdir}/manifest.json`,
    JSON.stringify(manifestFor(base, target), null, 2)
  );
  console.log(`built ${outdir}`);
}

const base = JSON.parse(await readFile("manifest.base.json", "utf8"));
for (const t of TARGETS) await buildTarget(base, t);
```

`scripts/zip.mjs`:

```js
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import archiver from "archiver";

const target = process.argv[2] ?? "chrome";
await mkdir("dist/artifacts", { recursive: true });

const out = createWriteStream(`dist/artifacts/tab-audio-relay-${target}.zip`);
const zip = archiver("zip", { zlib: { level: 9 } });
zip.pipe(out);
zip.directory(`dist/${target}/`, false);
await zip.finalize();
console.log(`wrote dist/artifacts/tab-audio-relay-${target}.zip`);
```

## Step 3: Shared modules

**Files touched:** `src/common/browser.js`, `src/common/constants.js`

`src/common/browser.js`:

```js
export const api = globalThis.browser ?? globalThis.chrome;
```

`src/common/constants.js`:

```js
export const MSG = {
  MEDIA_STATE: "media-state",
  COMMAND: "command",
  GET_MODEL: "get-model",
  SET_ROLE: "set-role",
  SET_ENABLED: "set-enabled"
};

export const ROLE = { PRIMARY: "primary", SECONDARY: "secondary" };

export const CONFIG = {
  resumeDelayMs: 400,
  reportDebounceMs: 60
};
```

## Step 4: Content script (media agent)

**Files touched:** `src/content/media-agent.js`

Runs in every frame of the primary and secondary tabs. It reports playback state and executes pause/resume commands.

```js
import { api } from "../common/browser.js";
import { MSG, CONFIG } from "../common/constants.js";

if (!window.__tabAudioRelayLoaded) {
  window.__tabAudioRelayLoaded = true;
  init();
}

function init() {
  const seen = new Set();
  const pausedByUs = new Set();
  let lastReported = null;
  let timer = null;

  const isAudible = (el) =>
    el instanceof HTMLMediaElement &&
    !el.paused && !el.ended && !el.muted && el.volume > 0;

  function elements() {
    const found = new Set(seen);
    for (const el of document.querySelectorAll("video, audio")) found.add(el);
    for (const el of found) if (!el.isConnected) found.delete(el);
    return found;
  }

  function report(force = false) {
    const playing = [...elements()].some(isAudible);
    if (!force && playing === lastReported) return;
    lastReported = playing;
    api.runtime
      .sendMessage({ type: MSG.MEDIA_STATE, playing })
      .catch(() => {});
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => report(), CONFIG.reportDebounceMs);
  }

  for (const ev of ["play", "playing", "pause", "ended", "volumechange", "emptied"]) {
    document.addEventListener(
      ev,
      (e) => {
        if (e.target instanceof HTMLMediaElement) seen.add(e.target);
        schedule();
      },
      true
    );
  }

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== MSG.COMMAND) return;

    if (msg.action === "pause") {
      let affected = 0;
      for (const el of elements()) {
        if (isAudible(el)) {
          el.pause();
          pausedByUs.add(el);
          affected++;
        }
      }
      sendResponse({ ok: affected > 0, affected });
      return true;
    }

    if (msg.action === "resume") {
      const targets = [...pausedByUs].filter(
        (el) => el.isConnected && el.paused && !el.ended
      );
      if (targets.length === 0) {
        sendResponse({ ok: false, reason: "nothing-to-resume" });
        return true;
      }
      Promise.allSettled(targets.map((el) => el.play())).then((results) => {
        const ok = results.some((r) => r.status === "fulfilled");
        if (ok) pausedByUs.clear();
        sendResponse({ ok, reason: ok ? null : "autoplay-blocked" });
      });
      return true;
    }

    return true;
  });

  report(true);
}
```

Notes:
- Capture-phase listeners on `document` receive events from elements added later, which is what YouTube, Spotify Web and most SPA players do.
- `pausedByUs` holds only elements this extension paused, so a manual pause by the user in the secondary tab is never undone.

## Step 5: Background state module

**Files touched:** `src/background/state.js`

```js
import { api } from "../common/browser.js";

const KEY = "relayState";
const area = api.storage.session ?? api.storage.local;

const DEFAULT_STATE = {
  enabled: true,
  primaryTabId: null,
  secondaryTabId: null,
  primaryPlaying: false,
  primaryAgentAlive: false,
  secondaryPlayingFrames: [],
  secondaryPausedFrames: [],
  secondaryPausedByUs: false,
  lastError: null
};

export async function getState() {
  const stored = await area.get(KEY);
  return { ...DEFAULT_STATE, ...(stored[KEY] ?? {}) };
}

export async function setState(patch) {
  const next = { ...(await getState()), ...patch };
  await area.set({ [KEY]: next });
  return next;
}
```

## Step 6: Background logic

**Files touched:** `src/background/index.js`

```js
import { api } from "../common/browser.js";
import { MSG, ROLE, CONFIG } from "../common/constants.js";
import { getState, setState } from "./state.js";

let resumeTimer = null;

async function ensureAgent(tabId) {
  try {
    await api.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["content.js"]
    });
  } catch (e) {
    await setState({ lastError: `inject-failed: ${e.message}` });
  }
}

async function send(tabId, message, frameId) {
  try {
    const options = frameId == null ? undefined : { frameId };
    return await api.tabs.sendMessage(tabId, message, options);
  } catch {
    return { ok: false, reason: "no-agent" };
  }
}

function cancelResume() {
  if (resumeTimer) clearTimeout(resumeTimer);
  resumeTimer = null;
}

function scheduleResume() {
  cancelResume();
  resumeTimer = setTimeout(() => {
    resumeTimer = null;
    resumeSecondary();
  }, CONFIG.resumeDelayMs);
}

async function pauseSecondary() {
  const s = await getState();
  if (s.secondaryTabId == null) return;
  const frames = s.secondaryPlayingFrames.length ? s.secondaryPlayingFrames : [null];
  const affected = [];
  for (const frameId of frames) {
    const res = await send(s.secondaryTabId, { type: MSG.COMMAND, action: "pause" }, frameId);
    if (res?.ok) affected.push(frameId);
  }
  await setState({
    secondaryPausedByUs: affected.length > 0,
    secondaryPausedFrames: affected
  });
}

async function resumeSecondary() {
  const s = await getState();
  if (!s.enabled || s.primaryPlaying || s.secondaryTabId == null) return;
  if (!s.secondaryPausedByUs) return;
  const frames = s.secondaryPausedFrames.length ? s.secondaryPausedFrames : [null];
  let ok = false;
  let reason = null;
  for (const frameId of frames) {
    const res = await send(s.secondaryTabId, { type: MSG.COMMAND, action: "resume" }, frameId);
    if (res?.ok) ok = true;
    else reason = res?.reason ?? "unknown";
  }
  await setState({ secondaryPausedByUs: !ok, lastError: ok ? null : reason });
}

async function onMediaState(tabId, frameId, playing) {
  if (tabId == null) return;
  const s = await getState();

  if (tabId === s.secondaryTabId) {
    const set = new Set(s.secondaryPlayingFrames);
    if (playing) set.add(frameId);
    else set.delete(frameId);
    const patch = { secondaryPlayingFrames: [...set] };
    if (playing && !s.primaryPlaying) patch.secondaryPausedByUs = false;
    await setState(patch);
    return;
  }

  if (tabId !== s.primaryTabId) return;
  await setState({ primaryPlaying: playing, primaryAgentAlive: true });
  if (!s.enabled) return;

  if (playing) {
    cancelResume();
    await pauseSecondary();
  } else {
    scheduleResume();
  }
}

async function setRole(role, tabId) {
  const s = await getState();
  const patch = {};
  if (role === ROLE.PRIMARY) {
    if (tabId != null && tabId === s.secondaryTabId) patch.secondaryTabId = null;
    patch.primaryTabId = tabId;
    patch.primaryPlaying = false;
    patch.primaryAgentAlive = false;
  } else {
    if (tabId != null && tabId === s.primaryTabId) patch.primaryTabId = null;
    patch.secondaryTabId = tabId;
    patch.secondaryPlayingFrames = [];
    patch.secondaryPausedFrames = [];
    patch.secondaryPausedByUs = false;
  }
  await setState(patch);
  if (tabId != null) await ensureAgent(tabId);
  return getModel();
}

async function getModel() {
  const s = await getState();
  const tabs = await api.tabs.query({});
  const list = tabs
    .filter((t) => t.audible || t.id === s.primaryTabId || t.id === s.secondaryTabId)
    .map((t) => ({
      id: t.id,
      title: t.title ?? "(untitled)",
      url: t.url ?? "",
      audible: !!t.audible,
      favIconUrl: t.favIconUrl ?? null
    }));
  return { state: s, tabs: list };
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case MSG.MEDIA_STATE:
        await onMediaState(sender.tab?.id, sender.frameId ?? 0, msg.playing);
        return { ok: true };
      case MSG.GET_MODEL:
        return getModel();
      case MSG.SET_ROLE:
        return setRole(msg.role, msg.tabId);
      case MSG.SET_ENABLED:
        await setState({ enabled: !!msg.enabled });
        return getModel();
      default:
        return null;
    }
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ error: String(e) }));
  return true;
});

api.tabs.onRemoved.addListener(async (tabId) => {
  const s = await getState();
  if (s.primaryTabId === tabId) {
    await setState({ primaryTabId: null, primaryPlaying: false, primaryAgentAlive: false });
  }
  if (s.secondaryTabId === tabId) {
    await setState({
      secondaryTabId: null,
      secondaryPausedByUs: false,
      secondaryPlayingFrames: [],
      secondaryPausedFrames: []
    });
  }
});

api.tabs.onUpdated.addListener(async (tabId, info) => {
  const s = await getState();
  if (tabId !== s.primaryTabId && tabId !== s.secondaryTabId) return;

  if (info.status === "complete") {
    await ensureAgent(tabId);
    if (tabId === s.secondaryTabId) {
      await setState({
        secondaryPausedByUs: false,
        secondaryPausedFrames: [],
        secondaryPlayingFrames: []
      });
    }
  }

  // Fallback for primary tabs where no media element events are available,
  // for example Web Audio players. Only used until a real agent signal arrives.
  if (tabId === s.primaryTabId && typeof info.audible === "boolean" && !s.primaryAgentAlive) {
    await setState({ primaryPlaying: info.audible });
    if (!s.enabled) return;
    if (info.audible) {
      cancelResume();
      await pauseSecondary();
    } else {
      scheduleResume();
    }
  }
});
```

Note on service worker lifetime: `resumeTimer` lives in memory. Chrome keeps the worker alive while an event handler is pending and for roughly 30 seconds after, which comfortably covers a 400 ms delay. All durable state is in `storage.session`, so a restart only loses a pending timer, not the pairing.

## Step 7: Popup UI

**Files touched:** `src/popup/popup.html`, `src/popup/popup.css`, `src/popup/popup.js`

`src/popup/popup.html`:

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="popup.css" />
  </head>
  <body>
    <header>
      <span id="status">Loading</span>
      <label><input type="checkbox" id="enabled" /> Enabled</label>
    </header>
    <ul id="tabs"></ul>
    <footer><small id="error"></small></footer>
    <script src="popup.js"></script>
  </body>
</html>
```

`src/popup/popup.css`:

```css
body { width: 380px; margin: 0; font: 13px system-ui, sans-serif; }
header { display: flex; justify-content: space-between; align-items: center;
         padding: 8px 10px; border-bottom: 1px solid #ddd; }
ul { list-style: none; margin: 0; padding: 0; max-height: 380px; overflow-y: auto; }
li { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid #f0f0f0; }
li .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button { border: 1px solid #bbb; background: #fff; border-radius: 4px; padding: 2px 8px; cursor: pointer; }
button.active { background: #2b6cb0; color: #fff; border-color: #2b6cb0; }
footer { padding: 6px 10px; color: #a00; }
```

`src/popup/popup.js`:

```js
import { api } from "../common/browser.js";
import { MSG, ROLE } from "../common/constants.js";

const listEl = document.getElementById("tabs");
const statusEl = document.getElementById("status");
const enabledEl = document.getElementById("enabled");
const errorEl = document.getElementById("error");

const call = (message) => api.runtime.sendMessage(message);

function render(model) {
  const { state, tabs } = model;
  enabledEl.checked = state.enabled;
  statusEl.textContent = state.primaryPlaying ? "Primary playing" : "Primary idle";
  errorEl.textContent = state.lastError ?? "";

  listEl.replaceChildren();
  for (const tab of tabs) {
    const li = document.createElement("li");

    const title = document.createElement("span");
    title.className = "title";
    title.textContent = (tab.audible ? "* " : "") + tab.title;
    title.title = tab.url;

    const p = document.createElement("button");
    p.textContent = "Primary";
    if (state.primaryTabId === tab.id) p.classList.add("active");
    p.onclick = async () => {
      const next = state.primaryTabId === tab.id ? null : tab.id;
      render(await call({ type: MSG.SET_ROLE, role: ROLE.PRIMARY, tabId: next }));
    };

    const s = document.createElement("button");
    s.textContent = "Secondary";
    if (state.secondaryTabId === tab.id) s.classList.add("active");
    s.onclick = async () => {
      const next = state.secondaryTabId === tab.id ? null : tab.id;
      render(await call({ type: MSG.SET_ROLE, role: ROLE.SECONDARY, tabId: next }));
    };

    li.append(title, p, s);
    listEl.append(li);
  }
}

enabledEl.onchange = async () => {
  render(await call({ type: MSG.SET_ENABLED, enabled: enabledEl.checked }));
};

render(await call({ type: MSG.GET_MODEL }));
```

The list shows every currently audible tab plus whichever tabs already hold a role. Clicking an active button clears that role.

## Step 8: Icons

**Files touched:** `icons/icon-48.png`, `icons/icon-128.png`

Any 48x48 and 128x128 PNG will do. If you want to skip this, delete the `icons` key from `manifest.base.json` and the `cp("icons", ...)` line in `scripts/build.mjs`.

## Step 9: Build and load

**Files touched:** none (generates `dist/`)

```bash
npm run build
```

Firefox, temporary install:

```bash
npm run dev:firefox
```

or manually, go to `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `dist/firefox/manifest.json`.

Chrome, Edge, Brave: go to `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `dist/chrome`.

Firefox MV3 treats `host_permissions` as opt-in. If commands do nothing, open `about:addons`, select the extension, open **Permissions**, and enable access to all sites.

## Step 10: Packaging

**Files touched:** none (generates `dist/artifacts/`)

```bash
npm run package:firefox   # zip via web-ext, ready for signing
npm run package:chrome    # zip for the Chrome Web Store or unpacked distribution
```

For a permanently installable Firefox build, sign it with a Mozilla add-on API key:

```bash
npx web-ext sign --source-dir dist/firefox --channel unlisted \
  --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET"
```

That produces a signed `.xpi` you can install in release Firefox on macOS, Windows and Linux. Unsigned temporary installs are cleared on browser restart. All build steps are Node only, so they behave identically on the three platforms.

## Step 11: Manual check

**Files touched:** none

1. Open a podcast or video tab and a YouTube music tab, start audio in both.
2. Open the popup, mark the first as Primary and the second as Secondary. The music tab should pause within a fraction of a second.
3. Pause the primary. The music should resume at the exact position where it stopped.
4. Resume the primary. The music should pause again.
5. Scrub the primary video. The brief pause during seeking should not trigger a resume, thanks to `resumeDelayMs`.

---

## Known limitations

- **Web Audio API only sites** produce no `<audio>` or `<video>` element, so they cannot be paused or resumed with position preserved. The `tab.audible` fallback still detects them as a primary source, but they are not usable as a secondary tab. A degraded fallback would be `tabs.update(tabId, { muted: true })`, which does not preserve position.
- **Autoplay policy** can block a programmatic `play()`. In practice the secondary tab was started manually by the user, which gives the document sticky user activation, so resume works. If it is blocked, the content script returns `autoplay-blocked` and the popup shows it.
- **Closed shadow roots** hide media events from the document-level capture listener. Open shadow roots and cross-origin iframes are handled through `allFrames: true` injection.
- Sites that destroy and recreate media elements between tracks may lose the `pausedByUs` reference. The extension re-reports state on every media event, so the next primary transition recovers.

## Possible extensions

- Volume ducking instead of hard pause, by ramping `el.volume` over a short window.
- Multiple secondary tabs, by storing an array of secondary tab IDs.
- A keyboard shortcut through the `commands` manifest key to assign the active tab a role without opening the popup.
- Replace `<all_urls>` with `optional_host_permissions` and request access per tab from the popup with `permissions.request`.