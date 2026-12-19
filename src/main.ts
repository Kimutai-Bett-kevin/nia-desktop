import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

const appWindow = getCurrentWindow();

const orb = document.querySelector<HTMLDivElement>("#orb")!;
const micBadge = document.querySelector<HTMLDivElement>("#mic-badge")!;
const panel = document.querySelector<HTMLElement>("#panel")!;
const statusLabel = document.querySelector<HTMLSpanElement>("#status-label")!;
const muteBtn = document.querySelector<HTMLButtonElement>("#mute-btn")!;
const closeBtn = document.querySelector<HTMLButtonElement>("#close-btn")!;
const settingsBtn = document.querySelector<HTMLButtonElement>("#settings-btn")!;
const talkBtn = document.querySelector<HTMLButtonElement>("#talk-btn")!;
const demoChips = document.querySelectorAll<HTMLButtonElement>("[data-demo]");

type VoiceState = "idle" | "listening" | "speaking" | "muted";

let panelOpen = false;
let muted = false;
let voiceState: VoiceState = "idle";

function setVoiceState(state: VoiceState) {
  voiceState = state;
  orb.dataset.state = state;
  panel.dataset.state = state;
  statusLabel.textContent =
    state === "idle" ? "Idle" : state === "listening" ? "Listening" : state === "speaking" ? "Speaking" : "Muted";
}

async function openPanel() {
  if (panelOpen) return;
  panelOpen = true;
  await invoke("expand_panel");
  orb.hidden = true;
  panel.hidden = false;
}

async function closePanel() {
  if (!panelOpen) return;
  panelOpen = false;
  panel.hidden = true;
  orb.hidden = false;
  await invoke("collapse_to_orb");
}

orb.addEventListener("click", (e) => {
  // Avoid treating a drag-release as a click; Tauri's drag region handles the actual drag.
  if ((e.target as HTMLElement).closest(".mic-badge")) return;
  openPanel();
});

closeBtn.addEventListener("click", () => closePanel());

settingsBtn.addEventListener("click", () => {
  // Settings surface isn't built yet; this is a placeholder for Phase 3+.
  console.log("Settings not implemented in this prototype yet.");
});

muteBtn.addEventListener("click", () => {
  muted = !muted;
  micBadge.hidden = !muted;
  muteBtn.textContent = muted ? "\u{1F507}" : "\u{1F3A4}";
  setVoiceState(muted ? "muted" : "idle");
});

talkBtn.addEventListener("mousedown", () => {
  if (muted) return;
  setVoiceState("listening");
});
talkBtn.addEventListener("mouseup", () => {
  if (muted) return;
  setVoiceState("speaking");
  window.setTimeout(() => {
    if (voiceState === "speaking") setVoiceState("idle");
  }, 1500);
});

demoChips.forEach((chip) => {
  chip.addEventListener("click", () => {
    const state = chip.dataset.demo as VoiceState;
    setVoiceState(muted ? "muted" : state);
  });
});

// Alt+Shift+N (registered on the Rust side) asks the frontend to toggle the panel.
appWindow.listen("toggle-panel", () => {
  if (panelOpen) {
    closePanel();
  } else {
    openPanel();
  }
});

async function checkForUpdates() {
  try {
    const update = await check();
    if (update) {
      await update.downloadAndInstall();
      await relaunch();
    }
  } catch (err) {
    console.error("update check failed", err);
  }
}

checkForUpdates();
window.setInterval(checkForUpdates, 1000 * 60 * 60);
