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

(async () => {
  render(await call({ type: MSG.GET_MODEL }));
})();