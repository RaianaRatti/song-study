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