import { api } from "../common/browser.js";
import { MSG, ROLE } from "../common/constants.js";

const listEl = document.getElementById("tabs");
const statusEl = document.getElementById("status");
const enabledEl = document.getElementById("enabled");
const audioOnlyEl = document.getElementById("audioOnly");
const errorEl = document.getElementById("error");
const emptyEl = document.getElementById("empty");
const themeEl = document.getElementById("theme");

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeEl.textContent = theme === "light" ? "☀" : "☾";
  themeEl.setAttribute("aria-label", theme === "light" ? "Switch to dark mode" : "Switch to light mode");
}

themeEl.onclick = () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  applyTheme(next);
  api.storage.local.set({ theme: next });
};

applyTheme("dark");
api.storage.local.get("theme").then(({ theme }) => applyTheme(theme ?? "dark"));

const call = (message) =>
  api.runtime.sendMessage({ ...message, audioOnly: audioOnlyEl.checked });

function makeSwitch(on, role, label, onToggle) {
  const btn = document.createElement("button");
  btn.className = `switch ${role}` + (on ? " on" : "");
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(on));
  btn.setAttribute("aria-label", label);
  const knob = document.createElement("span");
  knob.className = "knob";
  btn.append(knob);
  btn.onclick = onToggle;
  return btn;
}

function render(model) {
  const { state, tabs } = model;
  enabledEl.checked = state.enabled;
  statusEl.textContent = state.primaryTabId == null
    ? "No primary tab selected"
    : state.primaryPlaying
      ? "Primary playing"
      : "Primary idle";
  errorEl.textContent = state.lastError ?? "";
  emptyEl.hidden = tabs.length > 0;

  listEl.replaceChildren();
  for (const tab of tabs) {
    const isPrimary = state.primaryTabId === tab.id;
    const isSecondary = state.secondaryTabId === tab.id;

    const li = document.createElement("li");

    const title = document.createElement("span");
    title.className = "title";
    const dot = document.createElement("span");
    dot.className = "dot" + (tab.audible ? " live" : "");
    const text = document.createElement("span");
    text.textContent = tab.title;
    text.title = tab.url;
    title.append(dot, text);

    const primaryCell = document.createElement("span");
    primaryCell.className = "cell";
    primaryCell.append(
      makeSwitch(isPrimary, "primary", `Set ${tab.title} as primary`, async () => {
        render(await call({
          type: MSG.SET_ROLE,
          role: ROLE.PRIMARY,
          tabId: isPrimary ? null : tab.id
        }));
      })
    );

    const secondaryCell = document.createElement("span");
    secondaryCell.className = "cell";
    secondaryCell.append(
      makeSwitch(isSecondary, "secondary", `Set ${tab.title} as secondary`, async () => {
        render(await call({
          type: MSG.SET_ROLE,
          role: ROLE.SECONDARY,
          tabId: isSecondary ? null : tab.id
        }));
      })
    );

    li.append(title, primaryCell, secondaryCell);
    listEl.append(li);
  }
}

async function refresh() {
  render(await call({ type: MSG.GET_MODEL }));
}

enabledEl.onchange = async () => {
  render(await call({ type: MSG.SET_ENABLED, enabled: enabledEl.checked }));
};

audioOnlyEl.onchange = refresh;

setInterval(refresh, 2000);
refresh();