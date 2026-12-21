import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { VoiceClient } from "./voice";

const appWindow = getCurrentWindow();

const orb = document.querySelector<HTMLDivElement>("#orb")!;
const micBadge = document.querySelector<HTMLDivElement>("#mic-badge")!;
const panel = document.querySelector<HTMLElement>("#panel")!;
const statusLabel = document.querySelector<HTMLSpanElement>("#status-label")!;
const closeBtn = document.querySelector<HTMLButtonElement>("#close-btn")!;
const settingsBtn = document.querySelector<HTMLButtonElement>("#settings-btn")!;
const micToggleBtn = document.querySelector<HTMLButtonElement>("#mic-toggle-btn")!;
const transcript = document.querySelector<HTMLDivElement>("#transcript")!;

type VoiceState = "idle" | "listening" | "speaking" | "muted" | "error";

let panelOpen = false;
let muted = true;

function setVoiceState(state: VoiceState) {
  orb.dataset.state = state;
  panel.dataset.state = state;
  statusLabel.textContent =
    state === "idle"
      ? "Idle"
      : state === "listening"
        ? "Listening"
        : state === "speaking"
          ? "Speaking"
          : state === "error"
            ? "Error"
            : "Muted";
}

function showTranscriptMessage(text: string) {
  transcript.innerHTML = `<p class="placeholder">${text}</p>`;
}

const voiceClient = new VoiceClient({
  onState: (state) => {
    if (muted) return;
    setVoiceState(state);
    if (state === "listening") showTranscriptMessage("Listening\u2026 just speak, Nia will reply when you pause.");
  },
  onError: (message) => {
    showTranscriptMessage(message);
  },
});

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

let lastUpdateStatus = "Checking for updates\u2026";

settingsBtn.addEventListener("click", async () => {
  const version = await getVersion();
  showTranscriptMessage(`Nia v${version}. ${lastUpdateStatus}`);
});

// Single mic button: tap to unmute and start listening continuously (no
// hold needed, Nia replies whenever you pause), tap again to mute.
micToggleBtn.addEventListener("click", () => {
  muted = !muted;
  micBadge.hidden = !muted;
  micToggleBtn.dataset.active = String(!muted);
  micToggleBtn.title = muted ? "Tap to talk" : "Tap to mute";
  if (muted) {
    voiceClient.stop();
    setVoiceState("muted");
    showTranscriptMessage("Tap the mic and start talking to Nia.");
  } else {
    voiceClient.start();
  }
});

setVoiceState("muted");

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
      lastUpdateStatus = `Update ${update.version} found, installing\u2026`;
      await update.downloadAndInstall();
      await relaunch();
    } else {
      lastUpdateStatus = "No update available \u2014 you're on the latest version.";
    }
  } catch (err) {
    lastUpdateStatus = `Update check failed: ${err instanceof Error ? err.message : String(err)}`;
    console.error("update check failed", err);
  }
}

checkForUpdates();
window.setInterval(checkForUpdates, 1000 * 60 * 60);
