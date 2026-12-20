// Real push-to-talk voice client: captures mic audio, streams it to the Nia
// voice backend over WebSocket, and plays back Gemini's spoken reply.
// Wire protocol matches nia-backend/main.py's /ws/voice handler.

const BACKEND_WS = import.meta.env.VITE_NIA_BACKEND_WS as string | undefined;

const MIC_SAMPLE_RATE = 16000;
const PLAYBACK_SAMPLE_RATE = 24000;

export type VoiceClientState = "idle" | "listening" | "speaking" | "error";

export interface VoiceClientCallbacks {
  onState: (state: VoiceClientState) => void;
  onError: (message: string) => void;
  // Returns the signed-in client's current Firebase ID token, or null if
  // nobody is signed in. Called fresh for every connection attempt.
  getIdToken: () => Promise<string | null>;
}

function floatTo16BitPCM(input: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function pcm16ToFloat32(data: ArrayBuffer): Float32Array {
  const view = new DataView(data);
  const out = new Float32Array(data.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return out;
}

export class VoiceClient {
  private callbacks: VoiceClientCallbacks;
  private socket: WebSocket | null = null;
  private socketReady: Promise<void> | null = null;

  private micStream: MediaStream | null = null;
  private micContext: AudioContext | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micProcessor: ScriptProcessorNode | null = null;

  private playbackContext: AudioContext | null = null;
  private playbackCursor = 0;

  constructor(callbacks: VoiceClientCallbacks) {
    this.callbacks = callbacks;
  }

  private async ensureSocket(): Promise<void> {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      return;
    }
    if (this.socketReady) return this.socketReady;

    if (!BACKEND_WS) {
      const message = "Voice backend URL is not configured (VITE_NIA_BACKEND_WS).";
      this.callbacks.onError(message);
      throw new Error(message);
    }

    const idToken = await this.callbacks.getIdToken();
    if (!idToken) {
      const message = "You're not signed in.";
      this.callbacks.onError(message);
      throw new Error(message);
    }

    this.socketReady = new Promise((resolve, reject) => {
      const url = `${BACKEND_WS}?token=${encodeURIComponent(idToken)}`;
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";

      ws.addEventListener("open", () => {
        this.socket = ws;
        resolve();
      });

      ws.addEventListener("message", (event) => {
        if (typeof event.data === "string") {
          this.handleTextMessage(event.data);
        } else {
          this.handleAudioChunk(event.data as ArrayBuffer);
        }
      });

      ws.addEventListener("error", () => {
        const message = "Could not reach the Nia voice backend.";
        this.callbacks.onError(message);
        reject(new Error(message));
      });

      ws.addEventListener("close", () => {
        this.socket = null;
        this.socketReady = null;
      });
    });

    return this.socketReady;
  }

  private handleTextMessage(raw: string) {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === "turn_complete") {
        this.callbacks.onState("idle");
      } else if (msg.type === "error") {
        this.callbacks.onError(msg.message ?? "Unknown voice backend error.");
      }
    } catch {
      // Ignore malformed control messages rather than crashing the session.
    }
  }

  private handleAudioChunk(chunk: ArrayBuffer) {
    this.callbacks.onState("speaking");
    this.playChunk(chunk);
  }

  private getPlaybackContext(): AudioContext {
    if (!this.playbackContext) {
      this.playbackContext = new AudioContext({ sampleRate: PLAYBACK_SAMPLE_RATE });
      this.playbackCursor = this.playbackContext.currentTime;
    }
    return this.playbackContext;
  }

  private playChunk(chunk: ArrayBuffer) {
    const ctx = this.getPlaybackContext();
    const floats = pcm16ToFloat32(chunk);
    const buffer = ctx.createBuffer(1, floats.length, PLAYBACK_SAMPLE_RATE);
    buffer.getChannelData(0).set(floats);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, this.playbackCursor);
    source.start(startAt);
    this.playbackCursor = startAt + buffer.duration;
  }

  async startTurn(): Promise<void> {
    try {
      await this.ensureSocket();
    } catch {
      this.callbacks.onState("error");
      return;
    }

    if (!this.micStream) {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        });
      } catch {
        this.callbacks.onError("Microphone access was denied or is unavailable.");
        this.callbacks.onState("error");
        return;
      }
    }

    this.micContext = new AudioContext({ sampleRate: MIC_SAMPLE_RATE });
    this.micSource = this.micContext.createMediaStreamSource(this.micStream);
    // ScriptProcessorNode is deprecated but is the simplest option with broad
    // webview support (AudioWorklet needs a separate module file to load).
    this.micProcessor = this.micContext.createScriptProcessor(4096, 1, 1);

    this.micProcessor.onaudioprocess = (event) => {
      if (this.socket?.readyState !== WebSocket.OPEN) return;
      const input = event.inputBuffer.getChannelData(0);
      this.socket.send(floatTo16BitPCM(input));
    };

    this.micSource.connect(this.micProcessor);
    this.micProcessor.connect(this.micContext.destination);

    this.socket!.send(JSON.stringify({ type: "start" }));
    this.callbacks.onState("listening");
  }

  endTurn(): void {
    this.micProcessor?.disconnect();
    this.micSource?.disconnect();
    this.micContext?.close();
    this.micProcessor = null;
    this.micSource = null;
    this.micContext = null;

    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: "end" }));
    }
    // Server starts streaming the reply next; onState("speaking") fires when
    // the first audio chunk arrives.
  }

  dispose(): void {
    this.endTurn();
    this.micStream?.getTracks().forEach((track) => track.stop());
    this.micStream = null;
    this.socket?.close();
    this.socket = null;
    this.playbackContext?.close();
    this.playbackContext = null;
  }
}
