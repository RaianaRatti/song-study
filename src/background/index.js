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

async function setRole(role, tabId, audioOnly = false) {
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
  return getModel(audioOnly);
}

const INTERNAL = /^(about:|chrome:|moz-extension:|chrome-extension:|resource:|view-source:)/;

async function getModel(audioOnly = false) {
  const s = await getState();
  const tabs = await api.tabs.query({});

  const rank = (t) => {
    if (t.id === s.primaryTabId || t.id === s.secondaryTabId) return 0;
    if (t.audible) return 1;
    return 2;
  };

  const list = tabs
    .filter((t) => !INTERNAL.test(t.url ?? ""))
    .filter((t) => {
      if (!audioOnly) return true;
      return t.audible || t.id === s.primaryTabId || t.id === s.secondaryTabId;
    })
    .map((t) => ({
      id: t.id,
      title: t.title ?? "(untitled)",
      url: t.url ?? "",
      audible: !!t.audible,
      windowId: t.windowId
    }))
    .sort((a, b) => {
      const d = rank(a) - rank(b);
      return d !== 0 ? d : a.title.localeCompare(b.title);
    });

  return { state: s, tabs: list };
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case MSG.MEDIA_STATE:
        await onMediaState(sender.tab?.id, sender.frameId ?? 0, msg.playing);
        return { ok: true };
      case MSG.GET_MODEL:
        return getModel(!!msg.audioOnly);
      case MSG.SET_ROLE:
        return setRole(msg.role, msg.tabId, !!msg.audioOnly);
      case MSG.SET_ENABLED:
        await setState({ enabled: !!msg.enabled });
        return getModel(!!msg.audioOnly);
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