import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import { auth } from "./firebase";
import { VoiceClient } from "./voice";

const appWindow = getCurrentWindow();

const signinSection = document.querySelector<HTMLElement>("#signin")!;
const signinForm = document.querySelector<HTMLFormElement>("#signin-form")!;
const signinUsername = document.querySelector<HTMLInputElement>("#signin-username")!;
const signinEmail = document.querySelector<HTMLInputElement>("#signin-email")!;
const signinPassword = document.querySelector<HTMLInputElement>("#signin-password")!;
const signinConfirmPassword = document.querySelector<HTMLInputElement>("#signin-confirm-password")!;
const signinSubmit = document.querySelector<HTMLButtonElement>("#signin-submit")!;
const signinTitle = document.querySelector<HTMLSpanElement>("#signin-title")!;
const toggleModeBtn = document.querySelector<HTMLButtonElement>("#toggle-mode-btn")!;
const signinError = document.querySelector<HTMLParagraphElement>("#signin-error")!;
const signoutBtn = document.querySelector<HTMLButtonElement>("#signout-btn")!;
const forgotPasswordBtn = document.querySelector<HTMLButtonElement>("#forgot-password-btn")!;

const orb = document.querySelector<HTMLDivElement>("#orb")!;
const micBadge = document.querySelector<HTMLDivElement>("#mic-badge")!;
const panel = document.querySelector<HTMLElement>("#panel")!;
const statusLabel = document.querySelector<HTMLSpanElement>("#status-label")!;
const muteBtn = document.querySelector<HTMLButtonElement>("#mute-btn")!;
const closeBtn = document.querySelector<HTMLButtonElement>("#close-btn")!;
const settingsBtn = document.querySelector<HTMLButtonElement>("#settings-btn")!;
const talkBtn = document.querySelector<HTMLButtonElement>("#talk-btn")!;
const transcript = document.querySelector<HTMLDivElement>("#transcript")!;

type VoiceState = "idle" | "listening" | "speaking" | "muted" | "error";

let panelOpen = false;
let muted = false;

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
    if (state === "idle") showTranscriptMessage("Listening for the next turn. Hold the button below to talk.");
  },
  onError: (message) => {
    showTranscriptMessage(message);
  },
  getIdToken: async () => {
    const user = auth.currentUser;
    return user ? user.getIdToken() : null;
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

async function showSignIn() {
  panelOpen = false;
  panel.hidden = true;
  orb.hidden = true;
  signinSection.hidden = false;
  await invoke("expand_panel");
}

async function showOrb() {
  signinSection.hidden = true;
  panel.hidden = true;
  orb.hidden = false;
  panelOpen = false;
  await invoke("collapse_to_orb");
}

onAuthStateChanged(auth, (user) => {
  if (user) {
    showOrb();
  } else {
    voiceClient.dispose();
    setSignUpMode(false);
    showSignIn();
  }
});

let signUpMode = false;

function setSignUpMode(enabled: boolean) {
  signUpMode = enabled;
  signinTitle.textContent = enabled ? "Create your Nia account" : "Sign in to Nia";
  signinSubmit.textContent = enabled ? "Sign up" : "Sign in";
  toggleModeBtn.textContent = enabled ? "Already have an account? Sign in" : "Don't have an account? Sign up";
  signinUsername.hidden = !enabled;
  signinUsername.required = enabled;
  signinConfirmPassword.hidden = !enabled;
  signinConfirmPassword.required = enabled;
  signinError.hidden = true;
}

toggleModeBtn.addEventListener("click", () => setSignUpMode(!signUpMode));

signinForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  signinError.hidden = true;

  if (signUpMode && signinPassword.value !== signinConfirmPassword.value) {
    signinError.textContent = "Passwords don't match.";
    signinError.hidden = false;
    return;
  }

  signinSubmit.disabled = true;
  try {
    if (signUpMode) {
      const credential = await createUserWithEmailAndPassword(auth, signinEmail.value, signinPassword.value);
      await updateProfile(credential.user, { displayName: signinUsername.value });
    } else {
      await signInWithEmailAndPassword(auth, signinEmail.value, signinPassword.value);
    }
    signinPassword.value = "";
    signinConfirmPassword.value = "";
  } catch (err) {
    const code = (err as { code?: string }).code;
    signinError.textContent =
      code === "auth/email-already-in-use"
        ? "That email already has an account. Try signing in instead."
        : code === "auth/weak-password"
          ? "Password must be at least 6 characters."
          : signUpMode
            ? "Could not create that account. Check the email and password."
            : "Sign-in failed. Check your email and password.";
    signinError.hidden = false;
  } finally {
    signinSubmit.disabled = false;
  }
});

forgotPasswordBtn.addEventListener("click", async () => {
  signinError.hidden = true;
  if (!signinEmail.value) {
    signinError.textContent = "Enter your email above first, then click Forgot password.";
    signinError.hidden = false;
    return;
  }
  try {
    await sendPasswordResetEmail(auth, signinEmail.value);
    signinError.textContent = "Check your email for a password reset link.";
    signinError.hidden = false;
  } catch {
    // Firebase intentionally doesn't distinguish "no such account" from
    // success here, to avoid leaking which emails have accounts.
    signinError.textContent = "If that email has an account, a reset link was sent.";
    signinError.hidden = false;
  }
});

signoutBtn.addEventListener("click", () => {
  closePanel();
  signOut(auth);
});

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
  if (muted) voiceClient.endTurn();
  setVoiceState(muted ? "muted" : "idle");
});

talkBtn.addEventListener("mousedown", () => {
  if (muted) return;
  voiceClient.startTurn();
});
talkBtn.addEventListener("mouseup", () => {
  if (muted) return;
  voiceClient.endTurn();
});

// Alt+Shift+N (registered on the Rust side) asks the frontend to toggle the panel.
appWindow.listen("toggle-panel", () => {
  if (!auth.currentUser) return; // sign-in is already forced open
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
