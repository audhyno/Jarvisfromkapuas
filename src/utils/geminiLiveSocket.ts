import { GoogleGenAI, type LiveServerMessage, type Session } from '@google/genai';

/**
 * Browser-side bridge to the Gemini Live API.
 *
 * It exposes the same small WebSocket-like surface (readyState, send, close,
 * onmessage/onerror/onclose) and the same JSON message protocol that the old
 * server-side `/live` WebSocket relay used, so LiveVoiceBridge can stay the same.
 * Instead of relaying through our server (impossible on serverless hosts like
 * Vercel), it fetches a short-lived single-use token from `/api/gemini/live-token`
 * and connects to Gemini directly. The real API key never reaches the browser.
 */
/** Turns raw Gemini/WebSocket errors (often JSON blobs) into a short, readable message. */
export function friendlyLiveError(raw: unknown): string {
  const text = String((raw as any)?.message ?? raw ?? '');
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(text)) {
    return 'Kuota Gemini sedang habis. Coba lagi beberapa saat lagi.';
  }
  if (/401|403|PERMISSION_DENIED|API key/i.test(text)) {
    return 'Akses ke Gemini ditolak. Periksa API key di pengaturan Vercel.';
  }
  if (/503|UNAVAILABLE|overloaded/i.test(text)) {
    return 'Server Gemini sedang sibuk. Coba lagi sebentar.';
  }
  if (!text || text.trim().startsWith('{') || text.length > 140) {
    return 'Koneksi suara live terputus. Coba sambungkan lagi.';
  }
  return text;
}

export class GeminiLiveSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState: number = GeminiLiveSocket.CONNECTING;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((error: Error) => void) | null = null;
  onclose: (() => void) | null = null;

  private session: Session | null = null;
  private closedByClient = false;

  constructor(private readonly voice: string) {
    void this.connect();
  }

  private emit(payload: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  private fail(rawMessage: string) {
    if (this.readyState === GeminiLiveSocket.CLOSED) return;
    const message = friendlyLiveError(rawMessage);
    this.emit({ type: 'error', error: message });
    this.onerror?.(new Error(message));
    this.readyState = GeminiLiveSocket.CLOSED;
    this.onclose?.();
  }

  private async connect() {
    let token: string;
    let model: string;
    try {
      const res = await fetch('/api/gemini/live-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: this.voice }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        throw new Error(data.error || `Live token request failed (HTTP ${res.status}).`);
      }
      token = data.token;
      model = data.model;
    } catch (err: any) {
      this.fail(err?.message || 'Gagal meminta token sesi suara live.');
      return;
    }

    if (this.closedByClient) return;

    try {
      const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1alpha' } });
      const session = await ai.live.connect({
        model,
        callbacks: {
          onopen: () => {
            this.readyState = GeminiLiveSocket.OPEN;
            this.emit({ type: 'status', status: 'connected', voiceName: this.voice, model });
          },
          onmessage: (message: LiveServerMessage) => this.handleServerMessage(message),
          onerror: (e: ErrorEvent) => {
            this.fail(e?.message || 'Koneksi suara live ke Gemini terputus.');
          },
          onclose: (e: CloseEvent) => {
            const wasOpen = this.readyState === GeminiLiveSocket.OPEN;
            this.readyState = GeminiLiveSocket.CLOSED;
            if (!this.closedByClient && e && e.code !== 1000 && e.reason) {
              this.emit({ type: 'error', error: friendlyLiveError(e.reason) });
            } else if (wasOpen) {
              this.emit({ type: 'status', status: 'disconnected' });
            }
            this.onclose?.();
          },
        },
      });
      this.session = session;
      if (this.closedByClient) {
        session.close();
      }
    } catch (err: any) {
      this.fail(err?.message || 'Tidak dapat membuka sesi Gemini Live.');
    }
  }

  private handleServerMessage(message: LiveServerMessage) {
    const content = message.serverContent;
    if (!content) return;

    for (const part of content.modelTurn?.parts || []) {
      const audio = part?.inlineData?.data;
      if (audio) this.emit({ type: 'audio', audio });
    }
    const inputText = content.inputTranscription?.text;
    if (inputText) this.emit({ type: 'input_transcription', text: inputText });
    const outputText = content.outputTranscription?.text;
    if (outputText) this.emit({ type: 'output_transcription', text: outputText });
    if (content.interrupted) this.emit({ type: 'interrupted', interrupted: true });
    if (content.turnComplete) this.emit({ type: 'turn_complete' });
  }

  send(raw: string) {
    if (!this.session || this.readyState !== GeminiLiveSocket.OPEN) return;
    try {
      const payload = JSON.parse(raw);
      if (payload.audio) {
        this.session.sendRealtimeInput({
          audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (payload.video) {
        this.session.sendRealtimeInput({ video: { data: payload.video, mimeType: 'image/jpeg' } });
      } else if (payload.text) {
        this.session.sendRealtimeInput({ text: payload.text });
      }
    } catch (err) {
      console.error('Failed to forward input to Gemini Live:', err);
    }
  }

  close() {
    this.closedByClient = true;
    if (this.readyState === GeminiLiveSocket.CLOSED) return;
    this.readyState = GeminiLiveSocket.CLOSING;
    try {
      this.session?.close();
    } catch {
      // ignore
    }
  }
}
