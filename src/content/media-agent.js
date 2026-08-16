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