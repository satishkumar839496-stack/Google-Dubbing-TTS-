import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Radio,
  Volume2,
  AlertCircle,
  Send,
} from 'lucide-react';
import { float32To16BitPcmBase64 } from '../lib/audioUtils';

const PCM_WORKLET_CODE = `
class VoxTubePcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(2048);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (input && input[0]) {
      const channel = input[0];
      for (let i = 0; i < channel.length; i++) {
        this._buffer[this._offset++] = channel[i];
        if (this._offset >= this._buffer.length) {
          this.port.postMessage(this._buffer.slice(0));
          this._offset = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('voxtube-pcm-capture', VoxTubePcmCaptureProcessor);
`;

interface LiveVoiceCopilotProps {
  currentScript?: string;
}

function downsampleFloat32To16kHz(buffer: Float32Array, sourceRate: number): Float32Array {
  if (!sourceRate || sourceRate === 16000) return buffer;
  const ratio = sourceRate / 16000;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = buffer[Math.min(idx, buffer.length - 1)];
    const s1 = buffer[Math.min(idx + 1, buffer.length - 1)];
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

export const LiveVoiceCopilot: React.FC<LiveVoiceCopilotProps> = ({ currentScript }) => {
  const [liveMode, setLiveMode] = useState<'copilot' | 'translate'>('copilot');
  const [targetLangCode, setTargetLangCode] = useState<string>('hi');
  const [isConnected, setIsConnected] = useState(false);
  const [isMicActive, setIsMicActive] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [customMessage, setCustomMessage] = useState('');
  const [sessionLog, setSessionLog] = useState<string[]>([
    'Welcome to VoxTube Live Co-Pilot! Connect with Gemini 4 Live for voice coaching, or switch to Live Translate (70+ world languages) for real-time speech-to-speech interpretation.',
  ]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const workletUrlRef = useRef<string | null>(null);
  const isMicMutedRef = useRef<boolean>(false);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const activeTranscriptRef = useRef<{ speaker: 'user' | 'ai' | null }>({ speaker: null });

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessionLog]);

  const cleanupAudioAndStreams = () => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];

    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      workletNodeRef.current = null;
    }
    if (workletUrlRef.current) {
      URL.revokeObjectURL(workletUrlRef.current);
      workletUrlRef.current = null;
    }
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      scriptProcessorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close();
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      void outputAudioCtxRef.current.close();
      outputAudioCtxRef.current = null;
    }
    isMicMutedRef.current = false;
    setIsMicMuted(false);
    setIsMicActive(false);
    setIsAiSpeaking(false);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      disconnectLive();
    };
  }, []);

  const connectLive = async () => {
    try {
      setErrorMsg(null);
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/live-ws?mode=${encodeURIComponent(liveMode)}&targetLang=${encodeURIComponent(targetLangCode)}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      // Prepare 24kHz AudioContext for Gemini Live output playback
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const outputCtx = new AudioCtxClass({ sampleRate: 24000 });
      outputAudioCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      ws.onopen = async () => {
        if (wsRef.current !== ws) return;
        setIsConnected(true);
        const activeModel = liveMode === 'translate' ? `gemini-4-live-translate (${targetLangCode})` : 'gemini-4-live';
        setSessionLog((prev) => [...prev, `Live session connected with ${activeModel}. Starting microphone...`]);
        await startMicCapture(ws);
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.error) {
            setErrorMsg(msg.error);
            setSessionLog((prev) => [...prev, `Error: ${msg.error}`]);
            return;
          }

          if (msg.closed) {
            cleanupAudioAndStreams();
            setIsConnected(false);
            setSessionLog((prev) => [...prev, 'Live session closed by server.']);
            return;
          }

          if (msg.inputTranscript) {
            const chunk = String(msg.inputTranscript);
            setSessionLog((prev) => {
              if (activeTranscriptRef.current.speaker === 'user' && prev.length > 0) {
                const updated = [...prev];
                updated[updated.length - 1] = `${updated[updated.length - 1]}${chunk}`;
                return updated;
              }
              activeTranscriptRef.current.speaker = 'user';
              return [...prev, `You (Voice): ${chunk}`];
            });
          }

          if (msg.outputTranscript) {
            const chunk = String(msg.outputTranscript);
            setSessionLog((prev) => {
              if (activeTranscriptRef.current.speaker === 'ai' && prev.length > 0) {
                const updated = [...prev];
                updated[updated.length - 1] = `${updated[updated.length - 1]}${chunk}`;
                return updated;
              }
              activeTranscriptRef.current.speaker = 'ai';
              return [...prev, `Gemini Live: ${chunk}`];
            });
          }

          if (msg.turnComplete) {
            activeTranscriptRef.current.speaker = null;
          }

          if (msg.interrupted) {
            activeTranscriptRef.current.speaker = null;
            activeSourcesRef.current.forEach((src) => {
              try {
                src.stop();
              } catch {
                // ignore
              }
            });
            activeSourcesRef.current = [];
            if (outputAudioCtxRef.current) {
              nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
            }
            setIsAiSpeaking(false);
            return;
          }

          if (msg.audio) {
            play24kHzPcmChunk(msg.audio);
          }
        } catch (e) {
          console.error('Error handling live message:', e);
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        activeTranscriptRef.current.speaker = null;
        cleanupAudioAndStreams();
        setIsConnected(false);
        setSessionLog((prev) => [...prev, 'Session closed and microphone released.']);
      };

      ws.onerror = (err) => {
        console.error('Live WS error:', err);
        activeTranscriptRef.current.speaker = null;
        cleanupAudioAndStreams();
        setIsConnected(false);
        setErrorMsg('WebSocket connection failed. Verify server is running.');
      };
    } catch (err: any) {
      console.error('Failed to start Live session:', err);
      cleanupAudioAndStreams();
      setErrorMsg(err.message || 'Failed to start Live session');
    }
  };

  const sendPcmFrame = (channelData: Float32Array) => {
    if (isMicMutedRef.current) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      const sourceRate = inputAudioCtxRef.current?.sampleRate || 16000;
      const resampled = downsampleFloat32To16kHz(channelData, sourceRate);
      const base64Pcm = float32To16BitPcmBase64(resampled);
      wsRef.current.send(JSON.stringify({ audio: base64Pcm }));
    }
  };

  const startMicCapture = async (activeWs: WebSocket) => {
    try {
      // 16kHz AudioContext for Gemini Live input
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const inputCtx = new AudioCtxClass({ sampleRate: 16000 });
      inputAudioCtxRef.current = inputCtx;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 16000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (wsRef.current !== activeWs || activeWs.readyState !== WebSocket.OPEN) {
        stream.getTracks().forEach((t) => t.stop());
        void inputCtx.close();
        if (inputAudioCtxRef.current === inputCtx) {
          inputAudioCtxRef.current = null;
        }
        return;
      }
      mediaStreamRef.current = stream;

      const source = inputCtx.createMediaStreamSource(stream);

      if (inputCtx.audioWorklet) {
        const blob = new Blob([PCM_WORKLET_CODE], { type: 'application/javascript' });
        const workletUrl = URL.createObjectURL(blob);
        workletUrlRef.current = workletUrl;
        await inputCtx.audioWorklet.addModule(workletUrl);
        const workletNode = new AudioWorkletNode(inputCtx, 'voxtube-pcm-capture');
        workletNodeRef.current = workletNode;
        workletNode.port.onmessage = (event) => {
          if (event.data instanceof Float32Array) {
            sendPcmFrame(event.data);
          }
        };
        source.connect(workletNode);
        workletNode.connect(inputCtx.destination);
      } else {
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        scriptProcessorRef.current = processor;
        processor.onaudioprocess = (e) => {
          sendPcmFrame(e.inputBuffer.getChannelData(0));
        };
        source.connect(processor);
        processor.connect(inputCtx.destination);
      }

      isMicMutedRef.current = false;
      setIsMicMuted(false);
      setIsMicActive(true);
      setSessionLog((prev) => [...prev, 'Microphone active (16kHz AudioWorklet). Speak to your AI Co-Pilot anytime!']);
    } catch (err: any) {
      console.error('Mic capture error:', err);
      setErrorMsg('Microphone access failed. Please grant permission.');
    }
  };

  const toggleMicMute = () => {
    const nextMuted = !isMicMuted;
    isMicMutedRef.current = nextMuted;
    setIsMicMuted(nextMuted);
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
    setSessionLog((prev) => [...prev, nextMuted ? 'Microphone muted.' : 'Microphone unmuted.']);
  };

  // Playback 24kHz raw PCM little-endian
  const play24kHzPcmChunk = (base64Audio: string) => {
    const ctx = outputAudioCtxRef.current;
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const binaryString = atob(base64Audio);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    const int16 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768.0;
    }

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + buffer.duration;

    setIsAiSpeaking(true);
    activeSourcesRef.current.push(source);

    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0) {
        setIsAiSpeaking(false);
      }
    };
  };

  const disconnectLive = () => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    cleanupAudioAndStreams();
    setIsConnected(false);
  };

  const sendQuickTextPrompt = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ text: trimmed }));
      setSessionLog((prev) => [...prev, `You: ${trimmed}`]);
    }
  };

  const handleSendCustomMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customMessage.trim()) return;
    sendQuickTextPrompt(customMessage);
    setCustomMessage('');
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center space-x-2">
            <Radio className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">Live Voice Co-Pilot</h2>
            <span className="text-[11px] font-mono text-emerald-300">
              · {liveMode === 'translate' ? 'gemini-4-live-translate' : 'gemini-4-live'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Real-time voice director &amp; 70+ language speech-to-speech live translator
          </p>
        </div>

        {/* Mode Selector & Connect Button */}
        {!isConnected ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Live API mode"
              value={liveMode}
              onChange={(e) => setLiveMode(e.target.value as 'copilot' | 'translate')}
              className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-xl px-2.5 py-2 focus:outline-none focus:border-emerald-500"
            >
              <option value="copilot">🎙️ AI Voice Co-Pilot (Gemini 4 Live)</option>
              <option value="translate">🌐 Live Speech Translator (70+ Languages)</option>
            </select>
            {liveMode === 'translate' && (
              <select
                aria-label="Live translation target language"
                value={targetLangCode}
                onChange={(e) => setTargetLangCode(e.target.value)}
                className="bg-slate-950 border border-indigo-600/60 text-indigo-200 text-xs rounded-xl px-2.5 py-2 focus:outline-none"
              >
                <option value="hi">Hindi (hi)</option>
                <option value="en">English (en)</option>
                <option value="es">Spanish (es)</option>
                <option value="fr">French (fr)</option>
                <option value="de">German (de)</option>
                <option value="pt">Portuguese (pt)</option>
                <option value="ja">Japanese (ja)</option>
                <option value="ko">Korean (ko)</option>
                <option value="zh">Chinese (zh)</option>
                <option value="ar">Arabic (ar)</option>
                <option value="ru">Russian (ru)</option>
                <option value="bn">Bengali (bn)</option>
                <option value="ta">Tamil (ta)</option>
                <option value="te">Telugu (te)</option>
                <option value="mr">Marathi (mr)</option>
                <option value="ur">Urdu (ur)</option>
                <option value="id">Indonesian (id)</option>
                <option value="tr">Turkish (tr)</option>
              </select>
            )}
            <button
              onClick={connectLive}
              className="flex items-center justify-center space-x-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-emerald-600/30 transition whitespace-nowrap"
            >
              <Radio className="w-4 h-4" />
              <span>{liveMode === 'translate' ? 'Start Live Translate' : 'Connect Live Co-Pilot'}</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={toggleMicMute}
              disabled={!isMicActive}
              className={`flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl font-semibold text-xs transition border ${
                isMicMuted
                  ? 'bg-amber-600/20 border-amber-500/60 text-amber-200 hover:bg-amber-600/30'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
              }`}
              title={isMicMuted ? 'Unmute microphone' : 'Mute microphone without ending session'}
            >
              {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-emerald-400" />}
              <span>{isMicMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
            </button>
            <button
              onClick={disconnectLive}
              className="flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs sm:text-sm shadow transition whitespace-nowrap"
            >
              <MicOff className="w-4 h-4" />
              <span>End Session</span>
            </button>
          </div>
        )}
      </div>

      {/* Visual Indicator of Live Audio Stream */}
      <div className="bg-slate-950 rounded-2xl border border-slate-800 p-6 flex flex-col items-center justify-center text-center space-y-4">
        <div className="relative">
          <div
            className={`w-24 h-24 rounded-full flex items-center justify-center transition-all duration-300 ${
              isAiSpeaking
                ? 'bg-purple-600/30 ring-8 ring-purple-500/20 scale-105'
                : isMicActive && !isMicMuted
                ? 'bg-emerald-600/30 ring-8 ring-emerald-500/20'
                : isMicMuted
                ? 'bg-amber-600/20 ring-4 ring-amber-500/20'
                : 'bg-slate-900 ring-2 ring-slate-800'
            }`}
          >
            {isAiSpeaking ? (
              <Volume2 className="w-10 h-10 text-purple-400 animate-bounce" />
            ) : isMicMuted ? (
              <MicOff className="w-10 h-10 text-amber-400" />
            ) : isMicActive ? (
              <Mic className="w-10 h-10 text-emerald-400 animate-pulse" />
            ) : (
              <Radio className="w-10 h-10 text-slate-600" />
            )}
          </div>

          {isConnected && (
            <span className="absolute bottom-0 right-0 w-4 h-4 rounded-full bg-emerald-500 ring-2 ring-slate-950 animate-ping" />
          )}
        </div>

        <div>
          <h3 className="text-sm font-semibold text-white">
            {isAiSpeaking
              ? 'Gemini Live is Speaking...'
              : isMicMuted
              ? 'Microphone Muted (Type below or Unmute)'
              : isMicActive
              ? 'Listening to you live (16kHz PCM)...'
              : 'Co-Pilot is Standby'}
          </h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm">
            {isConnected
              ? 'Speak naturally into your mic or send a text message below for instant voice coaching.'
              : 'Click "Connect Live Co-Pilot" to initiate real-time audio interaction with Gemini Live API.'}
          </p>
        </div>

        {/* Quick prompt triggers & Custom Text Chat Input */}
        {isConnected && (
          <div className="w-full max-w-lg space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => sendQuickTextPrompt('How should I structure the first 30 seconds of my video to maximize retention?')}
                className="text-xs px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
              >
                Retention Structure
              </button>
              <button
                type="button"
                onClick={() => sendQuickTextPrompt('Give me a high-energy intro hook for an AI tech review.')}
                className="text-xs px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
              >
                Tech Hook Ideas
              </button>
              <button
                type="button"
                onClick={() => sendQuickTextPrompt('Suggest natural pauses and breathing points for a dramatic voiceover.')}
                className="text-xs px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 transition"
              >
                Vocal Coaching
              </button>
              {currentScript && currentScript.trim() && (
                <button
                  type="button"
                  onClick={() =>
                    sendQuickTextPrompt(
                      `Please review my current video script and give quick vocal delivery coaching:\n\n${currentScript.slice(0, 1200)}`
                    )
                  }
                  className="text-xs px-3 py-1.5 rounded-lg bg-indigo-950/70 hover:bg-indigo-900/70 text-indigo-200 border border-indigo-700/60 transition"
                >
                  Coach My Current Script
                </button>
              )}
            </div>

            <form onSubmit={handleSendCustomMessage} className="flex items-center gap-2">
              <input
                type="text"
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Type a custom message or script line to Gemini Live..."
                className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={!customMessage.trim()}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center space-x-1.5 transition"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Session Log */}
      <div className="bg-slate-950/80 rounded-xl border border-slate-800/80 p-3 text-xs space-y-1.5 font-mono text-slate-300 max-h-48 overflow-y-auto">
        <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase tracking-wider font-sans mb-1">
          <span>Live Session Transcript &amp; Status Log:</span>
          {sessionLog.length > 1 && (
            <button
              type="button"
              onClick={() =>
                setSessionLog(['Transcript cleared. Ready for live voice direction.'])
              }
              className="text-slate-400 hover:text-slate-200 transition normal-case"
            >
              Clear Log
            </button>
          )}
        </div>
        {sessionLog.map((log, idx) => (
          <div
            key={idx}
            className={`leading-relaxed ${
              log.startsWith('Gemini Live:')
                ? 'text-purple-300'
                : log.startsWith('You')
                ? 'text-emerald-300'
                : 'text-slate-300'
            }`}
          >
            {log}
          </div>
        ))}
        <div ref={logEndRef} />
      </div>

      {/* Error message */}
      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-xl text-xs flex items-center space-x-2 bg-red-950/60 border border-red-800 text-red-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
};
