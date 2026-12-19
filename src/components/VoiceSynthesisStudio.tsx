import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  Square,
  Volume2,
  VolumeX,
  Gauge,
  Download,
  Sparkles,
  Sliders,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Wand2,
  Building2,
  Activity,
  Pencil,
  Trash2,
  X,
  Music2,
  Cloud,
  CloudOff,
  ChevronDown,
  ChevronUp,
  Globe2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  StudioAudioEngine,
  downloadAudioFile,
  AudioExportFormat,
  AUDIO_EXPORT_FORMATS,
  RoomAmbiencePreset,
  AudioDynamicsPreset,
  ROOM_AMBIENCE_CONFIGS,
  AUDIO_DYNAMICS_CONFIGS,
  splitTextIntoSpeechChunks,
  mergeBase64AudioClips,
  compressBase64AudioForFirestore,
  parseApiJsonResponse,
  revokeBlobUrlSafely,
  cleanNonSpokenScriptMarkers,
} from '../lib/audioUtils';
import {
  cleanAndSoftenAudioSource,
  extractCompactAudioBase64ForAnalysis,
} from '../lib/noiseCleaner';
import {
  GOOGLE_PREBUILT_VOICES,
  VOICE_CHARACTER_PROFILES,
  detectAutoCharacterForScript,
  type VoiceCharacterProfile,
  type GooglePrebuiltVoiceOption,
  type CharacterRegionGroup,
} from '../lib/voiceCharacters';
import { ClonedVoiceItem } from '../lib/firebase';
import { saveLocalAudioSession, LOCAL_AUTO_BACKUP_TTL_MS } from '../lib/localRecovery';

export interface VoiceCalibrationPayload {
  voiceStyle: string;
  recommendedVoiceId?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  recommendedSpeed?: number;
  recommendedPitch?: number;
  roomAmbience?: 'none' | 'studio' | 'small-room' | 'cathedral';
  audioDynamics?: 'none' | 'silk-soft' | 'compressor' | 'normalizer' | 'podcast-master';
}

export interface AutoSpeechRequest {
  id: number;
  text: string;
  autoPlay: boolean;
  append?: boolean;
  voiceStyle?: string;
  calibration?: VoiceCalibrationPayload;
}

export interface CalibrationRequest extends VoiceCalibrationPayload {
  id: number;
}

export interface LoadedAudioRequest {
  id: number;
  audioData: string;
  audioChunks?: string[];
  audioMimeType?: string;
  title: string;
  voiceName: string;
}

export interface ResumeAudioRequest {
  id: number;
  audioId: string;
  scriptTitle: string;
  fullScriptText: string;
  voiceName: string;
  voiceStyle: string;
  chunkSize: number;
  totalChunks: number;
  completedChunks: number;
  partClips: string[];
  createdAt?: string;
  syncedToFirebaseCount?: number;
}

export interface AudioCheckpointPayload {
  audioId: string;
  scriptTitle: string;
  fullScriptText: string;
  voiceName: string;
  voiceStyle: string;
  chunkSize: number;
  totalChunks: number;
  completedChunks: number;
  status: 'in_progress' | 'paused' | 'completed';
  partClips: string[];
  startUploadIndex: number;
  createdAt: string;
}

export interface GeneratedAudioPayload {
  id: string;
  audioData: string;
  audioMimeType?: string;
  voiceName: string;
  voiceStyle?: string;
  text: string;
  scriptTitle?: string;
  chunkSize?: number;
  completedChunks?: number;
  totalChunks?: number;
}

interface VoiceSynthesisStudioProps {
  scriptTitle?: string;
  scriptText: string;
  clonedVoices: ClonedVoiceItem[];
  naturalExpressions?: boolean;
  cloudSyncEnabled?: boolean;
  onAudioGenerated?: (payload: GeneratedAudioPayload) => Promise<void> | void;
  onSyncAudioCheckpoint?: (payload: AudioCheckpointPayload) => Promise<number>;
  onLocalLibraryChanged?: () => void;
  onUpdateClonedVoice?: (
    id: string,
    updates: Partial<Omit<ClonedVoiceItem, 'id' | 'userId' | 'createdAt'>>
  ) => Promise<void> | void;
  onDeleteClonedVoice?: (id: string) => Promise<void> | void;
  autoSpeechRequest?: AutoSpeechRequest | null;
  calibrationRequest?: CalibrationRequest | null;
  loadedAudioRequest?: LoadedAudioRequest | null;
  resumeAudioRequest?: ResumeAudioRequest | null;
  preferredTtsModel?: string;
  availableTtsModels?: string[];
  onSendCleanScriptToEditor?: (title: string, script: string) => void;
}

const BUILTIN_VOICES = GOOGLE_PREBUILT_VOICES;

export const DEFAULT_SPEECH_CHUNK_SIZE = 1400;

export const VoiceSynthesisStudio: React.FC<VoiceSynthesisStudioProps> = ({
  scriptTitle,
  scriptText,
  clonedVoices,
  naturalExpressions = true,
  cloudSyncEnabled = false,
  onAudioGenerated,
  onSyncAudioCheckpoint,
  onLocalLibraryChanged,
  onUpdateClonedVoice,
  onDeleteClonedVoice,
  autoSpeechRequest,
  calibrationRequest,
  loadedAudioRequest,
  resumeAudioRequest,
  preferredTtsModel,
  availableTtsModels,
  onSendCleanScriptToEditor,
}) => {
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>('pro_strict_edu');
  const [autoCharacterMatch, setAutoCharacterMatch] = useState<boolean>(true);
  const [showMoreVoiceOptions, setShowMoreVoiceOptions] = useState<boolean>(false);
  const [moreVoiceTab, setMoreVoiceTab] = useState<'characters' | 'voices'>('characters');
  const [characterRegionFilter, setCharacterRegionFilter] = useState<'all' | CharacterRegionGroup>('all');
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('Charon');
  const [voiceStyle, setVoiceStyle] = useState(
    'Strict, authoritative educational instructor with crystal-clear articulation, disciplined academic tone, zero casual slang or laughter, and clean deliberate pauses between key steps and concepts'
  );
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(0.96);
  const [pitchSemitones, setPitchSemitones] = useState<number>(0);
  const [volume, setVolume] = useState<number>(100);
  const [audioDynamics, setAudioDynamics] = useState<AudioDynamicsPreset>('podcast-master');
  const [roomAmbience, setRoomAmbience] = useState<RoomAmbiencePreset>('none');
  const [isMuted, setIsMuted] = useState<boolean>(false);

  // Audio Playback & Generation State
  const [ttsModel, setTtsModel] = useState<string>(preferredTtsModel || 'auto');

  useEffect(() => {
    if (preferredTtsModel) {
      setTtsModel(preferredTtsModel);
    }
  }, [preferredTtsModel]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBrowserSpeaking, setIsBrowserSpeaking] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [generatedAudioBase64, setGeneratedAudioBase64] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('mp3');
  const [isExporting, setIsExporting] = useState(false);
  const [readyDownload, setReadyDownload] = useState<{
    url: string;
    filename: string;
    mimeType: string;
    cacheKey?: string;
  } | null>(null);
  const [interruptedSession, setInterruptedSession] = useState<ResumeAudioRequest | null>(null);
  const [quotaNotice, setQuotaNotice] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [chunkProgress, setChunkProgress] = useState<{
    current: number;
    total: number;
    phase: 'synthesizing' | 'merging';
  } | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<{
    state: 'idle' | 'syncing' | 'synced' | 'local' | 'error';
    text: string;
  } | null>(null);
  const [appendMode, setAppendMode] = useState(false);
  const [showCleanUploadDrawer, setShowCleanUploadDrawer] = useState(false);
  const [isCleaningUploaded, setIsCleaningUploaded] = useState(false);
  const [cleanUploadProgress, setCleanUploadProgress] = useState<{ pct: number; label: string } | null>(null);
  const [cleanAlsoTranscribe, setCleanAlsoTranscribe] = useState(false);

  // Custom voice edit modal state
  const [editingVoice, setEditingVoice] = useState<ClonedVoiceItem | null>(null);
  const [editForm, setEditForm] = useState({
    voiceName: '',
    description: '',
    personaPrompt: '',
    targetPitch: '0',
    recommendedSpeed: '1.0',
  });
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const audioEngineRef = useRef<StudioAudioEngine | null>(null);
  const cleanUploadInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastHandledAutoIdRef = useRef<number | null>(null);
  const lastHandledCalibrationIdRef = useRef<number | null>(null);
  const lastHandledLoadedIdRef = useRef<number | null>(null);
  const lastHandledResumeIdRef = useRef<number | null>(null);
  const generatedAudioRef = useRef<string | null>(null);
  const exportingRef = useRef<boolean>(false);
  const readyDownloadUrlRef = useRef<string | null>(null);
  const cancelChunksRef = useRef<boolean>(false);
  const generationRunIdRef = useRef<number>(0);
  const cloudSyncRef = useRef<{
    enabled: boolean;
    fn?: (payload: AudioCheckpointPayload) => Promise<number>;
  }>({ enabled: cloudSyncEnabled, fn: onSyncAudioCheckpoint });

  useEffect(() => {
    cloudSyncRef.current = { enabled: cloudSyncEnabled, fn: onSyncAudioCheckpoint };
  }, [cloudSyncEnabled, onSyncAudioCheckpoint]);

  useEffect(() => {
    generatedAudioRef.current = generatedAudioBase64;
  }, [generatedAudioBase64]);

  useEffect(() => {
    readyDownloadUrlRef.current = readyDownload?.url || null;
  }, [readyDownload]);

  useEffect(() => {
    return () => {
      if (readyDownloadUrlRef.current) {
        revokeBlobUrlSafely(readyDownloadUrlRef.current, 0);
      }
    };
  }, []);

  // Initialize Audio Engine once
  useEffect(() => {
    const engine = new StudioAudioEngine();
    audioEngineRef.current = engine;

    engine.onTimeUpdate((curr, dur) => {
      setCurrentTime(curr);
      setDuration(dur);
    });

    engine.onEnded(() => {
      setIsPlaying(false);
      setCurrentTime(0);
    });

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      engine.destroy();
    };
  }, []);

  // Update speed, pitch & volume
  useEffect(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setPlaybackRate(playbackSpeed);
    }
  }, [playbackSpeed]);

  useEffect(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setPitch(pitchSemitones);
    }
  }, [pitchSemitones]);

  useEffect(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setVolume(isMuted ? 0 : volume);
    }
  }, [volume, isMuted]);

  // Sync Post-Processing DSP presets in real time
  useEffect(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setPostProcessing({ roomAmbience, audioDynamics });
    }
  }, [roomAmbience, audioDynamics]);

  // Load audio sent from Library Drawer into Studio Monitor
  useEffect(() => {
    if (!loadedAudioRequest || lastHandledLoadedIdRef.current === loadedAudioRequest.id) return;
    lastHandledLoadedIdRef.current = loadedAudioRequest.id;
    setGeneratedAudioBase64(loadedAudioRequest.audioData);
    if (readyDownloadUrlRef.current) {
      revokeBlobUrlSafely(readyDownloadUrlRef.current, 5000);
    }
    setReadyDownload(null);
    setInterruptedSession(null);
    setQuotaNotice(null);
    setQuotaExceeded(false);
    if (loadedAudioRequest.voiceName) {
      const matchedBuiltin = BUILTIN_VOICES.find(
        (v) => v.id === loadedAudioRequest.voiceName || v.name === loadedAudioRequest.voiceName
      );
      if (matchedBuiltin) {
        setSelectedVoiceId(matchedBuiltin.id);
      } else {
        const matchedCustom = clonedVoices.find(
          (c) => c.voiceName === loadedAudioRequest.voiceName || c.id === loadedAudioRequest.voiceName
        );
        if (matchedCustom) {
          setSelectedVoiceId(matchedCustom.id);
        }
      }
    }
    if (audioEngineRef.current) {
      if (loadedAudioRequest.audioChunks && loadedAudioRequest.audioChunks.length > 1) {
        audioEngineRef.current.loadAudioChunks(
          loadedAudioRequest.audioChunks,
          loadedAudioRequest.audioMimeType
        );
      } else {
        audioEngineRef.current.loadAudio(loadedAudioRequest.audioData);
      }
      audioEngineRef.current.setPlaybackRate(playbackSpeed);
      audioEngineRef.current.setPitch(pitchSemitones);
      audioEngineRef.current.setVolume(isMuted ? 0 : volume);
      audioEngineRef.current.setPostProcessing({ roomAmbience, audioDynamics });
    }
    setIsPlaying(false);
    setStatusMessage({
      type: 'success',
      text: `Loaded "${loadedAudioRequest.title}" into Studio Monitor. Adjust Post-Processing, Pitch, or Speed and press Play or Download.`,
    });
  }, [loadedAudioRequest, clonedVoices]);

  // Ensure selected voice falls back to Puck if deleted
  useEffect(() => {
    const exists =
      BUILTIN_VOICES.some((v) => v.id === selectedVoiceId) ||
      clonedVoices.some((c) => c.id === selectedVoiceId);
    if (!exists) {
      setSelectedVoiceId('Puck');
    }
  }, [clonedVoices, selectedVoiceId]);

  // Waveform Visualizer: draw static idle bars when paused; animate only while playing/speaking
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const barCount = 48;
    const barWidth = width / barCount - 2;
    const sharedGrad = ctx.createLinearGradient(0, 0, 0, height);
    sharedGrad.addColorStop(0, '#818cf8');
    sharedGrad.addColorStop(0.5, '#c084fc');
    sharedGrad.addColorStop(1, '#f43f5e');

    let lastDrawMs = 0;

    const drawFrame = (timestamp = 0) => {
      if ((isPlaying || isBrowserSpeaking) && lastDrawMs && timestamp - lastDrawMs < 66) {
        animFrameRef.current = requestAnimationFrame(drawFrame);
        return;
      }
      lastDrawMs = timestamp;

      ctx.clearRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(51, 65, 85, 0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();

      const data = isPlaying ? audioEngineRef.current?.getWaveformData() || new Uint8Array(0) : new Uint8Array(0);
      const now = Date.now();
      ctx.fillStyle = sharedGrad;

      for (let i = 0; i < barCount; i++) {
        let val = 0.08 + Math.sin(i * 0.4) * 0.04;
        if (isPlaying && data.length > 0) {
          val = data[i % data.length] / 255;
        } else if (isBrowserSpeaking) {
          const t = now * 0.008;
          val = 0.35 + Math.abs(Math.sin(i * 0.45 + t) * Math.cos(i * 0.2 - t * 0.7)) * 0.55;
        }

        const barHeight = Math.max(4, val * (height * 0.8));
        const x = i * (barWidth + 2);
        const y = (height - barHeight) / 2;

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 2);
        ctx.fill();
      }

      if (isPlaying || isBrowserSpeaking) {
        animFrameRef.current = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [isPlaying, isBrowserSpeaking]);

  // Helper: resolve voice ID from a saved label/id
  const resolveVoiceIdByLabel = (label: string): string => {
    const matchedBuiltin = BUILTIN_VOICES.find((v) => v.id === label || v.name === label);
    if (matchedBuiltin) return matchedBuiltin.id;
    const matchedCustom = clonedVoices.find((c) => c.voiceName === label || c.id === label);
    if (matchedCustom) return matchedCustom.id;
    return selectedVoiceId;
  };

  const applyCalibrationConfig = (cal: VoiceCalibrationPayload) => {
    if (cal.voiceStyle) setVoiceStyle(cal.voiceStyle);
    const isUsingCustomClone = clonedVoices.some((c) => c.id === selectedVoiceId);
    if (cal.recommendedVoiceId && !isUsingCustomClone) {
      setSelectedVoiceId(cal.recommendedVoiceId);
    }
    if (typeof cal.recommendedSpeed === 'number') {
      setPlaybackSpeed(Math.max(0.75, Math.min(2.0, cal.recommendedSpeed)));
    }
    if (typeof cal.recommendedPitch === 'number' && !isUsingCustomClone) {
      setPitchSemitones(Math.max(-6, Math.min(6, cal.recommendedPitch)));
    }
    if (cal.roomAmbience) {
      setRoomAmbience(cal.roomAmbience);
    }
    if (cal.audioDynamics) {
      setAudioDynamics(cal.audioDynamics);
    }
  };

  // Auto-switch Character Persona & Google Prebuilt Voice when script language/style changes
  useEffect(() => {
    if (!autoCharacterMatch) return;
    const isUsingCustomClone = clonedVoices.some((c) => c.id === selectedVoiceId);
    if (isUsingCustomClone) return;
    if (!scriptText || scriptText.trim().length < 12) return;

    const timer = window.setTimeout(() => {
      const matched = detectAutoCharacterForScript(scriptText, voiceStyle);
      if (matched && matched.id !== selectedCharacterId) {
        setSelectedCharacterId(matched.id);
        setSelectedVoiceId(matched.voiceId);
        setPlaybackSpeed(matched.recommendedSpeed);
        setPitchSemitones(matched.recommendedPitch);
        setRoomAmbience(matched.roomAmbience);
        setAudioDynamics(matched.audioDynamics);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [scriptText, autoCharacterMatch, selectedCharacterId, selectedVoiceId, clonedVoices, voiceStyle]);

  const activeCharacter =
    VOICE_CHARACTER_PROFILES.find((c) => c.id === selectedCharacterId) || VOICE_CHARACTER_PROFILES[0];
  const activeBuiltinVoice =
    BUILTIN_VOICES.find((v) => v.id === selectedVoiceId) || null;
  const activeClonedVoice =
    clonedVoices.find((c) => c.id === selectedVoiceId) || null;

  // Generate TTS Audio via Gemini API (auto-chunking + 5s live Firebase sync + crash recovery + resume)
  const handleGenerateAudio = async (
    overrideText?: string,
    shouldAutoPlay = false,
    appendRequested?: boolean,
    resumeSession?: ResumeAudioRequest,
    overrideVoiceStyle?: string,
    overrideCalibration?: VoiceCalibrationPayload
  ) => {
    const chunkCharLimit = resumeSession?.chunkSize || DEFAULT_SPEECH_CHUNK_SIZE;
    const rawSourceText = resumeSession
      ? resumeSession.fullScriptText
      : typeof overrideText === 'string'
      ? overrideText
      : scriptText;
    const textToSpeak = resumeSession
      ? rawSourceText
      : cleanNonSpokenScriptMarkers(rawSourceText).cleanedText || rawSourceText;

    if (!textToSpeak || !textToSpeak.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter script text before generating speech.' });
      return;
    }

    const chunks = splitTextIntoSpeechChunks(textToSpeak, chunkCharLimit);
    if (chunks.length === 0) return;

    const myRunId = ++generationRunIdRef.current;
    const isSuperseded = () => generationRunIdRef.current !== myRunId;

    const existingAudioBeforeRun = !resumeSession ? generatedAudioRef.current : null;
    const shouldAppend = Boolean(!resumeSession && (appendRequested ?? appendMode) && existingAudioBeforeRun);

    const isUsingCustomCloneNow = clonedVoices.some((c) => c.id === selectedVoiceId);
    const activeStyle = resumeSession?.voiceStyle || overrideCalibration?.voiceStyle || overrideVoiceStyle || voiceStyle;

    // Auto-detect regional/speaking character immediately if Auto-Match is active and no explicit voice override was forced
    let resolvedChar = activeCharacter;
    if (autoCharacterMatch && !isUsingCustomCloneNow && !resumeSession) {
      resolvedChar = detectAutoCharacterForScript(textToSpeak, activeStyle);
      if (resolvedChar.id !== selectedCharacterId) {
        setSelectedCharacterId(resolvedChar.id);
        setSelectedVoiceId(resolvedChar.voiceId);
      }
    }

    const effectiveVoiceId = resumeSession
      ? resolveVoiceIdByLabel(resumeSession.voiceName)
      : overrideCalibration?.recommendedVoiceId && !isUsingCustomCloneNow
      ? overrideCalibration.recommendedVoiceId
      : autoCharacterMatch && !isUsingCustomCloneNow
      ? resolvedChar.voiceId
      : selectedVoiceId;
    const customClone = clonedVoices.find((c) => c.id === effectiveVoiceId);
    const voiceNameToSend = customClone ? (customClone.baseVoice || 'Puck') : effectiveVoiceId;
    const personaPrompt = customClone ? customClone.personaPrompt : '';
    const characterPromptToSend = !customClone ? resolvedChar?.directorPrompt || '' : '';
    const speakerLabel = resumeSession?.voiceName || (customClone ? customClone.voiceName : effectiveVoiceId);
    const activeSpeed =
      typeof overrideCalibration?.recommendedSpeed === 'number'
        ? Math.max(0.75, Math.min(2.0, overrideCalibration.recommendedSpeed))
        : playbackSpeed;
    const activePitch =
      !isUsingCustomCloneNow && typeof overrideCalibration?.recommendedPitch === 'number'
        ? Math.max(-6, Math.min(6, overrideCalibration.recommendedPitch))
        : pitchSemitones;
    const activeAmbience = overrideCalibration?.roomAmbience ?? roomAmbience;
    const activeDynamics = overrideCalibration?.audioDynamics ?? audioDynamics;

    const sessionAudioId = resumeSession?.audioId || `audio_${Date.now()}`;
    const sessionCreatedAt = resumeSession?.createdAt || new Date().toISOString();
    const sessionTitle = (resumeSession?.scriptTitle || scriptTitle || textToSpeak.slice(0, 35) + '...').trim();

    // Separate high-res WAV/clip buffer for Studio Monitor + pre-compressed MP3 clips for 5s Firebase sync
    const studioClips: string[] = resumeSession ? [...resumeSession.partClips] : [];
    const cloudPartClips: string[] = resumeSession ? [...resumeSession.partClips] : [];

    if (shouldAppend && existingAudioBeforeRun) {
      studioClips.push(existingAudioBeforeRun);
    }

    const runState = {
      uploadedCount: resumeSession?.syncedToFirebaseCount ?? (resumeSession ? resumeSession.partClips.length : 0),
      dirty: Boolean(
        resumeSession &&
          resumeSession.partClips.length >
            (resumeSession.syncedToFirebaseCount ?? resumeSession.partClips.length)
      ),
      syncPromise: Promise.resolve(),
    };

    const persistLocalNow = async (status: 'in_progress' | 'paused' | 'completed') => {
      if (cloudPartClips.length === 0) return;
      const nowMs = Date.now();
      const expiresAtMs = nowMs + LOCAL_AUTO_BACKUP_TTL_MS;
      await saveLocalAudioSession({
        id: sessionAudioId,
        scriptTitle: sessionTitle,
        fullScriptText: shouldAppend ? scriptText : textToSpeak,
        voiceName: speakerLabel,
        voiceStyle: activeStyle,
        chunkSize: chunkCharLimit,
        totalChunks: chunks.length,
        completedChunks: cloudPartClips.length,
        partClips: [...cloudPartClips],
        audioMimeType: 'audio/mpeg',
        status,
        syncedToFirebaseCount: runState.uploadedCount,
        createdAt: sessionCreatedAt,
        updatedAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
        expiresAtMs,
      });
      onLocalLibraryChanged?.();
    };

    const flushCheckpoint = (status: 'in_progress' | 'paused' | 'completed', force = false): Promise<void> => {
      runState.syncPromise = runState.syncPromise
        .then(async () => {
          if (cloudPartClips.length === 0) return;
          const snapshotCount = cloudPartClips.length;
          const hasUnsyncedParts = snapshotCount > runState.uploadedCount;
          if (!force && !runState.dirty && !hasUnsyncedParts && status === 'in_progress') {
            return;
          }

          await persistLocalNow(status);

          const syncTarget = cloudSyncRef.current;
          if (!syncTarget.enabled || !syncTarget.fn) {
            setCloudSyncStatus({
              state: 'local',
              text:
                status === 'completed'
                  ? `Saved to Library (${snapshotCount}/${chunks.length} parts · auto-deletes in 24h)`
                  : `Saved locally (${snapshotCount}/${chunks.length} parts) · Sign in for Firebase Sync`,
            });
            runState.dirty = false;
            return;
          }

          setCloudSyncStatus({
            state: 'syncing',
            text: `Syncing ${snapshotCount}/${chunks.length} parts to Firebase...`,
          });

          const newUploadedCount = await syncTarget.fn({
            audioId: sessionAudioId,
            scriptTitle: sessionTitle,
            fullScriptText: shouldAppend ? scriptText : textToSpeak,
            voiceName: speakerLabel,
            voiceStyle: activeStyle,
            chunkSize: chunkCharLimit,
            totalChunks: chunks.length,
            completedChunks: snapshotCount,
            status,
            partClips: cloudPartClips.slice(0, snapshotCount),
            startUploadIndex: runState.uploadedCount,
            createdAt: sessionCreatedAt,
          });

          runState.uploadedCount = Math.max(runState.uploadedCount, newUploadedCount);
          runState.dirty = cloudPartClips.length > runState.uploadedCount;
          await persistLocalNow(status);

          setCloudSyncStatus({
            state: 'synced',
            text:
              status === 'completed'
                ? `Saved to Library (${snapshotCount}/${chunks.length} parts · 24h auto-clean)`
                : `Firebase 5s Sync: ${snapshotCount}/${chunks.length} parts uploaded`,
          });
        })
        .catch(() => {
          setCloudSyncStatus({
            state: 'error',
            text: `Saved in Local Library (${cloudPartClips.length}/${chunks.length} parts · 24h auto-clean)`,
          });
        });

      return runState.syncPromise;
    };

    let syncTimerId: number | null = null;
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushCheckpoint('paused', true);
      }
    };
    const handlePageHide = () => {
      void flushCheckpoint('paused', true);
    };

    try {
      setIsGenerating(true);
      setInterruptedSession(null);
      if (!resumeSession && !shouldAppend) {
        if (readyDownloadUrlRef.current) {
          revokeBlobUrlSafely(readyDownloadUrlRef.current, 10000);
        }
        setReadyDownload(null);
      }
      setStatusMessage(null);
      setQuotaNotice(null);
      setQuotaExceeded(false);
      setCloudSyncStatus(
        cloudSyncRef.current.enabled
          ? { state: 'syncing', text: 'Auto-save & Firebase 5s Sync active...' }
          : { state: 'local', text: 'Auto-save to Library active (24h retention)' }
      );
      cancelChunksRef.current = false;

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        setIsBrowserSpeaking(false);
      }

      const startIdx = resumeSession ? Math.min(resumeSession.partClips.length, chunks.length) : 0;

      // Start 5-second automatic Firebase cloud sync heartbeat for multi-part jobs
      if (chunks.length > 1 || resumeSession) {
        syncTimerId = window.setInterval(() => {
          void flushCheckpoint('in_progress');
        }, 5000);
        window.addEventListener('pagehide', handlePageHide);
        document.addEventListener('visibilitychange', handleVisibilityOrHide);
      }

      let lastModelUsed = 'gemini-3.8-flash-lite-tts';
      let collectedNotice: string | null = null;
      let partialErrorText: string | null = null;
      let hitQuotaMidway = false;

      for (let i = startIdx; i < chunks.length; i++) {
        if (cancelChunksRef.current || isSuperseded()) break;

        if (chunks.length > 1 || shouldAppend || resumeSession) {
          setChunkProgress({
            current: i + 1,
            total: chunks.length,
            phase: 'synthesizing',
          });
        }

        let res: Response | null = null;
        let data: any = null;
        let fetchErr: Error | null = null;

        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            res = await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: chunks[i],
                voiceName: voiceNameToSend,
                style: activeStyle,
                personaPrompt,
                characterPrompt: characterPromptToSend,
                speed: activeSpeed,
                pitch: activePitch,
                ttsModel,
                naturalExpressions,
              }),
            });
            data = await parseApiJsonResponse(res);
            if (!res.ok && attempt === 0 && (res.status >= 500 || res.status === 429)) {
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
            fetchErr = null;
            break;
          } catch (err: any) {
            fetchErr = err instanceof Error ? err : new Error(String(err || 'Speech synthesis request failed'));
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
          }
        }

        if (fetchErr || !res) {
          const errMsg = fetchErr?.message || 'Speech synthesis request failed';
          partialErrorText = errMsg;
          if (studioClips.length === 0) {
            setStatusMessage({ type: 'error', text: errMsg });
            return;
          }
          break;
        }

        if (!res.ok) {
          if (res.status === 429 || data?.quotaExceeded) {
            hitQuotaMidway = true;
            setQuotaExceeded(true);
          }
          const errMsg: string = data?.error || 'Failed to synthesize speech';
          partialErrorText = errMsg;
          if (studioClips.length === 0) {
            setStatusMessage({ type: 'error', text: errMsg });
            return;
          }
          break;
        }

        if (data.modelUsed) lastModelUsed = data.modelUsed;
        if (data.quotaNotice) collectedNotice = data.quotaNotice;

        // For multi-part / resumable jobs, compress chunk immediately & save locally + mark dirty for 5s Firebase sync.
        // Store the compact compressed part in both arrays so large 12+ chunk runs never double-hold raw WAVs in RAM.
        if (chunks.length > 1 || resumeSession) {
          let compactClip = data.audioData;
          try {
            const { audioData: compressedPart } = await compressBase64AudioForFirestore(
              data.audioData,
              650_000
            );
            compactClip = compressedPart;
          } catch {
            compactClip = data.audioData;
          }
          studioClips.push(compactClip);
          cloudPartClips.push(compactClip);
          runState.dirty = true;
          await persistLocalNow('in_progress');
        } else {
          studioClips.push(data.audioData);
        }

        // Gentle pacing for large 3,000–5,000+ word scripts so RPM quota is never tripped
        if (chunks.length > 2 && i < chunks.length - 1 && !cancelChunksRef.current) {
          await new Promise((r) => setTimeout(r, 300));
        }
      }

      if (studioClips.length === 0 || isSuperseded()) {
        return;
      }

      if (studioClips.length > 1) {
        setChunkProgress({
          current: chunks.length > 1 ? cloudPartClips.length : studioClips.length,
          total: chunks.length,
          phase: 'merging',
        });
      }

      const finalAudioBase64 =
        studioClips.length === 1
          ? studioClips[0]
          : await mergeBase64AudioClips(studioClips, 0.22);

      if (isSuperseded()) return;

      generatedAudioRef.current = finalAudioBase64;
      setGeneratedAudioBase64(finalAudioBase64);

      if (audioEngineRef.current) {
        audioEngineRef.current.loadAudio(finalAudioBase64);
        audioEngineRef.current.setPlaybackRate(activeSpeed);
        audioEngineRef.current.setPitch(activePitch);
        audioEngineRef.current.setVolume(isMuted ? 0 : volume);
        audioEngineRef.current.setPostProcessing({ roomAmbience: activeAmbience, audioDynamics: activeDynamics });
      }

      if (collectedNotice) {
        setQuotaNotice(collectedNotice);
      }

      let playedAutomatically = false;
      if (shouldAutoPlay && audioEngineRef.current && !partialErrorText) {
        try {
          await audioEngineRef.current.play();
          setIsPlaying(true);
          playedAutomatically = true;
        } catch {
          setIsPlaying(false);
        }
      }

      const isCompleteRun =
        !cancelChunksRef.current &&
        !partialErrorText &&
        (chunks.length <= 1 || cloudPartClips.length >= chunks.length);

      if (chunks.length > 1 || resumeSession) {
        await flushCheckpoint(isCompleteRun ? 'completed' : 'paused', true);
      } else {
        // Always auto-save single-chunk generated voice to 24h Local Library + optional Firebase Library
        let savedClip = finalAudioBase64;
        let savedMime = 'audio/wav';
        try {
          const compressed = await compressBase64AudioForFirestore(finalAudioBase64, 680_000);
          savedClip = compressed.audioData || finalAudioBase64;
          savedMime = compressed.audioMimeType || 'audio/mpeg';
        } catch {
          // Keep original base64 if compression skipped
        }

        const nowMs = Date.now();
        const expiresAtMs = nowMs + LOCAL_AUTO_BACKUP_TTL_MS;
        await saveLocalAudioSession({
          id: sessionAudioId,
          scriptTitle: sessionTitle,
          fullScriptText: shouldAppend ? scriptText : textToSpeak,
          voiceName: speakerLabel,
          voiceStyle: activeStyle,
          chunkSize: chunkCharLimit,
          totalChunks: 1,
          completedChunks: 1,
          partClips: [savedClip],
          audioMimeType: savedMime,
          status: 'completed',
          syncedToFirebaseCount: cloudSyncRef.current.enabled ? 1 : 0,
          createdAt: sessionCreatedAt,
          updatedAt: new Date(nowMs).toISOString(),
          expiresAt: new Date(expiresAtMs).toISOString(),
          expiresAtMs,
        });
        onLocalLibraryChanged?.();

        if (onAudioGenerated) {
          await onAudioGenerated({
            id: sessionAudioId,
            audioData: savedClip,
            audioMimeType: savedMime,
            voiceName: speakerLabel,
            voiceStyle: activeStyle,
            text: shouldAppend ? scriptText : textToSpeak,
            scriptTitle: sessionTitle,
            chunkSize: chunkCharLimit,
            completedChunks: 1,
            totalChunks: 1,
          });
        }

        setCloudSyncStatus({
          state: cloudSyncRef.current.enabled ? 'synced' : 'local',
          text: cloudSyncRef.current.enabled
            ? 'Auto-saved to Library (Cloud + Local · 24h)'
            : 'Auto-saved to Library (Local · 24h)',
        });
      }

      if (!isCompleteRun && cloudPartClips.length > 0 && cloudPartClips.length < chunks.length) {
        setInterruptedSession({
          id: Date.now(),
          audioId: sessionAudioId,
          scriptTitle: sessionTitle,
          fullScriptText: shouldAppend ? scriptText : textToSpeak,
          voiceName: speakerLabel,
          voiceStyle: activeStyle,
          chunkSize: chunkCharLimit,
          totalChunks: chunks.length,
          completedChunks: cloudPartClips.length,
          partClips: [...cloudPartClips],
          createdAt: sessionCreatedAt,
          syncedToFirebaseCount: runState.uploadedCount,
        });
      } else {
        setInterruptedSession(null);
      }

      if (partialErrorText) {
        setStatusMessage({
          type: hitQuotaMidway ? 'error' : 'success',
          text: `Saved ${cloudPartClips.length || studioClips.length}/${chunks.length} parts (${partialErrorText}). Click "Resume Part ${(cloudPartClips.length || studioClips.length) + 1}/${chunks.length}" below or from Library — completed parts won't cost tokens again!`,
        });
      } else if (cancelChunksRef.current) {
        setStatusMessage({
          type: 'success',
          text: `Paused & saved ${cloudPartClips.length}/${chunks.length} parts. Resume remaining parts anytime!`,
        });
      } else if (shouldAppend) {
        setStatusMessage({
          type: 'success',
          text: `Joined ${chunks.length} new chunk${chunks.length > 1 ? 's' : ''} seamlessly & auto-saved to Library (24h)!`,
        });
      } else if (chunks.length > 1 || resumeSession) {
        setStatusMessage({
          type: 'success',
          text: `Completed & auto-saved all ${chunks.length}/${chunks.length} parts to Library (24h auto-clean)!`,
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: playedAutomatically
            ? `Speaking AI human voice (${speakerLabel}) · Auto-saved to Library (24h)!`
            : `Speech generated (${speakerLabel} · ${lastModelUsed}) & auto-saved to Library (24h)!`,
        });
      }
    } catch (err: any) {
      if (cloudPartClips.length > 0) {
        await flushCheckpoint('paused', true);
      }
      setStatusMessage({ type: 'error', text: err.message || 'Speech synthesis failed' });
    } finally {
      if (syncTimerId !== null) window.clearInterval(syncTimerId);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      if (!isSuperseded()) {
        setChunkProgress(null);
        setIsGenerating(false);
      }
    }
  };

  // Sync voice calibration when user picks a style preset in ScriptEditor
  useEffect(() => {
    if (!calibrationRequest) return;
    if (lastHandledCalibrationIdRef.current === calibrationRequest.id) return;
    lastHandledCalibrationIdRef.current = calibrationRequest.id;
    applyCalibrationConfig(calibrationRequest);
  }, [calibrationRequest]);

  // Auto-convert and speak when pasted, transformed, or translated text triggers autoSpeechRequest
  useEffect(() => {
    if (!autoSpeechRequest || !autoSpeechRequest.text.trim()) return;
    if (lastHandledAutoIdRef.current === autoSpeechRequest.id) return;
    lastHandledAutoIdRef.current = autoSpeechRequest.id;
    if (autoSpeechRequest.calibration) {
      applyCalibrationConfig(autoSpeechRequest.calibration);
    } else if (autoSpeechRequest.voiceStyle) {
      setVoiceStyle(autoSpeechRequest.voiceStyle);
    }
    void handleGenerateAudio(
      autoSpeechRequest.text,
      autoSpeechRequest.autoPlay,
      autoSpeechRequest.append,
      undefined,
      autoSpeechRequest.voiceStyle,
      autoSpeechRequest.calibration
    );
  }, [autoSpeechRequest]);

  // Resume interrupted/partial multi-chunk generation directly from Firebase Library or Local Recovery
  useEffect(() => {
    if (!resumeAudioRequest || !resumeAudioRequest.fullScriptText.trim()) return;
    if (lastHandledResumeIdRef.current === resumeAudioRequest.id) return;
    lastHandledResumeIdRef.current = resumeAudioRequest.id;

    const matchedId = resolveVoiceIdByLabel(resumeAudioRequest.voiceName);
    setSelectedVoiceId(matchedId);
    if (resumeAudioRequest.voiceStyle) {
      setVoiceStyle(resumeAudioRequest.voiceStyle);
    }
    void handleGenerateAudio(
      resumeAudioRequest.fullScriptText,
      false,
      false,
      resumeAudioRequest
    );
  }, [resumeAudioRequest]);

  const handleBrowserSpeechPreview = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !scriptText.trim()) return;
    if (isBrowserSpeaking) {
      window.speechSynthesis.cancel();
      setIsBrowserSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const cleaned = scriptText
      .replace(/<(breath|laugh|gasp)>/gi, ' ')
      .replace(/\|(yeah|mhm)\|/gi, '$1');
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.rate = playbackSpeed;
    utterance.pitch = Math.max(0.5, Math.min(2, 1 + pitchSemitones * 0.08));
    utterance.volume = isMuted ? 0 : volume / 100;
    utterance.onend = () => setIsBrowserSpeaking(false);
    utterance.onerror = () => setIsBrowserSpeaking(false);
    setIsBrowserSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handlePlay = async () => {
    if (!audioEngineRef.current || !generatedAudioBase64) return;
    try {
      await audioEngineRef.current.play();
      setIsPlaying(true);
    } catch (err) {
      console.error('Play error:', err);
    }
  };

  const handlePause = () => {
    if (audioEngineRef.current) {
      audioEngineRef.current.pause();
      setIsPlaying(false);
    }
  };

  const handleStop = () => {
    if (audioEngineRef.current) {
      audioEngineRef.current.stop();
      setIsPlaying(false);
      setCurrentTime(0);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setCurrentTime(val);
    if (audioEngineRef.current) {
      audioEngineRef.current.seek(val);
    }
  };

  const handleDownload = async () => {
    const audioToExport = generatedAudioRef.current || generatedAudioBase64;
    if (!audioToExport || exportingRef.current) return;

    const exportKey = [
      audioToExport.length,
      audioToExport.slice(0, 64),
      audioToExport.slice(-32),
      exportFormat,
      roomAmbience,
      audioDynamics,
      pitchSemitones,
      playbackSpeed,
    ].join('|');

    // Instant re-download when clicking Download a 2nd time with identical audio/settings (prevents WASM/OOM crashes)
    if (readyDownload && readyDownload.cacheKey === exportKey) {
      const a = document.createElement('a');
      a.href = readyDownload.url;
      a.download = readyDownload.filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setStatusMessage({
        type: 'success',
        text: `Downloaded: ${readyDownload.filename}. Saved in Library too (24h auto-clean).`,
      });
      return;
    }

    try {
      exportingRef.current = true;
      // Pause active playback before exporting to free CPU & Web Audio RAM
      if (isPlaying && audioEngineRef.current) {
        audioEngineRef.current.pause();
        setIsPlaying(false);
      }
      setIsExporting(true);
      if (readyDownload?.url) {
        revokeBlobUrlSafely(readyDownload.url, 0);
        setReadyDownload(null);
      }
      // Yield to UI so button repaints to "Exporting..." and old blob memory frees before encoding
      await new Promise((r) => setTimeout(r, 40));

      const slug = (scriptTitle || 'voxtube-youtube-speech')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const safeTitle = slug || 'voxtube-youtube-speech';
      const result = await downloadAudioFile(
        audioToExport,
        safeTitle,
        {
          roomAmbience,
          audioDynamics,
          pitchSemitones,
          playbackSpeed,
        },
        exportFormat,
        false
      );
      setReadyDownload({
        url: result.blobUrl,
        filename: result.filename,
        mimeType: AUDIO_EXPORT_FORMATS[exportFormat].mimeType,
        cacheKey: exportKey,
      });
      setStatusMessage({
        type: 'success',
        text: `Ready: ${result.filename}. If your phone didn't auto-save, tap "Save to Phone" below.`,
      });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to export audio file.' });
    } finally {
      exportingRef.current = false;
      setIsExporting(false);
    }
  };

  const handleShareToPhone = async () => {
    if (!readyDownload) return;
    try {
      const response = await fetch(readyDownload.url);
      const blob = await response.blob();
      const file = new File([blob], readyDownload.filename, { type: readyDownload.mimeType });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({
          files: [file],
          title: readyDownload.filename,
        });
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setStatusMessage({ type: 'error', text: 'Tap "Save to Phone" directly to download.' });
      }
    }
  };

  const handleSelectCharacterProfile = (charProfile: VoiceCharacterProfile) => {
    setAutoCharacterMatch(false);
    setSelectedCharacterId(charProfile.id);
    setSelectedVoiceId(charProfile.voiceId);
    setVoiceStyle(charProfile.directorPrompt);
    setPlaybackSpeed(charProfile.recommendedSpeed);
    setPitchSemitones(charProfile.recommendedPitch);
    setRoomAmbience(charProfile.roomAmbience);
    setAudioDynamics(charProfile.audioDynamics);
    setStatusMessage({
      type: 'success',
      text: `Switched Character: ${charProfile.flag} ${charProfile.label} (Voice: ${charProfile.voiceId})`,
    });
  };

  const handleSelectBuiltinVoice = (voice: GooglePrebuiltVoiceOption) => {
    const wasCustomVoice = clonedVoices.some((c) => c.id === selectedVoiceId);
    setAutoCharacterMatch(false);
    setSelectedVoiceId(voice.id);
    if (wasCustomVoice) {
      setPitchSemitones(0);
      setPlaybackSpeed(1.0);
    }
  };

  const handleSelectClonedVoice = (clone: ClonedVoiceItem) => {
    setAutoCharacterMatch(false);
    setSelectedVoiceId(clone.id);
    const parsedPitch = parseFloat(clone.targetPitch || '0');
    if (!Number.isNaN(parsedPitch)) {
      setPitchSemitones(Math.max(-6, Math.min(6, parsedPitch)));
    }
    const parsedSpeed = parseFloat(clone.recommendedSpeed || '');
    if (!Number.isNaN(parsedSpeed) && parsedSpeed >= 0.75 && parsedSpeed <= 2.0) {
      setPlaybackSpeed(parsedSpeed);
    }
  };

  const openEditVoiceModal = (clone: ClonedVoiceItem) => {
    setEditingVoice(clone);
    setEditForm({
      voiceName: clone.voiceName,
      description: clone.description || '',
      personaPrompt: clone.personaPrompt || '',
      targetPitch: clone.targetPitch || '0',
      recommendedSpeed: clone.recommendedSpeed || '1.0',
    });
  };

  const handleSaveVoiceEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVoice || !onUpdateClonedVoice || !editForm.voiceName.trim()) return;
    try {
      setIsSavingEdit(true);
      await onUpdateClonedVoice(editingVoice.id, {
        voiceName: editForm.voiceName.trim(),
        description: editForm.description.trim(),
        personaPrompt: editForm.personaPrompt.trim(),
        targetPitch: editForm.targetPitch,
        recommendedSpeed: editForm.recommendedSpeed,
      });
      if (selectedVoiceId === editingVoice.id) {
        const nextPitch = parseFloat(editForm.targetPitch || '0');
        if (!Number.isNaN(nextPitch)) setPitchSemitones(Math.max(-6, Math.min(6, nextPitch)));
      }
      setEditingVoice(null);
      setStatusMessage({ type: 'success', text: `Updated voice profile "${editForm.voiceName.trim()}".` });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to update voice profile.' });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleCleanUploadedVoiceFile = async (file: File | null) => {
    if (!file || isCleaningUploaded) return;
    if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
      setStatusMessage({ type: 'error', text: 'Please choose an audio or video recording file.' });
      return;
    }

    try {
      setIsCleaningUploaded(true);
      setStatusMessage(null);
      setCleanUploadProgress({ pct: 5, label: 'Starting 3-Mode Cleaner...' });

      const cleaned = await cleanAndSoftenAudioSource(file, {
        engineMode: 'auto',
        rnnoiseStrength: 0.88,
        deHumAndRumble: true,
        vadGateStrength: 0.56,
        softenerPreset: 'silk-soft',
        outputFormat: 'auto',
        includeOriginalBlob: false,
        onProgress: (pct, label) => setCleanUploadProgress({ pct, label }),
      });

      if (cleaned.cleanedBlobUrl) revokeBlobUrlSafely(cleaned.cleanedBlobUrl, 0);

      setAudioDynamics('silk-soft');
      setRoomAmbience('none');
      setReadyDownload(null);
      setGeneratedAudioBase64(cleaned.cleanedBase64);

      if (audioEngineRef.current) {
        audioEngineRef.current.setPostProcessing({ roomAmbience: 'none', audioDynamics: 'silk-soft' });
        audioEngineRef.current.loadAudio(cleaned.cleanedBase64);
      }

      if (cleanAlsoTranscribe && onSendCleanScriptToEditor) {
        setCleanUploadProgress({ pct: 95, label: 'Extracting clean human transcript for Editor...' });
        const compact = await extractCompactAudioBase64ForAnalysis(file);
        const res = await fetch('/api/voice-cleaner/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: compact.audioBase64,
            audioMimeType: compact.audioMimeType,
            removeStumbles: true,
            addSoftBreaths: naturalExpressions,
          }),
        });
        const data = await parseApiJsonResponse(res);
        if (res.ok && data?.analysis?.cleanHumanScript) {
          onSendCleanScriptToEditor(
            `${file.name.replace(/\.[^.]+$/, '')} (Clean Script)`,
            data.analysis.cleanHumanScript
          );
        }
      }

      setStatusMessage({
        type: 'success',
        text: `Cleaned "${file.name}" (-${cleaned.noiseFloorReductionDb.toFixed(1)} dB noise floor) & loaded Silk Soft audio in Studio Monitor!`,
      });
      setShowCleanUploadDrawer(false);
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Failed to clean uploaded voice file.',
      });
    } finally {
      setIsCleaningUploaded(false);
      setCleanUploadProgress(null);
    }
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-5">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-400" />
            Speech Synthesis Engine (TTS)
          </h2>
          <p className="text-xs text-slate-400">
            Powered by <code className="text-indigo-300 font-mono">gemini-3.8-flash-lite-tts</code> &amp; <code className="text-purple-300 font-mono">gemini-3.8-flash-tts</code> with Studio WAV 24kHz mastering
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={ttsModel}
            onChange={(e) => setTtsModel(e.target.value)}
            className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500"
            title="Select Gemini TTS Engine"
          >
            <option value="auto">⚡ Smart Auto (Flash-Lite / Voice Design)</option>
            <option value="gemini-3.8-flash-lite-tts">🚀 Gemini 3.8 Flash-Lite TTS (High Quota)</option>
            <option value="gemini-3.8-flash-tts">🎙️ Gemini 3.8 Flash TTS (Flagship)</option>
            {(availableTtsModels || [])
              .filter(
                (m) =>
                  m !== 'gemini-3.8-flash-lite-tts' &&
                  m !== 'gemini-3.8-flash-tts'
              )
              .map((m) => (
                <option key={m} value={m}>
                  🎙️ {m}
                </option>
              ))}
          </select>

          {generatedAudioBase64 && (
            <button
              type="button"
              onClick={() => setAppendMode((prev) => !prev)}
              className={`px-3 py-2 rounded-xl border text-xs font-medium transition ${
                appendMode
                  ? 'bg-emerald-950/70 border-emerald-600/70 text-emerald-300'
                  : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
              title="Toggle whether clicking Generate replaces current audio or joins onto the end of it"
            >
              {appendMode ? 'Join to Audio: ON' : 'Join to Audio: OFF'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCleanUploadDrawer((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition whitespace-nowrap ${
              showCleanUploadDrawer
                ? 'bg-teal-950/70 border-teal-500/70 text-teal-200'
                : 'bg-slate-950 border-slate-700 text-teal-300 hover:border-teal-500/60'
            }`}
            title="Upload a noisy voice/video recording to clean & soften inside Studio Monitor"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Clean Voice File</span>
          </button>

          {/* Generate Audio Primary Button */}
          <button
            onClick={() => handleGenerateAudio()}
            disabled={isGenerating || !scriptText.trim()}
            className="flex items-center justify-center space-x-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-50 text-white font-medium text-xs sm:text-sm shadow-lg shadow-indigo-600/30 transition"
          >
            {isGenerating ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>
                  {chunkProgress
                    ? chunkProgress.phase === 'merging'
                      ? 'Merging Full Audio...'
                      : `Chunk ${chunkProgress.current}/${chunkProgress.total}...`
                    : 'Synthesizing Studio Audio...'}
                </span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-white" />
                <span>{appendMode && generatedAudioBase64 ? 'Generate & Join Audio' : 'Generate YouTube Speech'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Expandable 3-Mode Upload Voice Cleaner Panel inside Studio */}
      {showCleanUploadDrawer && (
        <div className="bg-slate-950/85 border border-teal-700/50 rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-teal-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              3-Mode Clean &amp; Soften Uploaded Voice (RNNoise WASM + De-Hum + Silk Soft)
            </span>
            {onSendCleanScriptToEditor && (
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cleanAlsoTranscribe}
                  onChange={(e) => setCleanAlsoTranscribe(e.target.checked)}
                  className="rounded bg-slate-900 border-slate-700 text-teal-500"
                />
                <span>Also extract clean text into Script Editor</span>
              </label>
            )}
          </div>

          <input
            ref={cleanUploadInputRef}
            type="file"
            accept="audio/*,video/*"
            className="hidden"
            onChange={(e) => {
              void handleCleanUploadedVoiceFile(e.target.files?.[0] || null);
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-slate-400">
              Upload any noisy voice recording (MP3, WAV, M4A, MP4) — cleans background noise and loads soft speech directly into Studio Monitor.
            </p>
            <button
              type="button"
              disabled={isCleaningUploaded}
              onClick={() => cleanUploadInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold transition shrink-0"
            >
              {isCleaningUploaded ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>{cleanUploadProgress ? `${cleanUploadProgress.pct}%` : 'Cleaning...'}</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload &amp; Clean Voice</span>
                </>
              )}
            </button>
          </div>
          {cleanUploadProgress && (
            <p className="text-[11px] font-mono text-teal-300">{cleanUploadProgress.label}</p>
          )}
        </div>
      )}

      {/* Firebase 5s Sync Badge + Auto-Chunking Live Progress */}
      {(cloudSyncStatus || chunkProgress) && (
        <div className="space-y-2.5">
          {cloudSyncStatus && (
            <div
              className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border text-[11px] font-medium ${
                cloudSyncStatus.state === 'synced'
                  ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-300'
                  : cloudSyncStatus.state === 'syncing'
                  ? 'bg-indigo-950/40 border-indigo-700/50 text-indigo-200'
                  : cloudSyncStatus.state === 'error'
                  ? 'bg-amber-950/40 border-amber-700/50 text-amber-200'
                  : 'bg-slate-950/60 border-slate-700 text-slate-300'
              }`}
            >
              <span className="flex items-center gap-1.5">
                {cloudSyncStatus.state === 'local' ? (
                  <CloudOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{cloudSyncStatus.text}</span>
              </span>
              {cloudSyncEnabled && (
                <span className="text-[10px] font-mono opacity-80 shrink-0">5s Auto-Sync</span>
              )}
            </div>
          )}

          {chunkProgress && (
            <div className="bg-indigo-950/40 border border-indigo-700/50 rounded-xl p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-indigo-200 flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                  {chunkProgress.phase === 'merging'
                    ? `Stitching all ${chunkProgress.current} audio chunks into 1 seamless WAV file...`
                    : `Auto-Chunk Engine: Synthesizing part ${chunkProgress.current} of ${chunkProgress.total}...`}
                </span>
                {chunkProgress.phase === 'synthesizing' && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelChunksRef.current = true;
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-[11px] font-medium transition"
                  >
                    Stop &amp; Save So Far
                  </button>
                )}
              </div>
              <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        ((chunkProgress.phase === 'merging'
                          ? chunkProgress.total
                          : Math.max(0.2, chunkProgress.current - 0.5)) /
                          Math.max(1, chunkProgress.total)) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Active Voice & Character Bar + Expandable "More Voice Options" Drawer */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
            <Globe2 className="w-3.5 h-3.5 text-indigo-400" />
            <span>Active Character &amp; AI Voice</span>
          </label>
          <button
            type="button"
            onClick={() => {
              const nextAuto = !autoCharacterMatch;
              setAutoCharacterMatch(nextAuto);
              if (nextAuto && scriptText.trim()) {
                const matched = detectAutoCharacterForScript(scriptText, voiceStyle);
                setSelectedCharacterId(matched.id);
                setSelectedVoiceId(matched.voiceId);
                setPlaybackSpeed(matched.recommendedSpeed);
                setPitchSemitones(matched.recommendedPitch);
                setRoomAmbience(matched.roomAmbience);
                setAudioDynamics(matched.audioDynamics);
                setStatusMessage({
                  type: 'success',
                  text: `Auto-Switch ON: Matched ${matched.flag} ${matched.label} (${matched.voiceId})`,
                });
              }
            }}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
              autoCharacterMatch
                ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title="Automatically switch Region Character & Neural Voice based on script language/style (you can override manually anytime)"
          >
            {autoCharacterMatch ? 'Auto-Switch: ON' : 'Manual Mode · Tap for Auto'}
          </button>
        </div>

        {/* Clean Two-Slot Summary (Zero Overlapping Icons) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-indigo-950/80 border border-indigo-700/50 flex items-center justify-center text-base shrink-0">
                {activeCharacter.flag}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">{activeCharacter.shortLabel}</p>
                <p className="text-[11px] text-indigo-300 truncate">{activeCharacter.accentNote}</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300 shrink-0">
              {autoCharacterMatch ? 'Auto' : 'Selected'}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg bg-gradient-to-tr ${
                  activeClonedVoice
                    ? 'from-purple-500 to-amber-500'
                    : activeBuiltinVoice?.avatarColor || 'from-blue-500 to-indigo-600'
                } flex items-center justify-center text-white font-bold text-xs shrink-0`}
              >
                {(activeClonedVoice?.voiceName || activeBuiltinVoice?.name || selectedVoiceId)[0]?.toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">
                  {activeClonedVoice ? activeClonedVoice.voiceName : activeBuiltinVoice?.name || selectedVoiceId}
                </p>
                <p className="text-[11px] text-cyan-300 truncate">
                  {activeClonedVoice
                    ? `Custom Base: ${activeClonedVoice.baseVoice}`
                    : `${activeBuiltinVoice?.gender || 'Neural'} · ${activeBuiltinVoice?.tone || 'Google Voice'}`}
                </p>
              </div>
            </div>
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
        </div>

        {/* Single Expandable Arrow Toggle ("More Voice Options") */}
        <button
          type="button"
          onClick={() => setShowMoreVoiceOptions((prev) => !prev)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-950/90 hover:bg-slate-800/80 border border-slate-700/80 text-xs font-semibold text-slate-200 transition"
        >
          <span className="flex items-center gap-2 truncate">
            <span>More Voice Options</span>
            <span className="text-[11px] font-normal text-slate-400 truncate">
              ({VOICE_CHARACTER_PROFILES.length} Characters · {BUILTIN_VOICES.length} Real Google Voices
              {clonedVoices.length > 0 ? ` · ${clonedVoices.length} Custom` : ''})
            </span>
          </span>
          {showMoreVoiceOptions ? (
            <ChevronUp className="w-4 h-4 text-indigo-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-indigo-400 shrink-0" />
          )}
        </button>

        {/* Collapsible Voice & Character Explorer */}
        {showMoreVoiceOptions && (
          <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
            {/* Internal Category Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMoreVoiceTab('characters')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    moreVoiceTab === 'characters'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Characters ({VOICE_CHARACTER_PROFILES.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMoreVoiceTab('voices')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    moreVoiceTab === 'voices'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Google Voices ({BUILTIN_VOICES.length + clonedVoices.length})
                </button>
              </div>

              {moreVoiceTab === 'characters' && (
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'indian', label: '🇮🇳 Indian' },
                      { id: 'global', label: '🇺🇸 USA / Global' },
                      { id: 'pro', label: '🎓 Edu / Motiv' },
                    ] as const
                  ).map((rf) => (
                    <button
                      key={rf.id}
                      type="button"
                      onClick={() => setCharacterRegionFilter(rf.id)}
                      className={`px-2 py-1 rounded-md font-medium transition ${
                        characterRegionFilter === rf.id
                          ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-500/50'
                          : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                      }`}
                    >
                      {rf.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {moreVoiceTab === 'characters' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                {VOICE_CHARACTER_PROFILES.filter(
                  (c) => characterRegionFilter === 'all' || c.regionGroup === characterRegionFilter
                ).map((charOpt) => {
                  const isSelected = selectedCharacterId === charOpt.id;
                  return (
                    <button
                      key={charOpt.id}
                      type="button"
                      onClick={() => handleSelectCharacterProfile(charOpt)}
                      className={`text-left p-3 rounded-xl border transition-all space-y-1.5 ${
                        isSelected
                          ? 'bg-indigo-950/50 border-indigo-500 ring-1 ring-indigo-500'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700 hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-base shrink-0">{charOpt.flag}</span>
                          <span className="text-xs font-bold text-white truncate">{charOpt.label}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
                            {charOpt.voiceId}
                          </span>
                          {isSelected && <CheckCircle className="w-3.5 h-3.5 text-indigo-400" />}
                        </div>
                      </div>
                      <p className="text-[11px] text-indigo-300 truncate">{charOpt.accentNote}</p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                {BUILTIN_VOICES.map((voice) => {
                  const isSelected = selectedVoiceId === voice.id;
                  return (
                    <button
                      key={voice.id}
                      type="button"
                      onClick={() => handleSelectBuiltinVoice(voice)}
                      className={`text-left p-3 rounded-xl border transition-all ${
                        isSelected
                          ? 'bg-indigo-950/45 border-indigo-500 ring-1 ring-indigo-500'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700 hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-lg bg-gradient-to-tr ${voice.avatarColor} flex items-center justify-center text-white font-bold text-xs shrink-0`}
                          >
                            {voice.name[0]}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{voice.name}</p>
                            <p className="text-[11px] text-indigo-300 font-medium truncate">{voice.tone}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] text-slate-300 font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700">
                            {voice.gender}
                          </span>
                          {isSelected && <CheckCircle className="w-3.5 h-3.5 text-indigo-400" />}
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-1.5 line-clamp-1">{voice.description}</p>
                    </button>
                  );
                })}

                {clonedVoices.map((clone) => {
                  const isSelected = selectedVoiceId === clone.id;
                  const isCustomUserVoice = clone.userId !== 'system';
                  return (
                    <div
                      key={clone.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectClonedVoice(clone)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectClonedVoice(clone);
                        }
                      }}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-purple-950/45 border-purple-500 ring-1 ring-purple-500'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700 hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-purple-500 to-amber-500 flex items-center justify-center text-white font-bold text-xs shrink-0">
                            {clone.voiceName[0]?.toUpperCase() || 'V'}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{clone.voiceName}</p>
                            <p className="text-[11px] text-purple-300 font-medium truncate">
                              {clone.description || `Base: ${clone.baseVoice}`}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {isCustomUserVoice && onUpdateClonedVoice && (
                            <button
                              type="button"
                              onClick={() => openEditVoiceModal(clone)}
                              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-indigo-300 transition"
                              title="Edit custom voice profile"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          )}
                          {isCustomUserVoice && onDeleteClonedVoice && (
                            <button
                              type="button"
                              onClick={() => onDeleteClonedVoice(clone.id)}
                              className="p-1 rounded hover:bg-red-950/60 text-slate-400 hover:text-red-400 transition"
                              title="Delete custom voice profile"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                          {isSelected && <CheckCircle className="w-3.5 h-3.5 text-purple-400" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Voice Style Modifier Prompt & Quick Vocal Profile Calibration */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-indigo-400" />
            Vocal Delivery Style &amp; Persona Prompt
          </label>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                applyCalibrationConfig({
                  voiceStyle:
                    'Strict, authoritative educational instructor with crystal-clear articulation, disciplined academic tone, zero casual slang or laughter, and clean deliberate pauses between key steps and concepts',
                  recommendedVoiceId: 'Charon',
                  recommendedSpeed: 0.96,
                  recommendedPitch: 0,
                  roomAmbience: 'none',
                  audioDynamics: 'podcast-master',
                });
                setStatusMessage({
                  type: 'success',
                  text: 'Calibrated for Strict Educational Video (Charon · 0.96x · Dry Studio Clarity · Zero Laughs).',
                });
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-700/60 text-emerald-200 font-medium transition"
            >
              🎓 Strict Educational Fit
            </button>
            <button
              type="button"
              onClick={() => {
                applyCalibrationConfig({
                  voiceStyle:
                    'Commanding, deeply inspiring motivational keynote speaker with resonant chest voice, dramatic pauses before key breakthroughs, rising emotional conviction, and impactful punchline authority',
                  recommendedVoiceId: 'Fenrir',
                  recommendedSpeed: 0.98,
                  recommendedPitch: -1,
                  roomAmbience: 'studio',
                  audioDynamics: 'podcast-master',
                });
                setStatusMessage({
                  type: 'success',
                  text: 'Calibrated for Motivational Keynote Speaker (Fenrir · -1 st Chest Resonance · Studio Broadcast).',
                });
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 font-medium transition"
            >
              🔥 Motivational Speaker Fit
            </button>
            <button
              type="button"
              onClick={() => {
                applyCalibrationConfig({
                  voiceStyle:
                    'Velvety soft, warm, gentle soothing human voice with calm conversational poise, smooth relaxed breath pacing, and zero harshness',
                  recommendedVoiceId: 'Zephyr',
                  recommendedSpeed: 0.9,
                  recommendedPitch: 0,
                  roomAmbience: 'none',
                  audioDynamics: 'silk-soft',
                });
                setStatusMessage({
                  type: 'success',
                  text: 'Activated Silk Soft (Komal / Claude Voice · 0.90x Pitch-Preserved WSOLA · Zero Crackle).',
                });
              }}
              className="px-2.5 py-1 rounded-lg bg-pink-950/60 hover:bg-pink-900/70 border border-pink-700/60 text-pink-200 font-medium transition"
              title="Apply velvety soft Komal/Claude-style warmth filter with smooth de-harshing and pitch-locked slow playback"
            >
              ✨ Silk Soft (Komal Voice)
            </button>
          </div>
        </div>
        <input
          type="text"
          value={voiceStyle}
          onChange={(e) => setVoiceStyle(e.target.value)}
          placeholder="e.g. Strict educational instructor, commanding motivational keynote, or warm vlog storytelling"
          className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
        />
      </div>

      {/* Post-Processing Section */}
      <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-purple-400" />
            <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
              Post-Processing
            </h3>
            {(roomAmbience !== 'none' || audioDynamics !== 'none') && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-950/80 text-purple-300 border border-purple-700/60">
                DSP Active
              </span>
            )}
          </div>
          {(roomAmbience !== 'none' || audioDynamics !== 'none') && (
            <button
              type="button"
              onClick={() => {
                setRoomAmbience('none');
                setAudioDynamics('none');
              }}
              className="text-[11px] text-slate-400 hover:text-white transition"
            >
              Reset Presets
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Room Ambience Dropdown */}
          <div className="space-y-1.5">
            <label
              htmlFor="room-ambience-select"
              className="text-xs font-medium text-slate-300 flex items-center gap-1.5"
            >
              <Building2 className="w-3.5 h-3.5 text-indigo-400" />
              Room Ambience
            </label>
            <select
              id="room-ambience-select"
              value={roomAmbience}
              onChange={(e) => setRoomAmbience(e.target.value as RoomAmbiencePreset)}
              className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
            >
              {(Object.keys(ROOM_AMBIENCE_CONFIGS) as RoomAmbiencePreset[]).map((key) => (
                <option key={key} value={key}>
                  {ROOM_AMBIENCE_CONFIGS[key].label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400">
              {ROOM_AMBIENCE_CONFIGS[roomAmbience].description}
            </p>
          </div>

          {/* Audio Dynamics Dropdown */}
          <div className="space-y-1.5">
            <label
              htmlFor="audio-dynamics-select"
              className="text-xs font-medium text-slate-300 flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              Audio Dynamics
            </label>
            <select
              id="audio-dynamics-select"
              value={audioDynamics}
              onChange={(e) => setAudioDynamics(e.target.value as AudioDynamicsPreset)}
              className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
            >
              {(Object.keys(AUDIO_DYNAMICS_CONFIGS) as AudioDynamicsPreset[]).map((key) => (
                <option key={key} value={key}>
                  {AUDIO_DYNAMICS_CONFIGS[key].label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400">
              {AUDIO_DYNAMICS_CONFIGS[audioDynamics].description}
            </p>
          </div>
        </div>

        {/* Vocal Pitch Shifter Control (-6 to +6 semitones) */}
        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="pitch-semitones-slider" className="font-medium text-slate-300 flex items-center gap-1.5">
              <Music2 className="w-3.5 h-3.5 text-purple-400" />
              Vocal Pitch Shift
            </label>
            <div className="flex items-center gap-2">
              <span className="font-mono text-purple-300 tabular-nums">
                {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} semitones
              </span>
              {pitchSemitones !== 0 && (
                <button
                  type="button"
                  onClick={() => setPitchSemitones(0)}
                  className="text-[11px] text-slate-400 hover:text-white transition"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
          <input
            id="pitch-semitones-slider"
            type="range"
            min={-6}
            max={6}
            step={0.5}
            value={pitchSemitones}
            onChange={(e) => setPitchSemitones(parseFloat(e.target.value))}
            className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-purple-500"
          />
          <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
            <span>-6 st (Deeper)</span>
            <span>0 st (Natural)</span>
            <span>+6 st (Brighter)</span>
          </div>
        </div>
      </div>

      {/* Real-time Waveform Canvas & Studio Monitor */}
      <div className="bg-slate-950 rounded-2xl border border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="font-semibold text-slate-300 flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${isPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`} />
            Studio Waveform Monitor
          </span>
          <span className="font-mono text-indigo-300 font-medium">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>

        {/* Canvas Visualizer */}
        <canvas
          ref={canvasRef}
          width={600}
          height={80}
          className="w-full h-20 rounded-xl bg-slate-900/60 border border-slate-800/80"
        />

        {/* Seek bar */}
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.01}
          value={currentTime}
          onChange={handleSeek}
          disabled={!generatedAudioBase64}
          className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
        />

        {/* Real-time Audio Controls: Play, Pause, Stop, Volume, Speed */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {/* Primary Audio Controls */}
          <div className="flex items-center space-x-2">
            {!isPlaying ? (
              <button
                type="button"
                onClick={handlePlay}
                disabled={!generatedAudioBase64}
                className="w-10 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white flex items-center justify-center shadow transition"
                title="Play Audio"
              >
                <Play className="w-5 h-5 fill-white ml-0.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePause}
                className="w-10 h-10 rounded-xl bg-amber-600 hover:bg-amber-500 text-white flex items-center justify-center shadow transition"
                title="Pause Audio"
              >
                <Pause className="w-5 h-5 fill-white" />
              </button>
            )}

            <button
              type="button"
              onClick={handleStop}
              disabled={!generatedAudioBase64}
              className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 flex items-center justify-center transition"
              title="Stop Audio"
            >
              <Square className="w-4 h-4 fill-slate-300" />
            </button>
          </div>

          {/* Volume Control */}
          <div className="flex items-center space-x-2 bg-slate-900/80 px-3 py-1.5 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => setIsMuted(!isMuted)}
              className="text-slate-400 hover:text-white"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-red-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-indigo-400" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                setVolume(parseInt(e.target.value, 10));
                if (isMuted) setIsMuted(false);
              }}
              className="w-20 sm:w-24 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
            />
            <span className="text-[11px] font-mono text-slate-400 w-8 text-right">
              {isMuted ? '0%' : `${volume}%`}
            </span>
          </div>

          {/* Speaking Speed Controller (0.75x to 2x) */}
          <div className="flex items-center space-x-2 bg-slate-900/80 px-3 py-1.5 rounded-xl border border-slate-800 overflow-x-auto max-w-full">
            <Gauge className="w-4 h-4 text-indigo-400 shrink-0" />
            <span className="text-xs text-slate-400 shrink-0">Speed:</span>
            <div className="flex items-center space-x-1 shrink-0">
              {[0.75, 0.80, 0.85, 0.90, 0.95, 1.0, 1.15, 1.25, 1.5, 2.0].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setPlaybackSpeed(rate)}
                  className={`text-xs px-2 py-0.5 rounded-md font-mono shrink-0 transition ${
                    playbackSpeed === rate
                      ? 'bg-indigo-600 text-white font-bold'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>

          {/* Output Format Selector & Download Button */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-900/90 border border-slate-800 p-1 rounded-xl max-w-full">
            <select
              aria-label="Preferred audio download format"
              value={exportFormat}
              onChange={(e) => {
                setExportFormat(e.target.value as AudioExportFormat);
                if (readyDownload?.url) {
                  revokeBlobUrlSafely(readyDownload.url, 0);
                }
                setReadyDownload(null);
              }}
              disabled={!generatedAudioBase64 || isExporting}
              className="bg-slate-950 border border-slate-700 text-slate-200 text-xs font-mono font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 disabled:opacity-40 cursor-pointer"
              title={AUDIO_EXPORT_FORMATS[exportFormat].description}
            >
              <option value="mp3">MP3 (192 kbps)</option>
              <option value="wav">WAV (Lossless)</option>
              <option value="ogg">OGG (Vorbis)</option>
            </select>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!generatedAudioBase64 || isExporting}
              className="flex items-center space-x-2 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white text-xs font-semibold shadow-md transition"
              title={`Download mastered audio as .${exportFormat} (${AUDIO_EXPORT_FORMATS[exportFormat].description})`}
            >
              <Download className="w-4 h-4" />
              <span>
                {isExporting
                  ? `Exporting ${exportFormat.toUpperCase()}...`
                  : `Download .${exportFormat.toUpperCase()}`}
              </span>
            </button>
          </div>
        </div>

        {/* Guaranteed Mobile Direct Save Bar */}
        {readyDownload && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 bg-emerald-950/50 border border-emerald-700/60 rounded-xl px-3 py-2 text-xs text-emerald-100">
            <span className="truncate font-medium">
              File Ready: <span className="font-mono text-emerald-300">{readyDownload.filename}</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={readyDownload.url}
                download={readyDownload.filename}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save to Phone</span>
              </a>
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={handleShareToPhone}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-200 border border-emerald-600/40 font-semibold transition"
                >
                  Share / Save to Files
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Quota Fallback Notice */}
      {quotaNotice && (
        <div className="px-3.5 py-2 rounded-xl text-xs bg-amber-950/40 border border-amber-800/60 text-amber-200">
          {quotaNotice}
        </div>
      )}

      {/* Status banner */}
      {statusMessage && (
        <div
          className={`px-3.5 py-2.5 rounded-xl text-xs flex flex-wrap items-center justify-between gap-2 ${
            statusMessage.type === 'error'
              ? 'bg-red-950/60 border border-red-800 text-red-200'
              : 'bg-emerald-950/60 border border-emerald-800 text-emerald-200'
          }`}
        >
          <div className="flex items-center space-x-2">
            {statusMessage.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {interruptedSession && !isGenerating && (
              <button
                type="button"
                onClick={() =>
                  void handleGenerateAudio(
                    interruptedSession.fullScriptText,
                    false,
                    false,
                    interruptedSession
                  )
                }
                className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold transition"
              >
                Resume Part {interruptedSession.completedChunks + 1}/{interruptedSession.totalChunks} (Save Tokens)
              </button>
            )}
            {quotaExceeded && typeof window !== 'undefined' && 'speechSynthesis' in window && (
              <button
                type="button"
                onClick={handleBrowserSpeechPreview}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-medium border border-slate-600 transition"
              >
                {isBrowserSpeaking ? 'Stop Browser Preview' : 'Instant Browser Preview (Live Only)'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Edit Custom Cloned Voice Modal */}
      {editingVoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveVoiceEdit}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">Edit Voice Profile</h3>
              <button
                type="button"
                onClick={() => setEditingVoice(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Profile Name</label>
                <input
                  type="text"
                  required
                  value={editForm.voiceName}
                  onChange={(e) => setEditForm((f) => ({ ...f, voiceName: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Description</label>
                <input
                  type="text"
                  value={editForm.description}
                  onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Vocal Persona Prompt</label>
                <textarea
                  rows={2}
                  value={editForm.personaPrompt}
                  onChange={(e) => setEditForm((f) => ({ ...f, personaPrompt: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-purple-500 resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Target Pitch (st)</label>
                  <input
                    type="number"
                    min={-6}
                    max={6}
                    step={0.5}
                    value={editForm.targetPitch}
                    onChange={(e) => setEditForm((f) => ({ ...f, targetPitch: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Recommended Speed</label>
                  <input
                    type="number"
                    min={0.75}
                    max={2}
                    step={0.05}
                    value={editForm.recommendedSpeed}
                    onChange={(e) => setEditForm((f) => ({ ...f, recommendedSpeed: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingVoice(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold disabled:opacity-50"
              >
                {isSavingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
