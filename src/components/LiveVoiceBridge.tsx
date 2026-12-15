import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  Eye,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Send,
  SwitchCamera,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  clampJarvisVolume,
  computeEffectiveAudioGain,
  float32ToInt16Base64,
  int16Base64ToFloat32,
  stripDataUrlPrefix,
} from '../utils/marketAndAssistantLogic';
import { friendlyLiveError, GeminiLiveSocket } from '../utils/geminiLiveSocket';

export type VoicePersona = 'Puck' | 'Zephyr' | 'Charon' | 'Fenrir' | 'Kore';

export interface LiveExternalTransmitPayload {
  id: number;
  text: string;
}

interface LiveVoiceBridgeProps {
  isOpen: boolean;
  onClose: () => void;
  onStatusChange?: (status: 'idle' | 'connecting' | 'connected' | 'error') => void;
  externalTransmit?: LiveExternalTransmitPayload | null;
  onTranscriptComplete?: (
    role: 'user' | 'model',
    text: string,
    snapshotDataUrl?: string
  ) => void;
  onLiveStreamingChange?: (stream: {
    userText: string;
    modelText: string;
  }) => void;
  onOpenVoiceTranscriptInChat?: () => void;
  voiceTranscriptCount?: number;
  volumePercent?: number;
  isMuted?: boolean;
  onVolumeChange?: (newVolumePercent: number) => void;
  onToggleMute?: () => void;
}

export const LiveVoiceBridge: React.FC<LiveVoiceBridgeProps> = ({
  isOpen,
  onClose,
  onStatusChange,
  externalTransmit,
  onTranscriptComplete,
  onLiveStreamingChange,
  onOpenVoiceTranscriptInChat,
  voiceTranscriptCount = 0,
  volumePercent = 80,
  isMuted = false,
  onVolumeChange,
  onToggleMute,
}) => {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Errors are shown as a short notice that clears itself after a few seconds
  useEffect(() => {
    if (!errorMessage) return;
    const timer = setTimeout(() => setErrorMessage(null), 8000);
    return () => clearTimeout(timer);
  }, [errorMessage]);
  const [voice, setVoice] = useState<VoicePersona>('Puck');
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const [liveUserTranscript, setLiveUserTranscript] = useState<string>('');
  const [liveJarvisTranscript, setLiveJarvisTranscript] = useState<string>('');
  const [isTranscriptExpanded, setIsTranscriptExpanded] = useState<boolean>(false);
  const [textProbe, setTextProbe] = useState<string>('');

  // Live Camera Optical Vision State
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [framesSentCount, setFramesSentCount] = useState<number>(0);
  const [isAnalyzingFrame, setIsAnalyzingFrame] = useState<boolean>(false);
  const [cameraQuestion, setCameraQuestion] = useState<string>('');

  const wsRef = useRef<GeminiLiveSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputGainNodeRef = useRef<GainNode | null>(null);
  const effectiveGainRef = useRef<number>(
    computeEffectiveAudioGain(volumePercent, isMuted)
  );
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const isMicMutedRef = useRef<boolean>(false);
  const isCameraActiveRef = useRef<boolean>(false);
  const rmsLevelRef = useRef<number>(0.05);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onTranscriptCompleteRef = useRef(onTranscriptComplete);
  const onLiveStreamingChangeRef = useRef(onLiveStreamingChange);
  const pendingSpokenUserTurnRef = useRef<string>('');
  const pendingSpokenModelTurnRef = useRef<string>('');
  const lastHandledTransmitIdRef = useRef<number>(0);

  useEffect(() => {
    const nextGain = computeEffectiveAudioGain(volumePercent, isMuted);
    effectiveGainRef.current = nextGain;
    if (outputGainNodeRef.current && outputAudioCtxRef.current) {
      outputGainNodeRef.current.gain.setValueAtTime(
        nextGain,
        outputAudioCtxRef.current.currentTime
      );
    }
  }, [volumePercent, isMuted]);

  useEffect(() => {
    onTranscriptCompleteRef.current = onTranscriptComplete;
  }, [onTranscriptComplete]);

  useEffect(() => {
    onLiveStreamingChangeRef.current = onLiveStreamingChange;
  }, [onLiveStreamingChange]);

  useEffect(() => {
    if (onStatusChange) {
      onStatusChange(status);
    }
  }, [status, onStatusChange]);

  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    isCameraActiveRef.current = isCameraActive;
  }, [isCameraActive]);

  const stopPlayback = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    activeSourcesRef.current = [];
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
  };

  const stopCameraStream = () => {
    if (videoIntervalRef.current) {
      clearInterval(videoIntervalRef.current);
      videoIntervalRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (videoElementRef.current) {
      videoElementRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    isCameraActiveRef.current = false;
  };

  /**
   * Captures current video frame from <video> onto offscreen <canvas> and returns
   * both full Data URL and stripped Base64 JPEG string.
   */
  const captureCurrentVideoFrame = (): { dataUrl: string; base64Jpeg: string } | null => {
    const videoEl = videoElementRef.current;
    const capCanvas = captureCanvasRef.current;
    if (!videoEl || !capCanvas) return null;

    const width = videoEl.videoWidth || 480;
    const height = videoEl.videoHeight || 360;
    capCanvas.width = 480;
    capCanvas.height = Math.round((height / width) * 480) || 360;

    const ctx = capCanvas.getContext('2d');
    if (!ctx) return null;

    if (videoEl.readyState >= 2) {
      ctx.drawImage(videoEl, 0, 0, capCanvas.width, capCanvas.height);
    } else {
      ctx.fillStyle = '#0a0e17';
      ctx.fillRect(0, 0, capCanvas.width, capCanvas.height);
      ctx.fillStyle = '#3b82f6';
      ctx.font = '14px monospace';
      ctx.fillText('J.A.R.V.I.S. OPTICAL FEED', 24, 40);
    }

    const dataUrl = capCanvas.toDataURL('image/jpeg', 0.72);
    const base64Jpeg = stripDataUrlPrefix(dataUrl);
    return { dataUrl, base64Jpeg };
  };

  const startCameraStream = async (facing: 'user' | 'environment' = cameraFacing) => {
    setCameraError(null);
    stopCameraStream();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera API is not supported in this browser context.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: facing,
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      cameraStreamRef.current = stream;
      setIsCameraActive(true);
      isCameraActiveRef.current = true;
      setFramesSentCount(0);

      setTimeout(() => {
        if (videoElementRef.current && cameraStreamRef.current) {
          videoElementRef.current.srcObject = cameraStreamRef.current;
          videoElementRef.current.play().catch(() => {});
        }
      }, 50);

      videoIntervalRef.current = setInterval(() => {
        if (!isCameraActiveRef.current) return;
        if (!wsRef.current || wsRef.current.readyState !== GeminiLiveSocket.OPEN) return;

        const captured = captureCurrentVideoFrame();
        if (captured && captured.base64Jpeg) {
          wsRef.current.send(JSON.stringify({ video: captured.base64Jpeg }));
          setFramesSentCount((c) => c + 1);
        }
      }, 2000);
    } catch (err: any) {
      setCameraError(
        err?.message ||
          'Camera access was denied or no camera device was found. Please allow camera permission in your browser.'
      );
      setIsCameraActive(false);
      isCameraActiveRef.current = false;
    }
  };

  const handleToggleCamera = () => {
    if (isCameraActive) {
      stopCameraStream();
    } else {
      startCameraStream(cameraFacing);
    }
  };

  const handleSwitchCameraFacing = () => {
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(nextFacing);
    if (isCameraActive) {
      startCameraStream(nextFacing);
    }
  };

  const transmitTextToLiveSocket = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;

    setLiveJarvisTranscript('');
    setLiveUserTranscript(trimmed);
    pendingSpokenUserTurnRef.current = '';
    pendingSpokenModelTurnRef.current = '';

    if (onTranscriptCompleteRef.current) {
      onTranscriptCompleteRef.current('user', trimmed);
    }

    if (wsRef.current && wsRef.current.readyState === GeminiLiveSocket.OPEN) {
      if (isCameraActiveRef.current) {
        const captured = captureCurrentVideoFrame();
        if (captured?.base64Jpeg) {
          wsRef.current.send(JSON.stringify({ video: captured.base64Jpeg }));
          setFramesSentCount((c) => c + 1);
        }
      }
      wsRef.current.send(JSON.stringify({ text: trimmed }));
      return;
    }

    // Fallback when WebSocket is on Standby: execute voice dispatch via Gemini endpoint and record spoken transcript
    try {
      if (onLiveStreamingChangeRef.current) {
        onLiveStreamingChangeRef.current({
          userText: trimmed,
          modelText: 'Menganalisis dan menyusun respons suara J.A.R.V.I.S....',
        });
      }
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          mode: 'fast',
          history: [],
        }),
      });
      const data = await res.json();
      const replyText =
        data?.text?.trim() ||
        'Baik Sir, instruksi suara Anda telah dicatat ke dalam riwayat transkrip LiveVoiceBridge.';
      setLiveJarvisTranscript(replyText);
      if (onTranscriptCompleteRef.current) {
        onTranscriptCompleteRef.current('model', replyText);
      }
    } catch {
      const fallbackReply =
        'Siap Sir, pesan lisan Anda telah tersimpan di transkrip riwayat percakapan suara.';
      setLiveJarvisTranscript(fallbackReply);
      if (onTranscriptCompleteRef.current) {
        onTranscriptCompleteRef.current('model', fallbackReply);
      }
    } finally {
      if (onLiveStreamingChangeRef.current) {
        onLiveStreamingChangeRef.current({ userText: '', modelText: '' });
      }
    }
  };

  // Handle unified dispatch from App.tsx when user selects "Transmit to Live"
  useEffect(() => {
    if (
      externalTransmit &&
      externalTransmit.id !== lastHandledTransmitIdRef.current &&
      externalTransmit.text.trim()
    ) {
      lastHandledTransmitIdRef.current = externalTransmit.id;
      transmitTextToLiveSocket(externalTransmit.text);
    }
  }, [externalTransmit]);

  const handleAskAboutCameraFrame = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isCameraActive) return;

    const captured = captureCurrentVideoFrame();
    if (!captured || !captured.base64Jpeg) return;

    const promptText =
      cameraQuestion.trim() ||
      'J.A.R.V.I.S., lihat apa yang saya tunjukkan di kamera ini sekarang dan jelaskan analisis Anda.';

    if (wsRef.current && wsRef.current.readyState === GeminiLiveSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ video: captured.base64Jpeg }));
      wsRef.current.send(JSON.stringify({ text: promptText }));
      setFramesSentCount((c) => c + 1);
      setLiveUserTranscript(promptText);
    }

    setIsAnalyzingFrame(true);
    setCameraQuestion('');
    if (onTranscriptCompleteRef.current) {
      onTranscriptCompleteRef.current(
        'user',
        `[Camera Snapshot] ${promptText}`,
        captured.dataUrl
      );
    }

    try {
      const response = await fetch('/api/gemini/vision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: captured.base64Jpeg,
          prompt: promptText,
        }),
      });
      const data = await response.json();
      if (response.ok && data.text) {
        setLiveJarvisTranscript(data.text);
        if (onTranscriptCompleteRef.current) {
          onTranscriptCompleteRef.current('model', data.text);
        }
      } else if (data.error) {
        setCameraError(data.error);
      }
    } catch (err: any) {
      setCameraError(err?.message || 'Failed to analyze camera frame.');
    } finally {
      setIsAnalyzingFrame(false);
    }
  };

  const cleanupSession = () => {
    stopPlayback();
    stopCameraStream();
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch {}
      scriptProcessorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputGainNodeRef.current) {
      try {
        outputGainNodeRef.current.disconnect();
      } catch {}
      outputGainNodeRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    setStatus('idle');
    rmsLevelRef.current = 0.05;
  };

  const playPcmChunk24k = (base64Audio: string) => {
    let outCtx = outputAudioCtxRef.current;
    if (!outCtx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      outCtx = new AudioCtx({ sampleRate: 24000 });
      outputAudioCtxRef.current = outCtx;
      nextStartTimeRef.current = outCtx.currentTime;
    }
    if (outCtx.state === 'suspended') {
      outCtx.resume().catch(() => {});
    }

    let gainNode = outputGainNodeRef.current;
    if (!gainNode) {
      gainNode = outCtx.createGain();
      gainNode.gain.setValueAtTime(effectiveGainRef.current, outCtx.currentTime);
      gainNode.connect(outCtx.destination);
      outputGainNodeRef.current = gainNode;
    }

    const float32Samples = int16Base64ToFloat32(base64Audio);
    if (float32Samples.length === 0) return;

    let sumSq = 0;
    for (let i = 0; i < float32Samples.length; i += 8) {
      sumSq += float32Samples[i] * float32Samples[i];
    }
    const rms = Math.sqrt(sumSq / (float32Samples.length / 8));
    rmsLevelRef.current = Math.min(
      1,
      Math.max(0.08, rms * 3.5 * Math.max(0.15, effectiveGainRef.current))
    );

    const audioBuffer = outCtx.createBuffer(1, float32Samples.length, 24000);
    audioBuffer.getChannelData(0).set(float32Samples);

    const source = outCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(gainNode);

    const startTime = Math.max(outCtx.currentTime, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + audioBuffer.duration;
    activeSourcesRef.current.push(source);

    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0) {
        rmsLevelRef.current = 0.06;
      }
    };
  };

  const startLiveSession = async (withCamera = false) => {
    const wasCameraOn = isCameraActive || withCamera;
    cleanupSession();
    setErrorMessage(null);
    setLiveUserTranscript('');
    setLiveJarvisTranscript('');
    setStatus('connecting');

    if (wasCameraOn) {
      startCameraStream(cameraFacing);
    }

    try {
      const ws = new GeminiLiveSocket(voice);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'status' && msg.status === 'connected') {
            setStatus('connected');
          } else if (msg.type === 'audio' && msg.audio) {
            playPcmChunk24k(msg.audio);
          } else if (msg.type === 'input_transcription' && msg.text) {
            pendingSpokenUserTurnRef.current = `${pendingSpokenUserTurnRef.current}${msg.text}`;
            setLiveUserTranscript(pendingSpokenUserTurnRef.current);
            if (onLiveStreamingChangeRef.current) {
              onLiveStreamingChangeRef.current({
                userText: pendingSpokenUserTurnRef.current,
                modelText: pendingSpokenModelTurnRef.current,
              });
            }
          } else if (msg.type === 'output_transcription' && msg.text) {
            // If user just finished speaking, commit their spoken turn to chat before model reply
            if (pendingSpokenUserTurnRef.current.trim()) {
              const committedUserText = pendingSpokenUserTurnRef.current.trim();
              pendingSpokenUserTurnRef.current = '';
              if (onTranscriptCompleteRef.current) {
                onTranscriptCompleteRef.current('user', committedUserText);
              }
            }
            pendingSpokenModelTurnRef.current = `${pendingSpokenModelTurnRef.current}${msg.text}`;
            setLiveJarvisTranscript(pendingSpokenModelTurnRef.current);
            if (onLiveStreamingChangeRef.current) {
              onLiveStreamingChangeRef.current({
                userText: pendingSpokenUserTurnRef.current,
                modelText: pendingSpokenModelTurnRef.current,
              });
            }
          } else if (msg.type === 'interrupted') {
            stopPlayback();
          } else if (msg.type === 'turn_complete') {
            if (pendingSpokenUserTurnRef.current.trim()) {
              const committedUserText = pendingSpokenUserTurnRef.current.trim();
              pendingSpokenUserTurnRef.current = '';
              if (onTranscriptCompleteRef.current) {
                onTranscriptCompleteRef.current('user', committedUserText);
              }
            }
            if (pendingSpokenModelTurnRef.current.trim()) {
              const committedModelText = pendingSpokenModelTurnRef.current.trim();
              pendingSpokenModelTurnRef.current = '';
              if (onTranscriptCompleteRef.current) {
                onTranscriptCompleteRef.current('model', committedModelText);
              }
            }
            if (onLiveStreamingChangeRef.current) {
              onLiveStreamingChangeRef.current({
                userText: '',
                modelText: '',
              });
            }
          } else if (msg.type === 'error') {
            setErrorMessage(friendlyLiveError(msg.error));
            setStatus('error');
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = (err) => {
        setErrorMessage(friendlyLiveError(err));
        setStatus('error');
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
      };

      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              sampleRate: 16000,
              channelCount: 1,
              echoCancellation: true,
              noiseSuppression: true,
            },
          });
          mediaStreamRef.current = stream;

          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          const inputCtx = new AudioCtx({ sampleRate: 16000 });
          inputAudioCtxRef.current = inputCtx;

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          scriptProcessorRef.current = processor;

          processor.onaudioprocess = (e) => {
            if (isMicMutedRef.current) return;
            if (!wsRef.current || wsRef.current.readyState !== GeminiLiveSocket.OPEN) return;

            const channelData = e.inputBuffer.getChannelData(0);
            let sum = 0;
            for (let i = 0; i < channelData.length; i += 16) {
              sum += channelData[i] * channelData[i];
            }
            const micRms = Math.sqrt(sum / (channelData.length / 16));
            if (micRms > 0.02) {
              rmsLevelRef.current = Math.min(1, Math.max(rmsLevelRef.current, micRms * 4));
            }

            const base64Audio = float32ToInt16Base64(channelData);
            wsRef.current.send(JSON.stringify({ audio: base64Audio }));
          };

          source.connect(processor);
          processor.connect(inputCtx.destination);
        } catch {
          setIsMicMuted(true);
        }
      }
    } catch (err: any) {
      setErrorMessage(friendlyLiveError(err));
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!isOpen) {
      cleanupSession();
    }
    return () => {
      cleanupSession();
    };
  }, [isOpen]);

  // Draw rounded-cap acoustic waveform on canvas
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let phase = 0;

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const level = rmsLevelRef.current;
      phase += 0.08;

      const bars = 24;
      const spacing = width / bars;
      for (let i = 0; i < bars; i++) {
        const wave = Math.sin(phase + i * 0.35) * 0.5 + 0.5;
        const barHeight = Math.max(
          4,
          Math.min(
            height - 6,
            (6 + wave * (height - 12)) * (status === 'connected' ? level * 1.8 : 0.22)
          )
        );
        const x = i * spacing + spacing * 0.25;
        const y = (height - barHeight) / 2;

        ctx.fillStyle = status === 'connected' ? '#10b981' : '#475569';
        ctx.beginPath();
        ctx.roundRect(x, y, spacing * 0.5, barHeight, 999);
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [isOpen, status]);

  const handleSendTextToLive = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textProbe.trim()) return;
    transmitTextToLiveSocket(textProbe);
    setTextProbe('');
  };

  if (!isOpen) return null;

  const activeTranscriptText =
    liveJarvisTranscript ||
    liveUserTranscript ||
    'Activate Voice + Camera to show objects, charts, or screens to J.A.R.V.I.S. and ask questions in real time.';

  return (
    <section
      aria-label="J.A.R.V.I.S. Real-Time Voice and Camera Vision Bridge"
      className="border-b border-white/[0.08] bg-[#111827]/90 backdrop-blur-md px-6 py-3"
    >
      {/* Hidden offscreen canvas for capturing 1 FPS JPEG frames from the camera */}
      <canvas ref={captureCanvasRef} className="hidden" />

      <div className="mx-auto max-w-7xl space-y-3">
        {/* The Live Capsule Ribbon */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 rounded-xl bg-[#0a0e17]/90 border border-white/[0.08] px-4 py-2.5 shadow-[0_4px_20px_-2px_rgba(0,0,0,0.4)]">
          {/* Left: Acoustic & Optical Status Indicator */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex items-center justify-center w-9 h-9 rounded-lg bg-[#1a2234] border border-white/[0.08] shrink-0">
              <Radio
                className={`w-4 h-4 ${
                  status === 'connected' || isCameraActive
                    ? 'text-emerald-400'
                    : 'text-slate-400'
                }`}
              />
              {(status === 'connected' || isCameraActive) && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse ring-2 ring-[#0a0e17]" />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs flex-wrap">
                <span className="font-semibold text-[#f8fafc]">
                  Gemini 3.8 Live Voice &amp; Optical Camera Bridge
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-[#1a2234] text-slate-300 border border-white/[0.06]">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      status === 'connected'
                        ? 'bg-emerald-400 animate-pulse'
                        : status === 'connecting'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-slate-500'
                    }`}
                  />
                  {status === 'connected'
                    ? isCameraActive
                      ? `Audio + Camera (${framesSentCount} frames)`
                      : 'Audio Active (16kHz In / 24kHz Out)'
                    : isCameraActive
                    ? 'Camera Vision Active'
                    : status === 'connecting'
                    ? 'Establishing Uplink...'
                    : 'Standby Mode'}
                </span>
              </div>
            </div>
          </div>

          {/* Center: Rounded-Cap Waveform Visualizer */}
          <div className="flex items-center gap-3 shrink-0">
            <canvas
              ref={canvasRef}
              width={116}
              height={32}
              data-testid="jarvis-voice-visualizer"
              className="rounded-lg bg-[#111827] border border-white/[0.08] px-2.5 shrink-0"
            />
          </div>

          {/* Right: Action Cluster (Voice Select, Volume J.A.R.V.I.S., Camera Toggle, Mic, End Link, Hide) */}
          <div className="flex items-center gap-2 flex-wrap lg:flex-nowrap shrink-0">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="voice-persona-select"
                className="text-xs text-slate-400 whitespace-nowrap"
              >
                Voice:
              </label>
              <select
                id="voice-persona-select"
                value={voice}
                onChange={(e) => setVoice(e.target.value as VoicePersona)}
                disabled={status === 'connected' || status === 'connecting'}
                className="bg-[#1a2234] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#f8fafc] focus:outline-none focus:border-blue-500"
              >
                <option value="Puck">Puck (British Wit)</option>
                <option value="Zephyr">Zephyr (Executive)</option>
                <option value="Charon">Charon (Baritone)</option>
                <option value="Fenrir">Fenrir (Tactical)</option>
                <option value="Kore">Kore (Analyst)</option>
              </select>
            </div>

            {/* Synchronized J.A.R.V.I.S. Master Volume Slider in Live Capsule */}
            <div
              className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#1a2234] border border-white/[0.08]"
              title="Pengatur Volume Suara J.A.R.V.I.S."
            >
              <button
                type="button"
                onClick={() => onToggleMute && onToggleMute()}
                aria-label={isMuted || volumePercent === 0 ? 'Bunyikan suara J.A.R.V.I.S.' : 'Bisukan suara J.A.R.V.I.S.'}
                className="text-slate-300 hover:text-white transition-colors shrink-0"
              >
                {isMuted || volumePercent === 0 ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                ) : volumePercent < 50 ? (
                  <Volume1 className="w-3.5 h-3.5 text-blue-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={isMuted ? 0 : clampJarvisVolume(volumePercent)}
                onChange={(e) =>
                  onVolumeChange && onVolumeChange(clampJarvisVolume(Number(e.target.value)))
                }
                aria-label="Volume Suara J.A.R.V.I.S. di Live Bridge"
                className="w-20 h-1.5 accent-blue-500 bg-[#0a0e17] rounded-lg cursor-pointer"
              />
              <span className="text-[11px] font-mono tabular-nums text-slate-200 w-8 text-right">
                {isMuted ? '0%' : `${clampJarvisVolume(volumePercent)}%`}
              </span>
            </div>

            {/* Camera Vision Toggle Button */}
            <button
              type="button"
              onClick={handleToggleCamera}
              aria-label={isCameraActive ? 'Disable Camera Vision' : 'Enable Camera Vision'}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                isCameraActive
                  ? 'bg-blue-600/20 border-blue-500/50 text-blue-300'
                  : 'bg-[#1a2234] border-white/[0.08] text-slate-200 hover:bg-[#222f46]'
              }`}
            >
              {isCameraActive ? (
                <CameraOff className="w-3.5 h-3.5 text-blue-400" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-blue-400" />
              )}
              <span>{isCameraActive ? 'Camera On' : 'Enable Camera'}</span>
            </button>

            {status !== 'connected' ? (
              <button
                type="button"
                onClick={() => startLiveSession(isCameraActive)}
                disabled={status === 'connecting'}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 shadow-sm"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>
                  {status === 'connecting'
                    ? 'Connecting...'
                    : isCameraActive
                    ? 'Connect Voice + Camera'
                    : 'Connect Live Voice'}
                </span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsMicMuted((m) => !m)}
                  aria-label={isMicMuted ? 'Unmute Microphone' : 'Mute Microphone'}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                    isMicMuted
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-[#1a2234] border-white/[0.08] text-slate-200 hover:bg-[#222f46]'
                  }`}
                >
                  {isMicMuted ? (
                    <MicOff className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>{isMicMuted ? 'Mic Muted' : 'Mic Live'}</span>
                </button>

                <button
                  type="button"
                  onClick={cleanupSession}
                  className="px-3 py-1.5 text-xs font-medium text-rose-300 bg-rose-500/[0.12] border border-rose-500/30 hover:bg-rose-500/20 rounded-full transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                >
                  <PhoneOff className="w-3.5 h-3.5 text-rose-400" />
                  <span>End Link</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                cleanupSession();
                onClose();
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 rounded-lg hover:bg-[#1a2234] transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              <span>Hide</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Proportional Streaming Transcript Ticker (Expandable, Never Crudely Cut Off) */}
        <div className="flex items-start justify-between gap-3 px-3.5 py-2 rounded-lg bg-[#0a0e17]/60 border border-white/[0.06] text-xs">
          <div className="flex-1 min-w-0">
            {errorMessage || cameraError ? (
              <span className="inline-flex items-start gap-2 text-rose-300">
                <span>{errorMessage || cameraError}</span>
                {errorMessage && (
                  <button
                    type="button"
                    onClick={() => setErrorMessage(null)}
                    aria-label="Tutup notifikasi"
                    className="shrink-0 rounded p-0.5 text-rose-300/70 hover:text-rose-200 hover:bg-white/5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            ) : (
              <div
                className={`text-slate-300 leading-relaxed ${
                  isTranscriptExpanded ? '' : 'line-clamp-1'
                }`}
              >
                {liveJarvisTranscript ? (
                  <>
                    <span className="font-semibold text-blue-400 mr-1.5">
                      J.A.R.V.I.S. Live:
                    </span>
                    <span>&ldquo;{liveJarvisTranscript}&rdquo;</span>
                  </>
                ) : liveUserTranscript ? (
                  <>
                    <span className="font-semibold text-slate-200 mr-1.5">
                      Anda:
                    </span>
                    <span>&ldquo;{liveUserTranscript}&rdquo;</span>
                  </>
                ) : (
                  <span className="text-slate-400">{activeTranscriptText}</span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(liveJarvisTranscript.length > 90 || liveUserTranscript.length > 90) && (
              <button
                type="button"
                onClick={() => setIsTranscriptExpanded((prev) => !prev)}
                className="text-[11px] font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0 inline-flex items-center gap-1"
              >
                <span>{isTranscriptExpanded ? 'Ringkas' : 'Baca Utuh'}</span>
                {isTranscriptExpanded ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
            )}

            {onOpenVoiceTranscriptInChat && (
              <button
                type="button"
                onClick={onOpenVoiceTranscriptInChat}
                data-testid="open-voice-transcript-in-chat-btn"
                className="px-2.5 py-1 rounded-md bg-[#1a2234] hover:bg-[#222f46] text-[#f8fafc] border border-blue-500/30 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
              >
                <Radio className="w-3 h-3 text-emerald-400" />
                <span>Lihat Transkrip di Chat ({voiceTranscriptCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* Expandable Optical Camera Vision HUD (when Camera is Active) */}
        {isCameraActive && (
          <div className="p-3.5 rounded-xl bg-[#0a0e17]/80 border border-white/[0.08] grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            {/* Left 4 Cols: Live Camera Video Preview */}
            <div className="lg:col-span-4 relative rounded-xl overflow-hidden bg-[#0a0e17] border border-blue-500/30 aspect-video max-h-48 w-full flex items-center justify-center">
              <video
                ref={videoElementRef}
                autoPlay
                playsInline
                muted
                data-testid="jarvis-camera-video"
                className="w-full h-full object-cover"
              />
              <div className="absolute top-2 left-2.5 px-2 py-0.5 rounded-md bg-[#0a0e17]/85 border border-white/10 text-[11px] font-mono text-blue-400">
                OPTICAL FEED · {cameraFacing === 'user' ? 'FRONT CAM' : 'REAR CAM'}
              </div>
              <button
                type="button"
                onClick={handleSwitchCameraFacing}
                aria-label="Switch front and rear camera"
                className="absolute bottom-2 right-2.5 px-2.5 py-1 rounded-md bg-[#0a0e17]/85 border border-white/15 hover:border-blue-400 text-xs text-slate-200 inline-flex items-center gap-1"
              >
                <SwitchCamera className="w-3.5 h-3.5 text-blue-400" />
                <span>Flip Cam</span>
              </button>
            </div>

            {/* Right 8 Cols: Ask J.A.R.V.I.S. About What Is Shown on Camera */}
            <div className="lg:col-span-8 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs text-slate-300 flex items-center gap-2">
                  <Eye className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="font-semibold text-[#f8fafc]">
                    J.A.R.V.I.S. Live Optical Recognition
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-400">
                    {status === 'connected'
                      ? 'Streaming camera frames (every 2s) directly to Gemini 3.8 Live voice session — just speak or click below'
                      : 'Show any chart, gadget, document, or object to your camera and ask J.A.R.V.I.S.'}
                  </span>
                </div>
              </div>

              <form
                onSubmit={handleAskAboutCameraFrame}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
              >
                <label htmlFor="camera-vision-question-input" className="sr-only">
                  Ask J.A.R.V.I.S. about what is on camera
                </label>
                <input
                  id="camera-vision-question-input"
                  type="text"
                  value={cameraQuestion}
                  onChange={(e) => setCameraQuestion(e.target.value)}
                  placeholder="Tanyakan apa yang Anda tunjukkan di kamera (misal: 'Apa yang saya pegang ini?' atau 'Analisis chart di layar HP saya')..."
                  className="flex-1 bg-[#1a2234] border border-white/[0.08] rounded-lg px-3.5 py-2 text-xs text-[#f8fafc] placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={isAnalyzingFrame}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>
                    {isAnalyzingFrame
                      ? 'Scanning Camera Frame...'
                      : 'Snap & Ask J.A.R.V.I.S.'}
                  </span>
                </button>
              </form>

              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className="text-slate-400">Quick Camera Prompts:</span>
                {[
                  'J.A.R.V.I.S., benda apa yang saya tunjukkan di depan kamera ini?',
                  'Analisis chart saham/crypto yang saya tunjukkan di layar ini.',
                  'Baca dan rangkum dokumen atau teks yang terlihat di kamera.',
                ].map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCameraQuestion(q)}
                    className="px-2.5 py-1 rounded-md bg-[#1a2234] border border-white/[0.08] hover:border-blue-500/50 text-slate-300 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Integrated Quick Voice Dispatch Bar (Always available when LiveVoiceBridge is open) */}
        <form
          onSubmit={handleSendTextToLive}
          className="flex items-center gap-2 sm:gap-2.5 p-2 sm:px-3.5 sm:py-2 rounded-xl bg-[#0a0e17]/80 border border-white/[0.08]"
        >
          <label
            htmlFor="live-voice-text-input"
            className="hidden sm:block text-xs font-medium text-slate-400 whitespace-nowrap shrink-0"
          >
            Live Voice Dispatch:
          </label>
          <input
            id="live-voice-text-input"
            type="text"
            value={textProbe}
            onChange={(e) => setTextProbe(e.target.value)}
            placeholder="Kirim pesan lisan ke sesi live..."
            className="flex-1 min-w-0 bg-[#1a2234] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs text-[#f8fafc] placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            data-testid="live-voice-dispatch-submit-btn"
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <Send className="w-3 h-3" />
            <span className="hidden sm:inline">Transmit to Live</span>
            <span className="sm:hidden">Kirim</span>
          </button>
        </form>
      </div>
    </section>
  );
};
