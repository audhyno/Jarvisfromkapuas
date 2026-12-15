import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import {
  fetchLiveTradingViewData,
  getGenAIClient,
  JARVIS_SYSTEM_INSTRUCTION,
  registerApiRoutes,
} from './server/apiApp.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  app.use(express.json({ limit: '4mb' }));
  registerApiRoutes(app);

  // 4. WebSocket Bridge for Gemini Live API (gemini-3.8-live Audio + Live Camera Video)
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost:3000').pathname;
    if (pathname === '/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', async (clientWs: WebSocket, request) => {
    const url = new URL(request.url || '/live', 'http://localhost:3000');
    const requestedVoice = url.searchParams.get('voice') || 'Puck';
    const validVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const voiceName = validVoices.includes(requestedVoice) ? requestedVoice : 'Puck';

    let sessionPromise: Promise<any> | null = null;
    let isClosed = false;

    try {
      let liveSnapshotText = '';
      try {
        const { assets, macro } = await fetchLiveTradingViewData();
        liveSnapshotText =
          `\nLive TradingView Market Data right now: IHSG=${macro.ihsgPrice} (${macro.ihsgChangePct}%), USD/IDR=Rp ${macro.usdIdrRate}. ` +
          assets
            .map((a) => `${a.tvSymbol}=${a.price} (${a.change24hPct >= 0 ? '+' : ''}${a.change24hPct}%)`)
            .join(', ');
      } catch {}

      const ai = getGenAIClient();
      sessionPromise = ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: `${JARVIS_SYSTEM_INSTRUCTION}${liveSnapshotText}\nYou are speaking live over the real-time voice and camera vision bridge. When the user enables their camera, you receive live 1 FPS JPEG video frames of whatever they are showing you. Directly observe, identify, and answer questions about anything shown on camera (charts, screens, documents, objects, or gestures), as well as Indonesian stocks (IDX/IHSG), Crypto, and executive tasks. Keep spoken responses natural, witty, and concise (1 to 3 sentences at a time).`,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'status',
                  status: 'connected',
                  voiceName,
                  model: 'gemini-3.8-live',
                })
              );
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;

            const parts = message.serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
              const audioBase64 = part?.inlineData?.data;
              if (audioBase64) {
                clientWs.send(
                  JSON.stringify({
                    type: 'audio',
                    audio: audioBase64,
                  })
                );
              }
            }

            const inputTranscript =
              (message.serverContent as any)?.inputTranscription?.text;
            if (inputTranscript) {
              clientWs.send(
                JSON.stringify({
                  type: 'input_transcription',
                  text: inputTranscript,
                })
              );
            }

            const outputTranscript =
              (message.serverContent as any)?.outputTranscription?.text;
            if (outputTranscript) {
              clientWs.send(
                JSON.stringify({
                  type: 'output_transcription',
                  text: outputTranscript,
                })
              );
            }

            if (message.serverContent?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted', interrupted: true }));
            }

            if (message.serverContent?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turn_complete' }));
            }
          },
          onerror: (err: any) => {
            console.error('Gemini Live session error:', err);
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  error: err?.message || 'Live voice link encountered an interruption.',
                })
              );
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'status', status: 'disconnected' }));
            }
          },
        },
      });
    } catch (err: any) {
      console.error('Failed to initialize Gemini Live session:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            error: err?.message || 'Could not initialize Gemini 3.8 Live session.',
          })
        );
      }
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!sessionPromise) return;
      try {
        const payload = JSON.parse(rawData.toString());
        sessionPromise
          .then((session) => {
            if (isClosed || !session) return;
            if (payload.audio) {
              session.sendRealtimeInput({
                audio: {
                  data: payload.audio,
                  mimeType: 'audio/pcm;rate=16000',
                },
              });
            } else if (payload.video) {
              session.sendRealtimeInput({
                video: {
                  data: payload.video,
                  mimeType: 'image/jpeg',
                },
              });
            } else if (payload.text) {
              session.sendRealtimeInput({
                text: payload.text,
              });
            }
          })
          .catch((err) => {
            console.error('Error forwarding input to Live session:', err);
          });
      } catch (parseErr) {
        console.error('Invalid WebSocket payload from client:', parseErr);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      if (sessionPromise) {
        sessionPromise
          .then((session) => {
            try {
              session?.close();
            } catch {
              // ignore close errors
            }
          })
          .catch(() => {});
      }
    });
  });

  // Mount Vite in dev or serve static build in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`J.A.R.V.I.S. server listening on http://localhost:${PORT}`);
  });
}

startServer();
