import React, { useState, useRef, useEffect } from 'react';
import {
  Upload,
  Mic,
  Square,
  Sparkles,
  Volume2,
  Download,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  Sliders,
  Film,
  ArrowRight,
  Wand2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AudioDynamicsPreset,
  AudioExportFormat,
  AUDIO_DYNAMICS_CONFIGS,
  AUDIO_EXPORT_FORMATS,
  base64ToBlobUrl,
  cleanNonSpokenScriptMarkers,
  downloadAudioFile,
  mergeBase64AudioClips,
  parseApiJsonResponse,
  revokeBlobUrlSafely,
  splitTextIntoSpeechChunks,
  applyPostProcessingToAudioBuffer,
  base64ToUint8Array,
  encodeAudioBufferToMp3Blob,
  encodeAudioBufferToWavBlob,
  uint8ArrayToBase64,
} from '../lib/audioUtils';
import {
  cleanAndSoftenAudioSource,
  extractCompactAudioBase64ForAnalysis,
  muxCleanedAudioWithVideoFile,
  VoiceCleanEngineMode,
  VoiceCleanResult,
} from '../lib/noiseCleaner';
import {
  GOOGLE_PREBUILT_VOICES,
  VOICE_CHARACTER_PROFILES,
} from '../lib/voiceCharacters';
import { ClonedVoiceItem } from '../lib/firebase';

interface VoiceCleanerStudioProps {
  clonedVoices: ClonedVoiceItem[];
  preferredTextModel?: string;
  preferredTtsModel?: string;
  onSendScriptToStudio?: (title: string, script: string) => void;
  onLoadCleanedAudioInStudio?: (payload: {
    audioData: string;
    audioMimeType: string;
    title: string;
    voiceName: string;
  }) => void;
  onSendMediaToDubbing?: (file: File) => void;
}

export const VoiceCleanerStudio: React.FC<VoiceCleanerStudioProps> = ({
  clonedVoices,
  preferredTextModel,
  preferredTtsModel = 'auto',
  onSendScriptToStudio,
  onLoadCleanedAudioInStudio,
  onSendMediaToDubbing,
}) => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceObjectUrl, setSourceObjectUrl] = useState<string | null>(null);
  const [cleanerMode, setCleanerMode] = useState<'dsp_preserve' | 'ai_revoice'>('dsp_preserve');

  // 3-Mode Open-Source Cleaner Controls
  const [engineMode, setEngineMode] = useState<VoiceCleanEngineMode>('auto');
  const [rnnoiseStrengthPct, setRnnoiseStrengthPct] = useState<number>(88);
  const [deHumEnabled, setDeHumEnabled] = useState<boolean>(true);
  const [vadGateStrengthPct, setVadGateStrengthPct] = useState<number>(56);
  const [softenerPreset, setSoftenerPreset] = useState<AudioDynamicsPreset>('silk-soft');
  const [softSpeed, setSoftSpeed] = useState<number>(1.0);
  const [softPitchSt, setSoftPitchSt] = useState<number>(0);

  // Mic Recorder State
  const [isRecordingMic, setIsRecordingMic] = useState<boolean>(false);
  const [recordingSec, setRecordingSec] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartMsRef = useRef<number>(0);
  const recTimerRef = useRef<number | null>(null);

  // Gemini 0%-Noise Re-Voice State
  const [removeStumbles, setRemoveStumbles] = useState<boolean>(true);
  const [addSoftBreaths, setAddSoftBreaths] = useState<boolean>(true);
  const [isAnalyzingVoice, setIsAnalyzingVoice] = useState<boolean>(false);
  const [detectedLanguage, setDetectedLanguage] = useState<string>('');
  const [detectedIssues, setDetectedIssues] = useState<string>('');
  const [revoiceTranscript, setRevoiceTranscript] = useState<string>('');
  const [revoiceStylePrompt, setRevoiceStylePrompt] = useState<string>(
    'Velvety soft, warm, gentle soothing human voice with calm conversational poise and zero harshness'
  );
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('Zephyr');
  const [selectedCharId, setSelectedCharId] = useState<string>('');

  // Processing & Output State
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [progressLabel, setProgressLabel] = useState<string>('');
  const [cleanResult, setCleanResult] = useState<VoiceCleanResult | null>(null);
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('mp3');
  const [isExportingAudio, setIsExportingAudio] = useState<boolean>(false);

  // Video Export State (when uploaded source is a video)
  const [isRenderingVideo, setIsRenderingVideo] = useState<boolean>(false);
  const [videoRenderPct, setVideoRenderPct] = useState<number>(0);
  const [readyVideoUrl, setReadyVideoUrl] = useState<{ url: string; filename: string } | null>(null);
  const cancelVideoRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const cleanResultRef = useRef<VoiceCleanResult | null>(null);
  const readyVideoUrlRef = useRef<string | null>(null);

  useEffect(() => {
    sourceUrlRef.current = sourceObjectUrl;
  }, [sourceObjectUrl]);

  useEffect(() => {
    cleanResultRef.current = cleanResult;
  }, [cleanResult]);

  useEffect(() => {
    readyVideoUrlRef.current = readyVideoUrl?.url || null;
  }, [readyVideoUrl]);

  useEffect(() => {
    return () => {
      if (recTimerRef.current !== null) window.clearInterval(recTimerRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (sourceUrlRef.current) revokeBlobUrlSafely(sourceUrlRef.current, 0);
      if (cleanResultRef.current?.cleanedBlobUrl) {
        revokeBlobUrlSafely(cleanResultRef.current.cleanedBlobUrl, 0);
      }
      if (cleanResultRef.current?.originalBlobUrl) {
        revokeBlobUrlSafely(cleanResultRef.current.originalBlobUrl, 0);
      }
      if (readyVideoUrlRef.current) revokeBlobUrlSafely(readyVideoUrlRef.current, 0);
    };
  }, []);

  const handleSelectFile = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
      setStatusMessage({
        type: 'error',
        text: 'Please upload a valid audio (MP3, WAV, M4A, WebM, OGG) or video (MP4, WebM, MOV) file.',
      });
      return;
    }

    if (sourceUrlRef.current) revokeBlobUrlSafely(sourceUrlRef.current, 5000);
    if (cleanResultRef.current?.cleanedBlobUrl) {
      revokeBlobUrlSafely(cleanResultRef.current.cleanedBlobUrl, 5000);
    }
    if (cleanResultRef.current?.originalBlobUrl) {
      revokeBlobUrlSafely(cleanResultRef.current.originalBlobUrl, 5000);
    }
    if (readyVideoUrlRef.current) revokeBlobUrlSafely(readyVideoUrlRef.current, 5000);

    setSourceFile(file);
    setSourceObjectUrl(URL.createObjectURL(file));
    setCleanResult(null);
    setReadyVideoUrl(null);
    setDetectedLanguage('');
    setDetectedIssues('');
    setRevoiceTranscript('');
    setStatusMessage({
      type: 'info',
      text: `Loaded "${file.name}". Click "Clean & Soften Voice" to remove background noise and soften harsh frequencies.`,
    });
  };

  const handleStartMic = async () => {
    if (isRecordingMic) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusMessage({ type: 'error', text: 'Microphone recording is unavailable in this browser.' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recChunksRef.current = [];
      recStartMsRef.current = Date.now();
      setRecordingSec(0);
      setIsRecordingMic(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        if (recTimerRef.current !== null) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        setIsRecordingMic(false);

        const blobType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recChunksRef.current, { type: blobType });
        if (blob.size < 256) {
          setStatusMessage({ type: 'error', text: 'Recorded clip was empty. Please try again.' });
          return;
        }
        const ext = blobType.includes('mp4') ? 'm4a' : 'webm';
        const recFile = new File([blob], `recorded-voice-${Date.now()}.${ext}`, {
          type: blobType.split(';')[0] || 'audio/webm',
        });
        handleSelectFile(recFile);
      };

      recorder.start(250);
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec(Math.floor((Date.now() - recStartMsRef.current) / 1000));
      }, 250);
    } catch (err: any) {
      setIsRecordingMic(false);
      setStatusMessage({ type: 'error', text: err?.message || 'Could not access microphone.' });
    }
  };

  const handleStopMic = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  // Run Option A: 3-Mode Open-Source Cleaner + Silk Softener (keeps speaker's real voice)
  const handleRunThreeModeClean = async () => {
    if (!sourceFile || isProcessing) return;
    try {
      setIsProcessing(true);
      setProgressPct(2);
      setProgressLabel('Starting 3-Mode Voice Cleaner...');
      setStatusMessage(null);
      if (readyVideoUrlRef.current) revokeBlobUrlSafely(readyVideoUrlRef.current, 5000);
      setReadyVideoUrl(null);

      const nextResult = await cleanAndSoftenAudioSource(sourceFile, {
        engineMode,
        rnnoiseStrength: rnnoiseStrengthPct / 100,
        deHumAndRumble: deHumEnabled,
        vadGateStrength: vadGateStrengthPct / 100,
        softenerPreset,
        pitchSemitones: softPitchSt,
        playbackSpeed: softSpeed,
        outputFormat: 'auto',
        includeOriginalBlob: true,
        onProgress: (pct, label) => {
          setProgressPct(pct);
          setProgressLabel(label);
        },
      });

      if (cleanResultRef.current?.cleanedBlobUrl) {
        revokeBlobUrlSafely(cleanResultRef.current.cleanedBlobUrl, 10000);
      }
      if (cleanResultRef.current?.originalBlobUrl) {
        revokeBlobUrlSafely(cleanResultRef.current.originalBlobUrl, 10000);
      }

      setCleanResult(nextResult);
      const engineLabel =
        nextResult.methodUsed === 'lite-web-audio'
          ? 'Low-RAM Lite DSP'
          : 'RNNoise AI + Silk Soft';
      setStatusMessage({
        type: 'success',
        text: `${engineLabel} complete! Background noise floor reduced by ${nextResult.noiseFloorReductionDb.toFixed(
          1
        )} dB.${nextResult.fallbackReason ? ` (${nextResult.fallbackReason})` : ''}`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Failed to clean recorded audio.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  // Option B Step 1: Gemini listens to noisy audio & prepares clean human script
  const handleAnalyzeWithGemini = async () => {
    if (!sourceFile || isAnalyzingVoice || isProcessing) return;
    try {
      setIsAnalyzingVoice(true);
      setStatusMessage(null);
      setProgressPct(15);
      setProgressLabel('Extracting compact audio for Gemini speech analysis...');

      const extracted = await extractCompactAudioBase64ForAnalysis(sourceFile);
      setProgressPct(45);
      setProgressLabel('Gemini listening & filtering background noise...');

      const res = await fetch('/api/voice-cleaner/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: extracted.audioBase64,
          audioMimeType: extracted.audioMimeType,
          removeStumbles,
          addSoftBreaths,
          preferredModel: preferredTextModel,
        }),
      });

      const data = await parseApiJsonResponse(res);
      if (!res.ok) throw new Error(data.error || 'Gemini voice analysis failed.');

      const a = data.analysis || {};
      setDetectedLanguage(a.detectedLanguage || '');
      setDetectedIssues(a.detectedNoiseIssues || '');
      setRevoiceTranscript(a.cleanHumanScript || a.rawTranscript || '');
      if (a.speakerTone) setRevoiceStylePrompt(a.speakerTone);
      if (a.recommendedVoice) setSelectedVoiceId(a.recommendedVoice);

      setProgressPct(100);
      setProgressLabel('Clean script extracted!');
      setStatusMessage({
        type: 'success',
        text: `Analyzed (${a.detectedLanguage || 'speech'}) cleanly! Review the script below and click "Synthesize Soft Zero-Noise Voice".`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Could not analyze voice recording.',
      });
    } finally {
      setIsAnalyzingVoice(false);
    }
  };

  // Option B Step 2: Re-synthesize 0%-noise soft human voice with Gemini TTS + Silk Soft mastering
  const handleSynthesizeZeroNoiseRevoice = async () => {
    const cleanScript = cleanNonSpokenScriptMarkers(revoiceTranscript).cleanedText.trim();
    if (!cleanScript || isProcessing) return;

    try {
      setIsProcessing(true);
      setStatusMessage(null);
      setProgressPct(5);
      setProgressLabel('Preparing chunked 0%-noise human synthesis...');

      const matchedClone = clonedVoices.find((c) => c.id === selectedVoiceId);
      const matchedChar = VOICE_CHARACTER_PROFILES.find((c) => c.id === selectedCharId);
      const apiVoiceName = matchedClone ? matchedClone.baseVoice : selectedVoiceId;
      const characterPrompt = matchedChar
        ? `${matchedChar.directorPrompt}. ${revoiceStylePrompt}`
        : revoiceStylePrompt;

      const chunks = splitTextIntoSpeechChunks(cleanScript, 1300);
      const generatedClips: string[] = [];

      for (let i = 0; i < chunks.length; i++) {
        const pct = 10 + Math.round(((i + 0.3) / Math.max(1, chunks.length)) * 65);
        setProgressPct(pct);
        setProgressLabel(`Synthesizing pure human voice part ${i + 1}/${chunks.length}...`);

        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: chunks[i],
            voiceName: apiVoiceName,
            style: revoiceStylePrompt,
            personaPrompt: matchedClone?.personaPrompt,
            characterPrompt,
            ttsModel: preferredTtsModel,
            speed: softSpeed,
            pitch: softPitchSt,
            naturalExpressions: addSoftBreaths,
          }),
        });

        const data = await parseApiJsonResponse(res);
        if (!res.ok) throw new Error(data.error || `Synthesis failed on part ${i + 1}`);
        generatedClips.push(data.audioData);
      }

      setProgressPct(80);
      setProgressLabel('Merging & applying Silk Soft human warmth filter...');
      const mergedBase64 =
        generatedClips.length > 1
          ? await mergeBase64AudioClips(generatedClips, 0.2)
          : generatedClips[0];

      // Master synthesized TTS with selected Silk Soft / Natural dynamics
      const bytes = base64ToUint8Array(mergedBase64);
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtxClass();
      let decoded: AudioBuffer;
      try {
        decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
      } finally {
        await ctx.close().catch(() => {});
      }

      const mastered = await applyPostProcessingToAudioBuffer(decoded, {
        audioDynamics: softenerPreset,
        roomAmbience: 'none',
        pitchSemitones: softPitchSt,
        playbackSpeed: softSpeed,
      });

      const outBlob =
        mastered.duration > 40
          ? await encodeAudioBufferToMp3Blob(mastered, 192)
          : encodeAudioBufferToWavBlob(mastered);
      const outBytes = new Uint8Array(await outBlob.arrayBuffer());
      const outBase64 = uint8ArrayToBase64(outBytes);
      const outMime = outBlob.type || (mastered.duration > 40 ? 'audio/mpeg' : 'audio/wav');
      const outUrl = URL.createObjectURL(outBlob);

      // Prepare original preview URL cleanly without bloating RAM with extra huge base64 strings
      let origUrl = cleanResult?.originalBlobUrl || '';
      const origBase64 = cleanResult?.originalBase64 || '';
      let origMime = cleanResult?.originalMimeType || (sourceFile?.type || 'audio/webm');
      if (!origUrl && sourceFile) {
        if (sourceFile.type.startsWith('video/')) {
          const compact = await extractCompactAudioBase64ForAnalysis(sourceFile);
          origMime = compact.audioMimeType;
          origUrl = base64ToBlobUrl(compact.audioBase64, origMime);
        } else {
          origUrl = URL.createObjectURL(sourceFile);
        }
      } else if (!origUrl) {
        origUrl = outUrl;
        origMime = outMime;
      }

      if (cleanResultRef.current?.cleanedBlobUrl) {
        revokeBlobUrlSafely(cleanResultRef.current.cleanedBlobUrl, 10000);
      }

      setCleanResult({
        cleanedBase64: outBase64,
        cleanedMimeType: outMime,
        cleanedBlobUrl: outUrl,
        originalBase64: origBase64,
        originalMimeType: origMime,
        originalBlobUrl: origUrl,
        durationSec: Number(mastered.duration.toFixed(2)),
        sampleRate: mastered.sampleRate,
        speechActivityPct: 100,
        noiseFloorReductionDb: 48,
        methodUsed: 'gemini-revoice',
      });

      setProgressPct(100);
      setProgressLabel('Pure 0%-noise soft human voice ready!');
      setStatusMessage({
        type: 'success',
        text: 'Generated 100% noise-free natural soft human speech!',
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Failed to synthesize clean human voice.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadCleanedAudio = async () => {
    if (!cleanResult || isExportingAudio) return;
    try {
      setIsExportingAudio(true);
      const baseSlug = (sourceFile?.name || 'voxtube-clean-voice')
        .replace(/\.[^.]+$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-');
      await downloadAudioFile(
        cleanResult.cleanedBase64,
        `${baseSlug}-clean-soft`,
        undefined,
        exportFormat,
        true
      );
      setStatusMessage({
        type: 'success',
        text: `Downloaded cleaned soft audio (.${exportFormat.toUpperCase()}).`,
      });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Audio export failed.' });
    } finally {
      setIsExportingAudio(false);
    }
  };

  const handleExportCleanedVideo = async () => {
    if (!sourceFile || !sourceFile.type.startsWith('video/') || !cleanResult || isRenderingVideo) {
      return;
    }
    try {
      cancelVideoRef.current = { cancelled: false };
      setIsRenderingVideo(true);
      setVideoRenderPct(0);
      setStatusMessage({
        type: 'info',
        text: 'Rendering clean video with 0%-noise soft voice (plays in real time to mux cleanly)...',
      });

      const muxed = await muxCleanedAudioWithVideoFile(
        sourceFile,
        cleanResult.cleanedBase64,
        (pct) => setVideoRenderPct(pct),
        cancelVideoRef.current
      );

      if (readyVideoUrlRef.current) revokeBlobUrlSafely(readyVideoUrlRef.current, 10000);
      setReadyVideoUrl({ url: muxed.blobUrl, filename: muxed.filename });

      const a = document.createElement('a');
      a.href = muxed.blobUrl;
      a.download = muxed.filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setStatusMessage({
        type: 'success',
        text: `Clean video ready & downloaded (${muxed.filename}).`,
      });
    } catch (err: any) {
      if (!cancelVideoRef.current.cancelled) {
        setStatusMessage({
          type: 'error',
          text: err?.message || 'Could not export cleaned video.',
        });
      }
    } finally {
      setIsRenderingVideo(false);
      setVideoRenderPct(0);
    }
  };

  const isVideoSource = Boolean(sourceFile?.type.startsWith('video/'));

  return (
    <div className="space-y-6">
      {/* Main Studio Card */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-teal-600/20 border border-teal-500/30 text-teal-300">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                3-Mode Voice Cleaner &amp; Soft Human Enhancer
              </h2>
              <p className="text-xs text-slate-400">
                Open-source RNNoise AI + Spectral De-Hum + Silk Soft Human Warmth (or Gemini 0%-Noise Re-Voice)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setCleanerMode('dsp_preserve')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                cleanerMode === 'dsp_preserve'
                  ? 'bg-teal-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              3-Mode Clean Original Voice
            </button>
            <button
              type="button"
              onClick={() => setCleanerMode('ai_revoice')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                cleanerMode === 'ai_revoice'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Gemini 0%-Noise Human Re-Voice
            </button>
          </div>
        </div>

        {/* Upload + Mic Capture Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 flex flex-col gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/*"
              className="hidden"
              onChange={(e) => {
                handleSelectFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleSelectFile(e.dataTransfer.files?.[0] || null);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 min-h-[136px] border border-dashed border-slate-700 hover:border-teal-500 bg-slate-950/75 rounded-xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition"
            >
              <Upload className="w-6 h-6 text-teal-400 mb-2" />
              {sourceFile ? (
                <div className="space-y-1 max-w-full">
                  <p className="text-xs font-semibold text-white truncate max-w-[280px]">
                    {sourceFile.name}
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {(sourceFile.size / (1024 * 1024)).toFixed(2)} MB ·{' '}
                    {isVideoSource ? 'Video File' : 'Audio File'}
                  </p>
                  <span className="inline-block text-[11px] text-teal-400 underline pt-0.5">
                    Click or drop another voice/video file
                  </span>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-200">
                    Upload Recorded Voice or Video (MP3, WAV, M4A, MP4, WebM)
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Fan, AC, street, mic hiss &amp; harsh frequencies cleaned automatically
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {isRecordingMic ? (
                <button
                  type="button"
                  onClick={handleStopMic}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition ${
                    !(sourceFile && onSendMediaToDubbing) ? 'sm:col-span-2' : ''
                  }`}
                >
                  <Square className="w-3.5 h-3.5 fill-white" />
                  <span className="font-mono tabular-nums">
                    Stop ({Math.floor(recordingSec / 60)}:
                    {String(recordingSec % 60).padStart(2, '0')})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartMic()}
                  disabled={isProcessing || isAnalyzingVoice}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 hover:border-teal-500/60 disabled:opacity-40 text-slate-200 text-xs font-semibold transition ${
                    !(sourceFile && onSendMediaToDubbing) ? 'sm:col-span-2' : ''
                  }`}
                >
                  <Mic className="w-3.5 h-3.5 text-rose-400" />
                  <span>Record Raw Voice (Mic)</span>
                </button>
              )}

              {sourceFile && onSendMediaToDubbing && (
                <button
                  type="button"
                  onClick={() => onSendMediaToDubbing(sourceFile)}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-cyan-300 text-xs font-semibold transition"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Send to Video Dub</span>
                </button>
              )}
            </div>
          </div>

          {/* Controls Column */}
          <div className="lg:col-span-7 space-y-4">
            {cleanerMode === 'dsp_preserve' ? (
              <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-teal-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5" />
                    3-Stage Audio Restoration &amp; Human Softener Stack
                  </span>
                  <select
                    aria-label="Processing engine mode"
                    value={engineMode}
                    onChange={(e) => setEngineMode(e.target.value as VoiceCleanEngineMode)}
                    className="bg-slate-900 border border-slate-700 text-slate-200 text-[11px] font-medium rounded-lg px-2 py-1 focus:outline-none focus:border-teal-500"
                  >
                    <option value="auto">Auto (RNNoise AI + Low-RAM Fallback)</option>
                    <option value="rnnoise">RNNoise AI (WASM)</option>
                    <option value="lite-dsp">Low-RAM Lite Mode (Zero-WASM)</option>
                  </select>
                </div>

                {/* Mode 1: RNNoise WASM */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">
                      1. {engineMode === 'lite-dsp' ? 'Adaptive Ambient Hiss Reduction' : 'RNNoise Neural Noise Suppression'}
                    </span>
                    <span className="font-mono tabular-nums text-teal-300">{rnnoiseStrengthPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={rnnoiseStrengthPct}
                    onChange={(e) => setRnnoiseStrengthPct(Number(e.target.value))}
                    className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-teal-500"
                  />
                </div>

                {/* Mode 2: De-Hum & Adaptive VAD Gate */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-800/80">
                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deHumEnabled}
                      onChange={(e) => setDeHumEnabled(e.target.checked)}
                      className="rounded bg-slate-900 border-slate-700 text-teal-500 focus:ring-teal-500"
                    />
                    <span>2A. 85Hz Rumble + 50/60Hz Fan Hum Notch</span>
                  </label>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">2B. Pause Silence Gate</span>
                      <span className="font-mono tabular-nums text-teal-300">{vadGateStrengthPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={vadGateStrengthPct}
                      onChange={(e) => setVadGateStrengthPct(Number(e.target.value))}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-teal-500"
                    />
                  </div>
                </div>

                {/* Mode 3: Silk Soft Mastering + Speed/Pitch */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-slate-800/80 text-xs">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-300 flex items-center gap-1">
                      <Wand2 className="w-3 h-3 text-pink-400" />
                      3. Human Softness Filter
                    </label>
                    <select
                      value={softenerPreset}
                      onChange={(e) => setSoftenerPreset(e.target.value as AudioDynamicsPreset)}
                      className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:border-teal-500"
                    >
                      {(Object.keys(AUDIO_DYNAMICS_CONFIGS) as AudioDynamicsPreset[]).map((k) => (
                        <option key={k} value={k}>
                          {AUDIO_DYNAMICS_CONFIGS[k].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-300">
                      Calm Pacing (WSOLA)
                    </label>
                    <select
                      value={softSpeed}
                      onChange={(e) => setSoftSpeed(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:border-teal-500 font-mono"
                    >
                      <option value={0.85}>0.85x (Very Calm)</option>
                      <option value={0.9}>0.90x (Gentle)</option>
                      <option value={0.95}>0.95x (Soft Natural)</option>
                      <option value={1.0}>1.0x (Original Speed)</option>
                      <option value={1.1}>1.1x (Crisp)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-300">Warmth Pitch</span>
                      <span className="font-mono tabular-nums text-pink-300">
                        {softPitchSt > 0 ? `+${softPitchSt}` : softPitchSt} st
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-3}
                      max={3}
                      step={0.5}
                      value={softPitchSt}
                      onChange={(e) => setSoftPitchSt(Number(e.target.value))}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-pink-500 mt-2.5"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRunThreeModeClean()}
                  disabled={!sourceFile || isProcessing}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold shadow-lg transition"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{progressLabel || `Cleaning (${progressPct}%)...`}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Clean &amp; Soften Voice Now (3-Mode Stack)</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wider">
                    Gemini 0%-Noise Human AI Re-Voice
                  </span>
                  <div className="flex items-center gap-3 text-[11px] text-slate-300">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={removeStumbles}
                        onChange={(e) => setRemoveStumbles(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-500"
                      />
                      <span>Clean Stumbles/Repeats</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addSoftBreaths}
                        onChange={(e) => setAddSoftBreaths(e.target.checked)}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-500"
                      />
                      <span>Natural Breath Pauses</span>
                    </label>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleAnalyzeWithGemini()}
                  disabled={!sourceFile || isAnalyzingVoice || isProcessing}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-indigo-500/40 disabled:opacity-40 text-indigo-200 text-xs font-semibold transition"
                >
                  {isAnalyzingVoice ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>{progressLabel || 'Analyzing speech cleanly...'}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Step 1: Listen &amp; Extract Clean Human Script</span>
                    </>
                  )}
                </button>

                {(detectedLanguage || detectedIssues) && (
                  <p className="text-[11px] text-slate-400">
                    {detectedLanguage ? `Language: ${detectedLanguage}` : ''}
                    {detectedLanguage && detectedIssues ? ' · ' : ''}
                    {detectedIssues}
                  </p>
                )}

                <textarea
                  rows={3}
                  value={revoiceTranscript}
                  onChange={(e) => setRevoiceTranscript(e.target.value)}
                  placeholder="Step 1 extracts your exact spoken words here with noise ignored — or paste/edit text to synthesize with 0% noise..."
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500 resize-none"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <select
                    value={selectedCharId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedCharId(nextId);
                      const prof = VOICE_CHARACTER_PROFILES.find((c) => c.id === nextId);
                      if (prof) {
                        setSelectedVoiceId(prof.voiceId);
                        setSoftPitchSt(prof.recommendedPitch);
                        setSoftSpeed(prof.recommendedSpeed);
                        setSoftenerPreset(prof.audioDynamics);
                      }
                    }}
                    className="bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2.5 py-2"
                  >
                    <option value="">Auto Matched Soft Character</option>
                    {VOICE_CHARACTER_PROFILES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.flag} {c.shortLabel}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedVoiceId}
                    onChange={(e) => setSelectedVoiceId(e.target.value)}
                    className="bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2.5 py-2"
                  >
                    {GOOGLE_PREBUILT_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.gender} · {v.tone})
                      </option>
                    ))}
                    {clonedVoices.map((cv) => (
                      <option key={cv.id} value={cv.id}>
                        {cv.voiceName} (Custom)
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSynthesizeZeroNoiseRevoice()}
                  disabled={!revoiceTranscript.trim() || isProcessing || isAnalyzingVoice}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold shadow-lg transition"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{progressLabel || `Synthesizing (${progressPct}%)...`}</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>Step 2: Synthesize Soft 0%-Noise Human Voice</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {(isProcessing || isAnalyzingVoice) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                  <span>{progressLabel}</span>
                  <span>{progressPct}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Status Banner */}
        {statusMessage && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 ${
              statusMessage.type === 'error'
                ? 'bg-red-950/60 border border-red-800 text-red-200'
                : statusMessage.type === 'info'
                ? 'bg-indigo-950/60 border border-indigo-800 text-indigo-200'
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

      {/* Before / After Comparison & Download Deck */}
      {cleanResult && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-emerald-400" />
              <span>Before vs After Comparison</span>
            </h3>
            <p className="text-xs font-mono tabular-nums text-slate-400">
              {cleanResult.methodUsed === 'lite-web-audio'
                ? 'Low-RAM Lite DSP'
                : cleanResult.methodUsed === 'gemini-revoice'
                ? 'Gemini Re-Voice'
                : 'RNNoise AI'}{' '}
              · {cleanResult.durationSec.toFixed(1)}s · Speech {cleanResult.speechActivityPct}% · Noise Drop -{cleanResult.noiseFloorReductionDb.toFixed(1)} dB
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-2">
              <p className="text-xs font-semibold text-slate-300">Before: Original Recording</p>
              <audio src={cleanResult.originalBlobUrl} controls className="w-full h-9" />
            </div>

            <div className="bg-slate-950/80 border border-emerald-700/50 rounded-xl p-3.5 space-y-2">
              <p className="text-xs font-semibold text-emerald-300">
                After: Cleaned &amp; Softened Human Voice
              </p>
              <audio src={cleanResult.cleanedBlobUrl} controls autoPlay className="w-full h-9" />
            </div>
          </div>

          {/* Export & Cross-Tool Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              {onLoadCleanedAudioInStudio && (
                <button
                  type="button"
                  onClick={() =>
                    onLoadCleanedAudioInStudio({
                      audioData: cleanResult.cleanedBase64,
                      audioMimeType: cleanResult.cleanedMimeType,
                      title: `${sourceFile?.name?.replace(/\.[^.]+$/, '') || 'Voice'} (Cleaned)`,
                      voiceName: cleanerMode === 'ai_revoice' ? selectedVoiceId : 'Cleaned Original',
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-semibold border border-slate-700 transition"
                >
                  <span>Open Audio in Studio Monitor</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {revoiceTranscript.trim() && onSendScriptToStudio && (
                <button
                  type="button"
                  onClick={() =>
                    onSendScriptToStudio(
                      `${sourceFile?.name?.replace(/\.[^.]+$/, '') || 'Voice'} (Clean Script)`,
                      revoiceTranscript.trim()
                    )
                  }
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition"
                >
                  <span>Send Text to Studio</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isVideoSource && (
                isRenderingVideo ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelVideoRef.current.cancelled = true;
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition tabular-nums"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Rendering Clean Video {videoRenderPct}% (Cancel)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleExportCleanedVideo()}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow transition"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>Download Clean Video</span>
                  </button>
                )
              )}

              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 p-1 rounded-xl">
                <select
                  aria-label="Cleaned audio download format"
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as AudioExportFormat)}
                  className="bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono font-semibold rounded-lg px-2.5 py-1.5"
                >
                  <option value="mp3">MP3 (192 kbps)</option>
                  <option value="wav">WAV (Lossless)</option>
                  <option value="ogg">OGG (Vorbis)</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleDownloadCleanedAudio()}
                  disabled={isExportingAudio}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white text-xs font-semibold transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {isExportingAudio ? 'Exporting...' : `Download .${exportFormat.toUpperCase()}`}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {readyVideoUrl && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-950/45 border border-emerald-700/60 rounded-xl px-3.5 py-2 text-xs text-emerald-100">
              <span className="truncate">
                Clean Video Ready: <strong className="font-mono">{readyVideoUrl.filename}</strong>
              </span>
              <a
                href={readyVideoUrl.url}
                download={readyVideoUrl.filename}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition"
              >
                Save Video
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
