import React, { useState, useRef, useEffect } from 'react';
import {
  Mic,
  Square,
  Play,
  RotateCcw,
  Sparkles,
  CheckCircle,
  AlertCircle,
  Volume2,
  Cpu,
  Layers,
  ChevronRight,
  ShieldCheck,
  Zap,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { CREATOR_SAMPLE_SCRIPT, base64ToBlobUrl, parseApiJsonResponse, base64ToUint8Array } from '../lib/audioUtils';
import { cleanAndSoftenAudioSource } from '../lib/noiseCleaner';
import { ClonedVoiceItem } from '../lib/firebase';

interface VoiceLabProps {
  onVoiceCloned: (voice: Omit<ClonedVoiceItem, 'userId'>) => void;
  userId?: string | null;
}

export const VoiceLab: React.FC<VoiceLabProps> = ({ onVoiceCloned, userId }) => {
  const [currentLineIndex, setCurrentLineIndex] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState<Blob | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);

  // Form settings for cloned voice
  const [voiceName, setVoiceName] = useState('');
  const [voiceDescription, setVoiceDescription] = useState('');
  const [enableNoiseFilter, setEnableNoiseFilter] = useState(true);
  const [enableCompression, setEnableCompression] = useState(true);

  // Processing state
  const [isProcessing, setIsProcessing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<any | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [isAuditioning, setIsAuditioning] = useState(false);
  const [auditionUrl, setAuditionUrl] = useState<string | null>(null);
  const [isCleaningSample, setIsCleaningSample] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const recordingAudioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const uploadSampleInputRef = useRef<HTMLInputElement | null>(null);
  const [analyzedAudioUsed, setAnalyzedAudioUsed] = useState(false);

  const cleanupCaptureResources = () => {
    if (levelRafRef.current) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    setMicLevel(0);
    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach((track) => track.stop());
      rawStreamRef.current = null;
    }
    if (recordingAudioCtxRef.current) {
      void recordingAudioCtxRef.current.close();
      recordingAudioCtxRef.current = null;
    }
  };

  // Revoke previous recorded audio URL when replaced
  useEffect(() => {
    return () => {
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }
    };
  }, [recordedAudioUrl]);

  // Clean up timer and mic capture resources only on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      cleanupCaptureResources();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (auditionUrl) {
        URL.revokeObjectURL(auditionUrl);
      }
    };
  }, [auditionUrl]);

  // Start recording 10-line sample with real Web Audio 80Hz HPF + 3:1 Dynamics Compressor
  const handleStartRecording = async () => {
    try {
      setStatusMessage(null);
      cleanupCaptureResources();

      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: enableNoiseFilter,
          autoGainControl: true,
        },
      });
      rawStreamRef.current = rawStream;

      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtxClass();
      recordingAudioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(rawStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      let streamToRecord: MediaStream = rawStream;
      if (enableNoiseFilter || enableCompression) {
        const hpf = ctx.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = enableNoiseFilter ? 80 : 20;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = enableCompression ? -20 : 0;
        compressor.knee.value = enableCompression ? 18 : 0;
        compressor.ratio.value = enableCompression ? 3 : 1;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.2;

        const dest = ctx.createMediaStreamDestination();
        source.connect(hpf);
        hpf.connect(compressor);
        compressor.connect(analyser);
        compressor.connect(dest);
        streamToRecord = dest.stream;
      } else {
        source.connect(analyser);
      }

      const timeData = new Uint8Array(analyser.fftSize);
      const updateMicMeter = () => {
        if (!recordingAudioCtxRef.current) return;
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        setMicLevel(Math.min(100, Math.round(rms * 280)));
        levelRafRef.current = requestAnimationFrame(updateMicMeter);
      };
      levelRafRef.current = requestAnimationFrame(updateMicMeter);

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const mediaRecorder = preferredMime
        ? new MediaRecorder(streamToRecord, { mimeType: preferredMime })
        : new MediaRecorder(streamToRecord);

      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        const mimeType = mediaRecorder.mimeType || 'audio/webm';
        const rawBlob = new Blob(audioChunksRef.current, { type: mimeType });
        cleanupCaptureResources();
        void handleFinalizeVoiceSample(rawBlob);
      };

      mediaRecorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);

      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err: any) {
      console.error('Recording error:', err);
      cleanupCaptureResources();
      setStatusMessage({
        type: 'error',
        text: 'Microphone access denied. Please grant microphone permissions to record your voice.',
      });
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const handleFinalizeVoiceSample = async (rawBlob: Blob, label?: string) => {
    if (!rawBlob || rawBlob.size < 256) {
      setStatusMessage({ type: 'error', text: 'Audio sample was empty or unreadable.' });
      return;
    }

    if (!enableNoiseFilter) {
      setRecordedAudioBlob(rawBlob);
      const url = URL.createObjectURL(rawBlob);
      setRecordedAudioUrl(url);
      if (label) {
        setStatusMessage({ type: 'success', text: `Loaded "${label}" ready for Voice Design calibration.` });
      }
      return;
    }

    try {
      setIsCleaningSample(true);
      const cleaned = await cleanAndSoftenAudioSource(rawBlob, {
        engineMode: 'auto',
        rnnoiseStrength: 0.88,
        deHumAndRumble: true,
        vadGateStrength: 0.55,
        softenerPreset: 'none',
        outputFormat: 'auto',
        includeOriginalBlob: false,
      });
      const bytes = base64ToUint8Array(cleaned.cleanedBase64);
      const cleanedBlob = new Blob([bytes], { type: cleaned.cleanedMimeType });
      setRecordedAudioBlob(cleanedBlob);
      setRecordedAudioUrl(cleaned.cleanedBlobUrl);
      setRecordingSeconds((prev) => prev || Math.round(cleaned.durationSec));
      const modeNote =
        cleaned.methodUsed === 'lite-web-audio' ? 'Low-RAM Lite DSP' : '3-Mode RNNoise';
      setStatusMessage({
        type: 'success',
        text: `${label ? `Cleaned "${label}"` : 'Voice sample cleaned'} with ${modeNote} (-${cleaned.noiseFloorReductionDb.toFixed(1)} dB noise floor)!`,
      });
    } catch {
      setRecordedAudioBlob(rawBlob);
      const url = URL.createObjectURL(rawBlob);
      setRecordedAudioUrl(url);
    } finally {
      setIsCleaningSample(false);
    }
  };

  const handleUploadSampleFile = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
      setStatusMessage({ type: 'error', text: 'Please select a valid voice recording or video file.' });
      return;
    }
    setStatusMessage(null);
    void handleFinalizeVoiceSample(file, file.name);
  };

  const handleResetRecording = () => {
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    setRecordedAudioBlob(null);
    setRecordedAudioUrl(null);
    setRecordingSeconds(0);
    setCurrentLineIndex(0);
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  // Run the Voice Design Analysis Pipeline (with actual recorded mic audio when present)
  const handleCloneVoice = async () => {
    if (!voiceName.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter a name for your voice profile.' });
      return;
    }

    try {
      setIsProcessing(true);
      setStatusMessage(null);

      let audioBase64: string | undefined;
      let audioMimeType: string | undefined;
      if (recordedAudioBlob && recordedAudioBlob.size > 0 && recordedAudioBlob.size <= 8 * 1024 * 1024) {
        audioBase64 = await blobToBase64(recordedAudioBlob);
        audioMimeType = recordedAudioBlob.type || 'audio/webm';
      }

      const res = await fetch('/api/voice-clone/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceName,
          linesRecorded: currentLineIndex + 1,
          sampleDurationSec: recordingSeconds || 20,
          userNotes: voiceDescription,
          audioBase64,
          audioMimeType,
          noiseFilterEnabled: enableNoiseFilter,
          compressionEnabled: enableCompression,
        }),
      });

      const data = await parseApiJsonResponse(res);
      if (!res.ok) throw new Error(data.error || 'Voice profile analysis failed');

      setAnalysisResult(data.profile);
      setAnalyzedAudioUsed(Boolean(data.analyzedAudio));

      // Create new Custom Voice Profile Item
      const newVoice: Omit<ClonedVoiceItem, 'userId'> = {
        id: `voice_${Date.now()}`,
        voiceName: data.profile.voiceName,
        description: voiceDescription,
        targetPitch: String(data.profile.recommendedPitch ?? 0),
        baseVoice: data.profile.suggestedBaseVoice || 'Puck',
        personaPrompt: data.profile.personaPrompt,
        noiseGateEnabled: enableNoiseFilter ? 'true' : 'false',
        recommendedSpeed: String(data.profile.recommendedSpeed ?? 1.0),
        createdAt: new Date().toISOString(),
      };

      onVoiceCloned(newVoice);

      setStatusMessage({
        type: 'success',
        text: data.analyzedAudio
          ? `Recorded mic audio analyzed! Voice profile "${data.profile.voiceName}" created and added to Studio!`
          : `Voice profile "${data.profile.voiceName}" calibrated and added to Studio voice selection!`,
      });
    } catch (err: any) {
      console.error('Voice design error:', err);
      setStatusMessage({ type: 'error', text: err.message || 'Voice profile calibration failed.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleAuditionVoice = async () => {
    if (!analysisResult) return;
    try {
      setIsAuditioning(true);
      setStatusMessage(null);
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `Hey creators! This is ${analysisResult.voiceName || voiceName} speaking live from VoxTube Studio. <breath> Let's record something amazing today.`,
          voiceName: analysisResult.suggestedBaseVoice || 'Puck',
          personaPrompt: analysisResult.personaPrompt || voiceDescription,
          speed: analysisResult.recommendedSpeed ?? 1.0,
          pitch: analysisResult.recommendedPitch ?? 0,
          ttsModel: 'auto',
        }),
      });
      const data = await parseApiJsonResponse(res);
      if (!res.ok) {
        throw new Error(data.error || 'Audition synthesis failed');
      }
      if (auditionUrl) {
        URL.revokeObjectURL(auditionUrl);
      }
      const nextUrl = base64ToBlobUrl(data.audioData, 'audio/wav');
      setAuditionUrl(nextUrl);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to generate voice audition.' });
    } finally {
      setIsAuditioning(false);
    }
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-6">
      {/* Header */}
      <div className="border-b border-slate-800 pb-4">
        <div className="flex items-center space-x-2">
          <div className="p-2 rounded-xl bg-purple-600/20 border border-purple-500/30 text-purple-400">
            <Mic className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Voice Lab: Voice Design &amp; Calibration</h2>
            <p className="text-xs text-slate-400">
              Record a 10-line voice sample directly from your browser to calibrate your custom Gemini voice persona
            </p>
          </div>
        </div>
      </div>

      {/* 10-Line Creator Teleprompter */}
      <div className="bg-slate-950 rounded-2xl border border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-purple-400 uppercase tracking-wider flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" />
            Calibration Teleprompter: Line {currentLineIndex + 1} of {CREATOR_SAMPLE_SCRIPT.length}
          </span>
          <div className="flex items-center space-x-1">
            {CREATOR_SAMPLE_SCRIPT.map((_, i) => (
              <span
                key={i}
                className={`w-2 h-2 rounded-full transition-all ${
                  i === currentLineIndex
                    ? 'w-6 bg-purple-500'
                    : i < currentLineIndex
                    ? 'bg-purple-800'
                    : 'bg-slate-800'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Highlighted Prompt line to read aloud */}
        <div className="bg-slate-900/80 border border-purple-900/30 rounded-xl p-5 text-center min-h-[90px] flex items-center justify-center">
          <p className="text-base sm:text-lg font-medium text-white italic transition-all">
            "{CREATOR_SAMPLE_SCRIPT[currentLineIndex]}"
          </p>
        </div>

        {/* Next / Previous line buttons */}
        <div className="flex items-center justify-between text-xs">
          <button
            onClick={() => setCurrentLineIndex((prev) => Math.max(0, prev - 1))}
            disabled={currentLineIndex === 0}
            className="text-slate-400 hover:text-white disabled:opacity-30"
          >
            ← Previous Line
          </button>
          <button
            onClick={() => setCurrentLineIndex((prev) => Math.min(CREATOR_SAMPLE_SCRIPT.length - 1, prev + 1))}
            disabled={currentLineIndex === CREATOR_SAMPLE_SCRIPT.length - 1}
            className="flex items-center space-x-1 text-purple-400 hover:text-purple-300 disabled:opacity-30 font-medium"
          >
            <span>Next Line</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Recording Controls */}
      <div className="bg-slate-950/70 rounded-2xl border border-slate-800 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          {/* Record button, Upload Existing Sample & Timer */}
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={uploadSampleInputRef}
              type="file"
              accept="audio/*,video/*"
              className="hidden"
              onChange={(e) => {
                handleUploadSampleFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />

            {!isRecording ? (
              <button
                onClick={handleStartRecording}
                disabled={isCleaningSample}
                className="flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-red-600/30 transition"
              >
                <Mic className="w-4 h-4" />
                <span>Start Mic Recording</span>
              </button>
            ) : (
              <button
                onClick={handleStopRecording}
                className="flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-amber-600/30 animate-pulse transition"
              >
                <Square className="w-4 h-4 fill-white" />
                <span>Stop Recording ({recordingSeconds}s)</span>
              </button>
            )}

            {!isRecording && (
              <button
                type="button"
                onClick={() => uploadSampleInputRef.current?.click()}
                disabled={isCleaningSample}
                className="flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-xs transition disabled:opacity-50"
                title="Upload an existing voice recording to clean with 3-Mode RNNoise and calibrate"
              >
                {isCleaningSample ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-teal-400" />
                ) : (
                  <Upload className="w-3.5 h-3.5 text-teal-400" />
                )}
                <span>{isCleaningSample ? 'Cleaning Sample...' : 'Upload Voice Recording'}</span>
              </button>
            )}

            {recordedAudioUrl && !isRecording && (
              <button
                onClick={handleResetRecording}
                className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                title="Re-record sample"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Audio Playback of Recorded Sample */}
          {recordedAudioUrl && (
            <div className="flex items-center space-x-2 bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-800">
              <Volume2 className="w-4 h-4 text-purple-400" />
              <audio src={recordedAudioUrl} controls className="h-8 max-w-[200px]" />
            </div>
          )}
        </div>

        {/* Live Microphone Input Meter */}
        {isRecording && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5 text-red-400 font-medium">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                Live Mic Input Level
              </span>
              <span className="font-mono tabular-nums text-slate-300">{micLevel}%</span>
            </div>
            <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
              <div
                className={`h-full transition-all duration-75 ${
                  micLevel > 82
                    ? 'bg-red-500'
                    : micLevel > 45
                    ? 'bg-emerald-400'
                    : 'bg-purple-500'
                }`}
                style={{ width: `${micLevel}%` }}
              />
            </div>
          </div>
        )}

        {/* Audio Enhancement Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80 text-xs">
          <label className="flex items-center space-x-2 cursor-pointer text-slate-300">
            <input
              type="checkbox"
              checked={enableNoiseFilter}
              onChange={(e) => setEnableNoiseFilter(e.target.checked)}
              className="rounded bg-slate-900 border-slate-700 text-purple-600 focus:ring-purple-500"
            />
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              3-Mode AI Noise Cleaner (RNNoise WASM + 85Hz + Hum Cut)
            </span>
          </label>

          <label className="flex items-center space-x-2 cursor-pointer text-slate-300">
            <input
              type="checkbox"
              checked={enableCompression}
              onChange={(e) => setEnableCompression(e.target.checked)}
              className="rounded bg-slate-900 border-slate-700 text-purple-600 focus:ring-purple-500"
            />
            <span className="flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              Soft-Knee Studio Dynamics Compression (3:1 Ratio)
            </span>
          </label>
        </div>
      </div>

      {/* Voice Profile Configuration & Pipeline Selection */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Profile Name & Description */}
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-slate-300">Voice Profile Name</label>
            <input
              type="text"
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              placeholder="e.g. Alex Tech Channel Voice"
              className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-300">Voice Persona Description</label>
            <textarea
              rows={2}
              value={voiceDescription}
              onChange={(e) => setVoiceDescription(e.target.value)}
              placeholder="e.g. Crisp, confident, energetic male narrator in his late 20s"
              className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 resize-none"
            />
          </div>
        </div>

        {/* Gemini Voice Design Architecture */}
        <div className="space-y-3 bg-slate-950/60 p-3.5 rounded-xl border border-slate-800 flex flex-col justify-between">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-purple-400" />
              Voice Design Architecture
            </label>

            <div className="bg-slate-900 border border-purple-500/30 text-slate-200 text-xs rounded-lg px-3 py-2 flex items-center justify-between">
              <span className="font-medium text-purple-200">Gemini Voice Design (Instant Studio Persona)</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Active
              </span>
            </div>

            <div className="text-[11px] text-slate-400 space-y-1 pt-1">
              <p className="flex items-center justify-between">
                <span>Noise Filter (80Hz HPF):</span>
                <span className={enableNoiseFilter ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
                  {enableNoiseFilter ? 'Enabled' : 'Bypassed'}
                </span>
              </p>
              <p className="flex items-center justify-between">
                <span>Studio Compression (3:1):</span>
                <span className={enableCompression ? 'text-amber-400 font-medium' : 'text-slate-500'}>
                  {enableCompression ? 'Enabled' : 'Bypassed'}
                </span>
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Once calibrated, this custom persona profile will appear in your Studio TTS voice selection!
          </p>
        </div>
      </div>

      {/* Clone Voice Execution Button */}
      <div className="flex justify-end pt-2">
        <button
          onClick={handleCloneVoice}
          disabled={isProcessing}
          className="flex items-center space-x-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-purple-500 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-purple-600/30 transition"
        >
          {isProcessing ? (
            <>
              <Sparkles className="w-4 h-4 animate-spin" />
              <span>Analyzing & Calibrating Voice Model...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Create Custom Voice Profile</span>
            </>
          )}
        </button>
      </div>

      {/* Analysis Result Display */}
      {analysisResult && (
        <div className="p-4 rounded-xl bg-purple-950/30 border border-purple-800 text-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-purple-300 flex items-center gap-1.5">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              Voice Profile Calibrated Successfully
            </span>
            <div className="flex items-center gap-2">
              {analyzedAudioUsed && (
                <span className="text-[10px] font-mono text-emerald-300">
                  Acoustic Sample Analyzed
                </span>
              )}
              <button
                type="button"
                onClick={handleAuditionVoice}
                disabled={isAuditioning}
                className="flex items-center space-x-1.5 px-3 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-semibold transition"
              >
                {isAuditioning ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Synthesizing...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>Audition Calibrated Voice</span>
                  </>
                )}
              </button>
            </div>
          </div>
          {auditionUrl && (
            <div className="flex items-center gap-2 bg-slate-900/90 border border-purple-700/40 rounded-lg px-3 py-1.5">
              <Volume2 className="w-4 h-4 text-purple-300 shrink-0" />
              <audio src={auditionUrl} controls autoPlay className="h-8 w-full" />
            </div>
          )}
          {analysisResult.detectedTraits && (
            <p className="text-indigo-200">
              <strong>Detected Acoustic Traits:</strong> {analysisResult.detectedTraits}
            </p>
          )}
          <p className="text-slate-200">
            <strong>Persona Prompt:</strong> {analysisResult.personaPrompt}
          </p>
          <p className="text-slate-300 tabular-nums">
            <strong>Acoustic Base:</strong> {analysisResult.suggestedBaseVoice} · Pitch:{' '}
            {analysisResult.recommendedPitch} st · Speed: {analysisResult.recommendedSpeed || 1.0}x
          </p>
          <div className="pt-1 text-slate-400">
            <strong>Mastering Recommendations:</strong>
            <ul className="list-disc list-inside mt-0.5 space-y-0.5">
              {analysisResult.audioEnhancementTips?.map((tip: string, i: number) => (
                <li key={i}>{tip}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Status banner */}
      {statusMessage && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs flex items-center space-x-2 ${
            statusMessage.type === 'error'
              ? 'bg-red-950/60 border border-red-800 text-red-200'
              : 'bg-emerald-950/60 border border-emerald-800 text-emerald-200'
          }`}
        >
          {statusMessage.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}
    </div>
  );
};
