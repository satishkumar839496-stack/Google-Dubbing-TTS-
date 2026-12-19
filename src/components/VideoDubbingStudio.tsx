import React, { useState, useRef, useEffect } from 'react';
import {
  Film,
  Upload,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Languages,
  RefreshCw,
  Download,
  Plus,
  Trash2,
  Clock,
  FileText,
  CheckCircle,
  AlertCircle,
  Sliders,
  Sparkles,
  Captions,
  ArrowRight,
  Wand2,
  Building2,
  Activity,
  Music2,
  Video,
  Mic,
  Square,
  X,
  Cloud,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  extractVideoAudioWindowsForAnalysis,
  buildTimelineDubbedAudio,
  getBase64AudioDuration,
  downloadAudioFile,
  base64ToBlobUrl,
  base64ToUint8Array,
  compressBase64AudioForFirestore,
  parseApiJsonResponse,
  revokeBlobUrlSafely,
  AudioExportFormat,
  AUDIO_EXPORT_FORMATS,
  RoomAmbiencePreset,
  AudioDynamicsPreset,
  ROOM_AMBIENCE_CONFIGS,
  AUDIO_DYNAMICS_CONFIGS,
  PostProcessingConfig,
} from '../lib/audioUtils';
import { cleanAndSoftenAudioSource } from '../lib/noiseCleaner';
import {
  GOOGLE_PREBUILT_VOICES,
  detectAutoCharacterForScript,
} from '../lib/voiceCharacters';
import {
  ClonedVoiceItem,
  VideoDubSessionRecord,
  VIDEO_DUB_BACKUP_TTL_MS,
  syncVideoDubSessionToFirestore,
  loadActiveVideoDubSessionsFromFirestore,
  loadVideoDubSegmentsFromFirestore,
  deleteVideoDubSessionFromFirestore,
} from '../lib/firebase';
import {
  LocalVideoDubSession,
  saveLocalVideoDubSession,
  saveLocalVideoDubBlob,
  loadLatestLocalVideoDubSession,
  deleteLocalVideoDubSession,
} from '../lib/localRecovery';

export type SegmentEffectPresetId =
  | 'master'
  | 'silk-soft'
  | 'natural-human'
  | 'warm-podcast'
  | 'deep-cinematic'
  | 'bright-creator'
  | 'cathedral-echo';

const VOICE_EFFECT_PRESETS: Record<
  Exclude<SegmentEffectPresetId, 'master'>,
  {
    label: string;
    roomAmbience: RoomAmbiencePreset;
    audioDynamics: AudioDynamicsPreset;
    pitchSemitones: number;
    hint: string;
  }
> = {
  'silk-soft': {
    label: 'Silk Soft (Komal AI)',
    roomAmbience: 'none',
    audioDynamics: 'silk-soft',
    pitchSemitones: 0,
    hint: 'Velvety soft warmth with de-harshing & zero crackle',
  },
  'natural-human': {
    label: 'Natural Human',
    roomAmbience: 'none',
    audioDynamics: 'normalizer',
    pitchSemitones: 0,
    hint: 'Clean natural loudness without artificial room tail',
  },
  'warm-podcast': {
    label: 'Warm Podcast',
    roomAmbience: 'small-room',
    audioDynamics: 'podcast-master',
    pitchSemitones: -0.5,
    hint: 'Intimate room warmth with crisp vocal presence',
  },
  'deep-cinematic': {
    label: 'Deep Documentary',
    roomAmbience: 'studio',
    audioDynamics: 'compressor',
    pitchSemitones: -2,
    hint: 'Richer deeper chest resonance with punchy compression',
  },
  'bright-creator': {
    label: 'Crisp Tech Host',
    roomAmbience: 'studio',
    audioDynamics: 'podcast-master',
    pitchSemitones: 1.5,
    hint: 'Upbeat brighter diction for fast YouTube hooks',
  },
  'cathedral-echo': {
    label: 'Cathedral Echo',
    roomAmbience: 'cathedral',
    audioDynamics: 'normalizer',
    pitchSemitones: -0.5,
    hint: 'Expansive dramatic hall ambience',
  },
};

export interface DubTimelineSegment {
  id: string;
  startSec: number;
  endSec: number;
  speaker: string;
  originalText: string;
  dubbedText: string;
  emotionStyle: string;
  voiceId?: string;
  effectPreset?: SegmentEffectPresetId;
  audioBase64?: string;
  audioDurationSec?: number;
  appliedSpeed?: number;
  fittedDurationSec?: number;
  isDubbing?: boolean;
  isTranslated?: boolean;
  translatedTargetLang?: string;
}

export interface BackgroundDubbingStatus {
  isActive: boolean;
  phase: 'analyzing' | 'translating' | 'dubbing' | 'batch' | 'rendering';
  label: string;
  current: number;
  total: number;
  videoTitle: string;
  firebaseSynced: boolean;
}

interface VideoDubbingStudioProps {
  clonedVoices: ClonedVoiceItem[];
  userId?: string;
  onSendScriptToStudio?: (title: string, script: string) => void;
  onBackgroundStatusChange?: (status: BackgroundDubbingStatus | null) => void;
  externalMediaRequest?: { id: number; file: File } | null;
}

// Module-level TTS cache so repeated voice announcements stay instant & zero-quota after first play
const voiceNoticeAudioCache = new Map<string, string>();
const SILENT_UNLOCK_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface BatchVideoItem {
  id: string;
  file: File;
  status: 'pending' | 'analyzing' | 'dubbing' | 'done' | 'error';
  progressText?: string;
  error?: string;
  durationSec?: number;
  analyzedUntilSec?: number;
  detectedSourceLang?: string;
  detectedVideoStyle?: string;
  segments?: DubTimelineSegment[];
  masterDubBase64?: string;
  masterDubUrl?: string;
  masterMimeType?: string;
}

const TARGET_LANGUAGES = [
  { id: 'Original (Natural Re-Voice)', label: 'Original Language (Convert to Natural AI Voice)' },
  // Indian & South Asian Languages
  { id: 'Hindi', label: 'Hindi (हिंदी)' },
  { id: 'Hinglish', label: 'Hinglish (Natural Indian YouTube)' },
  { id: 'Bengali', label: 'Bengali (বাংলা)' },
  { id: 'Tamil', label: 'Tamil (தமிழ்)' },
  { id: 'Telugu', label: 'Telugu (తెలుగు)' },
  { id: 'Marathi', label: 'Marathi (मराठी)' },
  { id: 'Gujarati', label: 'Gujarati (ગુજરાતી)' },
  { id: 'Punjabi', label: 'Punjabi (ਪੰਜਾਬੀ)' },
  { id: 'Kannada', label: 'Kannada (ಕನ್ನಡ)' },
  { id: 'Malayalam', label: 'Malayalam (മലയാളം)' },
  { id: 'Odia', label: 'Odia (ଓଡ଼ିଆ)' },
  { id: 'Urdu', label: 'Urdu (اردو)' },
  { id: 'Assamese', label: 'Assamese (অসমীয়া)' },
  { id: 'Bhojpuri', label: 'Bhojpuri (भोजपुरी)' },
  { id: 'Nepali', label: 'Nepali (नेपाली)' },
  { id: 'Sinhala', label: 'Sinhala (සිංහල)' },
  { id: 'Sanskrit', label: 'Sanskrit (संस्कृतम्)' },
  // Global Major Languages
  { id: 'English', label: 'English (US / Global)' },
  { id: 'English (UK)', label: 'English (UK)' },
  { id: 'Spanish', label: 'Spanish (Español)' },
  { id: 'Portuguese', label: 'Portuguese (Português)' },
  { id: 'French', label: 'French (Français)' },
  { id: 'German', label: 'German (Deutsch)' },
  { id: 'Italian', label: 'Italian (Italiano)' },
  { id: 'Russian', label: 'Russian (Русский)' },
  { id: 'Japanese', label: 'Japanese (日本語)' },
  { id: 'Korean', label: 'Korean (한국어)' },
  { id: 'Mandarin Chinese', label: 'Chinese Mandarin (中文)' },
  { id: 'Cantonese', label: 'Chinese Cantonese (粵語)' },
  { id: 'Arabic', label: 'Arabic (العربية)' },
  { id: 'Turkish', label: 'Turkish (Türkçe)' },
  { id: 'Indonesian', label: 'Indonesian (Bahasa Indonesia)' },
  { id: 'Malay', label: 'Malay (Bahasa Melayu)' },
  { id: 'Vietnamese', label: 'Vietnamese (Tiếng Việt)' },
  { id: 'Thai', label: 'Thai (ไทย)' },
  { id: 'Filipino', label: 'Filipino / Tagalog' },
  { id: 'Burmese', label: 'Burmese (မြန်မာ)' },
  { id: 'Khmer', label: 'Khmer (ខ្មែរ)' },
  { id: 'Persian', label: 'Persian / Farsi (فارسی)' },
  { id: 'Hebrew', label: 'Hebrew (עברית)' },
  { id: 'Dutch', label: 'Dutch (Nederlands)' },
  { id: 'Polish', label: 'Polish (Polski)' },
  { id: 'Ukrainian', label: 'Ukrainian (Українська)' },
  { id: 'Swedish', label: 'Swedish (Svenska)' },
  { id: 'Norwegian', label: 'Norwegian (Norsk)' },
  { id: 'Danish', label: 'Danish (Dansk)' },
  { id: 'Finnish', label: 'Finnish (Suomi)' },
  { id: 'Greek', label: 'Greek (Ελληνικά)' },
  { id: 'Czech', label: 'Czech (Čeština)' },
  { id: 'Romanian', label: 'Romanian (Română)' },
  { id: 'Hungarian', label: 'Hungarian (Magyar)' },
  { id: 'Swahili', label: 'Swahili (Kiswahili)' },
  { id: 'Amharic', label: 'Amharic (አማርኛ)' },
  { id: 'Yoruba', label: 'Yoruba (Èdè Yorùbá)' },
  { id: 'Hausa', label: 'Hausa' },
  { id: 'Zulu', label: 'Zulu (isiZulu)' },
  { id: '__custom__', label: '+ Other / Custom World Language...' },
];

const BUILTIN_VOICE_OPTIONS = GOOGLE_PREBUILT_VOICES.map((v) => ({
  id: v.id,
  label: `${v.name} (${v.gender} · ${v.tone})`,
  tier: v.tier,
}));

const DUB_TONES = [
  'Natural YouTube Creator',
  'Warm Podcast Host',
  'Strict Educational Lecture',
  'Motivational Keynote Authority',
  'Energetic Tech / Review',
  'Warm Storytelling & Documentary',
  'Friendly Conversational Vlog',
  'Clear Educational Tutorial',
];

export interface DubVideoStyleOption {
  id: string;
  label: string;
  shortLabel: string;
  toneLabel: string;
  recommendedVoiceId?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  roomAmbience?: RoomAmbiencePreset;
  audioDynamics?: AudioDynamicsPreset;
  pitchSemitones?: number;
}

const DUB_VIDEO_STYLES: DubVideoStyleOption[] = [
  {
    id: 'auto',
    label: '🤖 Auto-Detect Video Type & Human Voice (Recommended)',
    shortLabel: 'Auto-Matched',
    toneLabel: 'Natural YouTube Creator',
  },
  {
    id: 'podcast',
    label: '🎙️ Podcast / Candid Conversation',
    shortLabel: 'Podcast',
    toneLabel: 'Warm Podcast Host',
    recommendedVoiceId: 'Zephyr',
    roomAmbience: 'small-room',
    audioDynamics: 'podcast-master',
    pitchSemitones: 0,
  },
  {
    id: 'educational',
    label: '🎓 Educational Video (Strict Academic & Clear)',
    shortLabel: 'Educational Strict',
    toneLabel: 'Strict Educational Lecture',
    recommendedVoiceId: 'Charon',
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    pitchSemitones: 0,
  },
  {
    id: 'motivational',
    label: '🔥 Motivational Speaker (Keynote Authority)',
    shortLabel: 'Motivational Speaker',
    toneLabel: 'Motivational Keynote Authority',
    recommendedVoiceId: 'Fenrir',
    roomAmbience: 'studio',
    audioDynamics: 'podcast-master',
    pitchSemitones: -1,
  },
  {
    id: 'vlog',
    label: '📹 Daily Vlog / Lifestyle Block (ब्लॉग)',
    shortLabel: 'Daily Vlog',
    toneLabel: 'Friendly Conversational Vlog',
    recommendedVoiceId: 'Puck',
    roomAmbience: 'none',
    audioDynamics: 'compressor',
    pitchSemitones: 0,
  },
  {
    id: 'youtube_video',
    label: '🎬 YouTube Video (Creator Retention)',
    shortLabel: 'YouTube Video',
    toneLabel: 'Natural YouTube Creator',
    recommendedVoiceId: 'Puck',
    roomAmbience: 'none',
    audioDynamics: 'compressor',
    pitchSemitones: 0,
  },
  {
    id: 'instagram_reel',
    label: '📱 Instagram Reels / Shorts (Fast Sync)',
    shortLabel: 'Reels / Shorts',
    toneLabel: 'Energetic Tech / Review',
    recommendedVoiceId: 'Puck',
    roomAmbience: 'none',
    audioDynamics: 'compressor',
    pitchSemitones: 0.5,
  },
  {
    id: 'storytelling',
    label: '🎥 Documentary / Deep Storytelling',
    shortLabel: 'Documentary',
    toneLabel: 'Warm Storytelling & Documentary',
    recommendedVoiceId: 'Charon',
    roomAmbience: 'studio',
    audioDynamics: 'podcast-master',
    pitchSemitones: -1,
  },
  {
    id: 'comedy',
    label: '😂 Comedy / Entertainment',
    shortLabel: 'Comedy',
    toneLabel: 'Natural YouTube Creator',
    recommendedVoiceId: 'Puck',
    roomAmbience: 'none',
    audioDynamics: 'compressor',
    pitchSemitones: 0.5,
  },
  {
    id: 'horror_suspense',
    label: '🕯️ Horror / Mystery / Thriller',
    shortLabel: 'Mystery Thriller',
    toneLabel: 'Warm Storytelling & Documentary',
    recommendedVoiceId: 'Charon',
    roomAmbience: 'cathedral',
    audioDynamics: 'normalizer',
    pitchSemitones: -2,
  },
  {
    id: 'emotional',
    label: '💛 Emotional / Heartfelt Story',
    shortLabel: 'Emotional Story',
    toneLabel: 'Warm Storytelling & Documentary',
    recommendedVoiceId: 'Kore',
    roomAmbience: 'small-room',
    audioDynamics: 'normalizer',
    pitchSemitones: 0,
  },
  {
    id: 'tutorial',
    label: '💡 Tech Explainer / Tutorial',
    shortLabel: 'Tech Tutorial',
    toneLabel: 'Clear Educational Tutorial',
    recommendedVoiceId: 'Kore',
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    pitchSemitones: 0,
  },
];

function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds || 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}.${tenths}`;
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds || 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe % 1) * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

function parseSrtOrVtt(raw: string): DubTimelineSegment[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^WEBVTT.*\n+/i, '').trim();
  const blocks = normalized.split(/\n{2,}/);
  const results: DubTimelineSegment[] = [];

  const toSeconds = (tc: string): number => {
    const clean = tc.trim().replace(',', '.');
    const parts = clean.split(':').map((p) => parseFloat(p));
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return Number.isNaN(parts[0]) ? 0 : parts[0];
  };

  blocks.forEach((block, idx) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) return;
    const [startRaw, endRaw] = lines[timeLineIdx].split('-->');
    const startSec = Number(toSeconds(startRaw).toFixed(2));
    const endSec = Math.max(startSec + 0.5, Number(toSeconds(endRaw.split(' ')[0]).toFixed(2)));
    const text = lines.slice(timeLineIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!text) return;

    results.push({
      id: `srt_${Date.now()}_${idx}`,
      startSec,
      endSec,
      speaker: 'Narrator',
      originalText: text,
      dubbedText: text,
      emotionStyle: 'Natural conversational delivery',
    });
  });

  if (results.length > 0) {
    return results;
  }

  // Fallback: parse simple YouTube timestamps like "0:00 Intro text", "[00:15] Hook", or "01:02:05 - Point"
  const timestampLineRegex = /^\[?(\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?\s*(?:[-–—|]\s*)?(.+)$/;
  const lineMatches: Array<{ startSec: number; text: string }> = [];

  for (const rawLine of normalized.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const match = trimmed.match(timestampLineRegex);
    if (!match) continue;
    const startSec = Number(toSeconds(match[1]).toFixed(2));
    const text = match[2].trim();
    if (text) {
      lineMatches.push({ startSec, text });
    }
  }

  return lineMatches.map((entry, idx) => {
    const nextStart = idx < lineMatches.length - 1 ? lineMatches[idx + 1].startSec : entry.startSec + 4;
    const endSec = Number(Math.max(entry.startSec + 0.8, nextStart).toFixed(2));
    return {
      id: `yt_ts_${Date.now()}_${idx}`,
      startSec: entry.startSec,
      endSec,
      speaker: 'Narrator',
      originalText: entry.text,
      dubbedText: entry.text,
      emotionStyle: 'Natural conversational delivery',
    };
  });
}

export const VideoDubbingStudio: React.FC<VideoDubbingStudioProps> = ({
  clonedVoices,
  userId,
  onSendScriptToStudio,
  onBackgroundStatusChange,
  externalMediaRequest,
}) => {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const [targetLanguage, setTargetLanguage] = useState<string>('Original (Natural Re-Voice)');
  const [customLanguage, setCustomLanguage] = useState<string>('');
  const [dubModelMode, setDubModelMode] = useState<'eco' | 'pro'>('eco');
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('Puck');
  const [dubVideoStyle, setDubVideoStyle] = useState<string>('auto');
  const [detectedVideoStyle, setDetectedVideoStyle] = useState<string | null>(null);
  const [detectedStyleReason, setDetectedStyleReason] = useState<string>('');
  const [dubNaturalExpressions, setDubNaturalExpressions] = useState<boolean>(true);
  const [dubTone, setDubTone] = useState<string>(DUB_TONES[0]);
  const [autoFitTiming, setAutoFitTiming] = useState<boolean>(true);
  const [originalAudioVol, setOriginalAudioVol] = useState<number>(15);
  const [dubbedAudioVol, setDubbedAudioVol] = useState<number>(100);
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('mp3');

  // Master Voice Effects & Post-Processing
  const [roomAmbience, setRoomAmbience] = useState<RoomAmbiencePreset>('studio');
  const [audioDynamics, setAudioDynamics] = useState<AudioDynamicsPreset>('podcast-master');
  const [pitchSemitones, setPitchSemitones] = useState<number>(0);

  const [segments, setSegments] = useState<DubTimelineSegment[]>([]);
  const [analyzedUntilSec, setAnalyzedUntilSec] = useState<number>(0);
  const [detectedSourceLang, setDetectedSourceLang] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isTranslatingTimeline, setIsTranslatingTimeline] = useState<boolean>(false);
  const [isBatchDubbing, setIsBatchDubbing] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isRenderingVideo, setIsRenderingVideo] = useState<boolean>(false);
  const [videoRenderPct, setVideoRenderPct] = useState<number>(0);

  // 50-Video Multi-File Batch Queue
  const [batchQueue, setBatchQueue] = useState<BatchVideoItem[]>([]);
  const [isProcessingQueue, setIsProcessingQueue] = useState<boolean>(false);
  const cancelQueueRef = useRef<boolean>(false);

  // Mobile-friendly direct download fallbacks (cached with keys so 2nd clicks re-download instantaneously)
  const [readyAudioDownload, setReadyAudioDownload] = useState<{
    url: string;
    filename: string;
    cacheKey: string;
  } | null>(null);
  const [readyVideoDownload, setReadyVideoDownload] = useState<{
    url: string;
    filename: string;
    cacheKey: string;
  } | null>(null);

  // Direct Mic Voice Recording & 3-Mode Source Voice Cleaner
  const [isRecordingMic, setIsRecordingMic] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [preCleanSourceAudio, setPreCleanSourceAudio] = useState<boolean>(true);
  const [isCleaningOriginalVoice, setIsCleaningOriginalVoice] = useState<boolean>(false);

  const [masterDubBase64, setMasterDubBase64] = useState<string | null>(null);
  const [masterDubUrl, setMasterDubUrl] = useState<string | null>(null);
  const [clipPreviewUrl, setClipPreviewUrl] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'success' | 'info'; text: string } | null>(null);

  // 24-Hour Auto-Expiring Firebase + Local Crash Recovery Backup
  const [cloudBackupState, setCloudBackupState] = useState<{
    sessionId: string;
    syncedCount: number;
    totalCount: number;
    expiresAtMs: number;
    syncing: boolean;
  } | null>(null);
  const [recoverableBackup, setRecoverableBackup] = useState<{
    source: 'local' | 'firebase';
    id: string;
    videoTitle: string;
    targetLanguage: string;
    totalSegments: number;
    dubbedCount: number;
    expiresAtMs: number;
    localSession?: LocalVideoDubSession;
    cloudSession?: VideoDubSessionRecord;
  } | null>(null);
  const [isRestoringBackup, setIsRestoringBackup] = useState<boolean>(false);

  const effectiveTargetLanguage =
    targetLanguage === '__custom__' ? customLanguage.trim() || 'Hindi' : targetLanguage;
  const effectiveDubStyleKey =
    dubVideoStyle === 'auto' ? detectedVideoStyle || 'youtube_video' : dubVideoStyle;

  const applyDubVideoStyleCalibration = (styleKey: string) => {
    const matched = DUB_VIDEO_STYLES.find((s) => s.id === styleKey && s.id !== 'auto');
    if (!matched) return;
    setDubTone(matched.toneLabel);
    const isUsingCustomClone = clonedVoices.some((c) => c.id === selectedVoiceId);
    if (matched.recommendedVoiceId && !isUsingCustomClone) {
      setSelectedVoiceId(matched.recommendedVoiceId);
    }
    if (matched.roomAmbience) setRoomAmbience(matched.roomAmbience);
    if (matched.audioDynamics) setAudioDynamics(matched.audioDynamics);
    if (typeof matched.pitchSemitones === 'number' && !isUsingCustomClone) {
      setPitchSemitones(matched.pitchSemitones);
    }
  };

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dubAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const cancelVideoRenderRef = useRef<boolean>(false);
  const cancelDubbingRef = useRef<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartMsRef = useRef<number>(0);
  const segmentsRef = useRef<DubTimelineSegment[]>([]);
  const analyzedUntilSecRef = useRef<number>(0);
  const rebuildSeqRef = useRef<number>(0);
  const videoDurationRef = useRef<number>(0);
  const isRenderingVideoRef = useRef<boolean>(false);
  const exportingAudioRef = useRef<boolean>(false);
  const clipPreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  const masterDubUrlRef = useRef<string | null>(null);
  const clipPreviewUrlRef = useRef<string | null>(null);
  const readyAudioDownloadUrlRef = useRef<string | null>(null);
  const readyVideoDownloadUrlRef = useRef<string | null>(null);

  const [voiceGuideEnabled, setVoiceGuideEnabled] = useState<boolean>(true);
  const voiceGuideEnabledRef = useRef<boolean>(true);
  const announcementAudioRef = useRef<HTMLAudioElement | null>(null);
  const announcementBlobUrlRef = useRef<string | null>(null);
  const spokenNoticeSessionRef = useRef<Set<string>>(new Set());

  // Backup tracking refs (to sync only newly dubbed/changed segments incrementally)
  const dubSessionIdRef = useRef<string>(`dub_${Date.now()}`);
  const dubSessionMetaRef = useRef<{ createdAt: string; expiresAt: string; expiresAtMs: number } | null>(null);
  const syncedSegmentMapRef = useRef<Map<string, string>>(new Map());
  const prevCloudTotalSegmentsRef = useRef<number>(0);
  const cleanedSessionsRef = useRef<Set<string>>(new Set());
  const backupDirtyRef = useRef<boolean>(false);
  const backupInFlightRef = useRef<boolean>(false);

  const batchQueueRef = useRef<BatchVideoItem[]>([]);

  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  useEffect(() => {
    batchQueueRef.current = batchQueue;
  }, [batchQueue]);

  useEffect(() => {
    voiceGuideEnabledRef.current = voiceGuideEnabled;
    if (!voiceGuideEnabled) {
      if (announcementAudioRef.current) {
        announcementAudioRef.current.pause();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    }
  }, [voiceGuideEnabled]);

  useEffect(() => {
    videoDurationRef.current = videoDuration;
  }, [videoDuration]);

  useEffect(() => {
    return () => {
      if (recTimerRef.current !== null) {
        window.clearInterval(recTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (clipPreviewAudioRef.current) {
        clipPreviewAudioRef.current.pause();
        clipPreviewAudioRef.current = null;
      }
      if (announcementAudioRef.current) {
        announcementAudioRef.current.pause();
        announcementAudioRef.current = null;
      }
      if (announcementBlobUrlRef.current) {
        URL.revokeObjectURL(announcementBlobUrlRef.current);
        announcementBlobUrlRef.current = null;
      }
      batchQueueRef.current.forEach((item) => {
        if (item.masterDubUrl) URL.revokeObjectURL(item.masterDubUrl);
      });
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    videoUrlRef.current = videoUrl;
  }, [videoUrl]);

  useEffect(() => {
    masterDubUrlRef.current = masterDubUrl;
  }, [masterDubUrl]);

  useEffect(() => {
    clipPreviewUrlRef.current = clipPreviewUrl;
  }, [clipPreviewUrl]);

  useEffect(() => {
    readyAudioDownloadUrlRef.current = readyAudioDownload?.url || null;
  }, [readyAudioDownload]);

  useEffect(() => {
    readyVideoDownloadUrlRef.current = readyVideoDownload?.url || null;
  }, [readyVideoDownload]);

  const lastHandledExternalMediaIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (
      externalMediaRequest &&
      externalMediaRequest.file &&
      externalMediaRequest.id !== lastHandledExternalMediaIdRef.current
    ) {
      lastHandledExternalMediaIdRef.current = externalMediaRequest.id;
      handleSelectVideoFile(externalMediaRequest.file, 0, true);
    }
  }, [externalMediaRequest]);

  useEffect(() => {
    return () => {
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      if (masterDubUrlRef.current) URL.revokeObjectURL(masterDubUrlRef.current);
      if (clipPreviewUrlRef.current) URL.revokeObjectURL(clipPreviewUrlRef.current);
      if (readyAudioDownloadUrlRef.current) URL.revokeObjectURL(readyAudioDownloadUrlRef.current);
      if (readyVideoDownloadUrlRef.current) URL.revokeObjectURL(readyVideoDownloadUrlRef.current);
    };
  }, []);

  // Check for unexpired (< 24h) crash-recovery backups on boot/sign-in & auto-prune expired backups
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const local = await loadLatestLocalVideoDubSession();
      let cloud: VideoDubSessionRecord | null = null;
      if (userId) {
        try {
          const activeCloud = await loadActiveVideoDubSessionsFromFirestore(userId);
          cloud = activeCloud.length > 0 ? activeCloud[0] : null;
        } catch {
          cloud = null;
        }
      }

      if (cancelled) return;

      if (local && local.segments.length > 0 && (!cloud || local.updatedAt >= cloud.updatedAt)) {
        setRecoverableBackup({
          source: 'local',
          id: local.id,
          videoTitle: local.videoTitle,
          targetLanguage: local.targetLanguage,
          totalSegments: local.segments.length,
          dubbedCount: local.segments.filter((s) => Boolean(s.audioBase64)).length,
          expiresAtMs: local.expiresAtMs,
          localSession: local,
          cloudSession: cloud || undefined,
        });
      } else if (cloud && cloud.totalSegments > 0) {
        setRecoverableBackup({
          source: 'firebase',
          id: cloud.id,
          videoTitle: cloud.videoTitle,
          targetLanguage: cloud.targetLanguage,
          totalSegments: cloud.totalSegments,
          dubbedCount: cloud.dubbedSegmentsCount,
          expiresAtMs: cloud.expiresAtMs,
          cloudSession: cloud,
        });
      } else {
        setRecoverableBackup(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const unlockAnnouncementAudio = () => {
    if (!voiceGuideEnabledRef.current || typeof Audio === 'undefined') return;
    try {
      if (!announcementAudioRef.current) {
        announcementAudioRef.current = new Audio();
      }
      const el = announcementAudioRef.current;
      el.muted = true;
      el.src = SILENT_UNLOCK_WAV_DATA_URI;
      void el.play().catch(() => {});
    } catch {
      // ignore
    }
  };

  const speakWithBrowserFallback = (text: string) => {
    if (!voiceGuideEnabledRef.current) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'hi-IN';
      utter.rate = 0.98;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const speakDubbingNoticeOnce = async (noticeKey: string, hindiText: string, scopeId?: string) => {
    if (!voiceGuideEnabledRef.current) return;
    const token = `${scopeId || dubSessionIdRef.current}:${noticeKey}`;
    if (spokenNoticeSessionRef.current.has(token)) return;
    spokenNoticeSessionRef.current.add(token);

    try {
      let audioBase64 = voiceNoticeAudioCache.get(noticeKey);
      if (!audioBase64) {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: hindiText,
            voiceName: 'Kore',
            style: 'Warm, calm, reassuring Hindi studio assistant speaking clearly',
            ttsModel: 'gemini-3.8-flash-lite-tts',
            pitch: 0,
            speed: 0.98,
            naturalExpressions: false,
          }),
        });
        if (res.ok) {
          const data = await parseApiJsonResponse(res);
          if (typeof data?.audioData === 'string' && data.audioData.length > 0) {
            const audioStr: string = data.audioData;
            audioBase64 = audioStr;
            voiceNoticeAudioCache.set(noticeKey, audioStr);
          }
        }
      }

      if (!voiceGuideEnabledRef.current) return;

      if (audioBase64) {
        if (announcementBlobUrlRef.current) {
          URL.revokeObjectURL(announcementBlobUrlRef.current);
        }
        const blobUrl = base64ToBlobUrl(audioBase64, 'audio/wav');
        announcementBlobUrlRef.current = blobUrl;

        if (!announcementAudioRef.current) {
          announcementAudioRef.current = new Audio();
        }
        const el = announcementAudioRef.current;
        el.pause();
        el.muted = false;
        el.volume = 1;
        el.src = blobUrl;
        await el.play();
        return;
      }
    } catch {
      // Fall back to system speechSynthesis if TTS endpoint or autoplay blocked
    }

    speakWithBrowserFallback(hindiText);
  };

  // Report live background dubbing status to App shell so user can work on other tabs freely
  useEffect(() => {
    if (!onBackgroundStatusChange) return;
    const isActive =
      isAnalyzing || isTranslatingTimeline || isBatchDubbing || isProcessingQueue || isRenderingVideo;
    if (!isActive) {
      onBackgroundStatusChange(null);
      return;
    }

    const doneInBatch = batchQueue.filter((q) => q.status === 'done').length;
    if (isBatchDubbing) {
      onBackgroundStatusChange({
        isActive: true,
        phase: 'dubbing',
        label: batchProgress
          ? `Dubbing ${batchProgress.current}/${batchProgress.total} parts`
          : 'Dubbing segments...',
        current: batchProgress?.current || 0,
        total: batchProgress?.total || segments.length,
        videoTitle: videoFile?.name || 'Video Dubbing',
        firebaseSynced: Boolean(userId),
      });
    } else if (isProcessingQueue) {
      onBackgroundStatusChange({
        isActive: true,
        phase: 'batch',
        label: `Batch Queue ${doneInBatch}/${batchQueue.length} videos`,
        current: doneInBatch,
        total: batchQueue.length,
        videoTitle: 'Batch Dubbing Queue',
        firebaseSynced: Boolean(userId),
      });
    } else if (isRenderingVideo) {
      onBackgroundStatusChange({
        isActive: true,
        phase: 'rendering',
        label: `Rendering video ${videoRenderPct}%`,
        current: videoRenderPct,
        total: 100,
        videoTitle: videoFile?.name || 'Video Export',
        firebaseSynced: Boolean(userId),
      });
    } else if (isTranslatingTimeline) {
      onBackgroundStatusChange({
        isActive: true,
        phase: 'translating',
        label: 'Translating timeline segments...',
        current: 0,
        total: segments.length,
        videoTitle: videoFile?.name || 'Video Translation',
        firebaseSynced: Boolean(userId),
      });
    } else {
      onBackgroundStatusChange({
        isActive: true,
        phase: 'analyzing',
        label: 'Analyzing video audio timeline...',
        current: 0,
        total: 0,
        videoTitle: videoFile?.name || 'Video Analysis',
        firebaseSynced: Boolean(userId),
      });
    }
  }, [
    isAnalyzing,
    isTranslatingTimeline,
    isBatchDubbing,
    isProcessingQueue,
    isRenderingVideo,
    batchProgress,
    videoRenderPct,
    batchQueue,
    segments.length,
    videoFile?.name,
    userId,
    onBackgroundStatusChange,
  ]);

  const ensureSessionMeta = () => {
    if (!dubSessionMetaRef.current) {
      const nowMs = Date.now();
      const expiresAtMs = nowMs + VIDEO_DUB_BACKUP_TTL_MS;
      dubSessionMetaRef.current = {
        createdAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
        expiresAtMs,
      };
    }
    return dubSessionMetaRef.current;
  };

  const saveLocalDubCheckpoint = async (
    nextSegments: DubTimelineSegment[],
    statusOverride?: 'analyzing' | 'dubbing' | 'ready' | 'downloaded'
  ) => {
    if (nextSegments.length === 0) return;
    const meta = ensureSessionMeta();
    const sessionId = dubSessionIdRef.current;
    if (cleanedSessionsRef.current.has(sessionId)) return;
    const dubbedLen = nextSegments.filter((s) => Boolean(s.audioBase64)).length;
    const computedStatus =
      statusOverride ||
      (dubbedLen >= nextSegments.length ? 'ready' : dubbedLen > 0 ? 'dubbing' : 'analyzing');

    await saveLocalVideoDubSession({
      id: sessionId,
      videoTitle: videoFile?.name || 'YouTube Video',
      videoSizeBytes: videoFile?.size || 0,
      videoMimeType: videoFile?.type || 'video/mp4',
      videoDurationSec: videoDurationRef.current || videoDuration,
      targetLanguage: effectiveTargetLanguage,
      detectedSourceLanguage: detectedSourceLang || undefined,
      analyzedUntilSec: analyzedUntilSecRef.current || undefined,
      dubTone,
      selectedVoiceId,
      modelMode: dubModelMode,
      segments: nextSegments.map((s) => ({
        id: s.id,
        startSec: s.startSec,
        endSec: s.endSec,
        speaker: s.speaker,
        originalText: s.originalText,
        dubbedText: s.dubbedText,
        emotionStyle: s.emotionStyle,
        voiceId: s.voiceId,
        effectPreset: s.effectPreset,
        audioBase64: s.audioBase64,
        audioDurationSec: s.audioDurationSec,
        isTranslated: s.isTranslated,
        translatedTargetLang: s.translatedTargetLang,
      })),
      status: computedStatus,
      expiresAt: meta.expiresAt,
      expiresAtMs: meta.expiresAtMs,
      createdAt: meta.createdAt,
      updatedAt: new Date().toISOString(),
    });
  };

  const persistDubBackup = async (
    nextSegments: DubTimelineSegment[],
    statusOverride?: 'analyzing' | 'dubbing' | 'ready' | 'downloaded',
    forceAll = false
  ) => {
    if (nextSegments.length === 0) return;
    const meta = ensureSessionMeta();
    const sessionId = dubSessionIdRef.current;
    if (cleanedSessionsRef.current.has(sessionId)) return;
    const dubbedLen = nextSegments.filter((s) => Boolean(s.audioBase64)).length;
    const computedStatus =
      statusOverride ||
      (dubbedLen >= nextSegments.length ? 'ready' : dubbedLen > 0 ? 'dubbing' : 'analyzing');

    // 1. Save lightweight timeline & compressed audio locally to IndexedDB immediately
    void saveLocalDubCheckpoint(nextSegments, computedStatus);

    // 2. If signed in, incrementally upload only changed/newly-dubbed segments to Firebase in background
    if (!userId || backupInFlightRef.current) {
      if (userId) backupDirtyRef.current = true;
      return;
    }

    const indicesToSync: number[] = [];
    for (let i = 0; i < nextSegments.length; i++) {
      const seg = nextSegments[i];
      const sig = `${i}|${seg.startSec}|${seg.endSec}|${seg.dubbedText}|${seg.audioBase64 ? seg.audioBase64.length : 0}|${seg.voiceId || ''}|${seg.effectPreset || ''}`;
      if (forceAll || syncedSegmentMapRef.current.get(seg.id) !== sig) {
        indicesToSync.push(i);
      }
    }

    const shrunkTail = prevCloudTotalSegmentsRef.current > nextSegments.length;
    if (indicesToSync.length === 0 && !forceAll && !shrunkTail) return;

    backupInFlightRef.current = true;
    setCloudBackupState({
      sessionId,
      syncedCount: nextSegments.filter((s) => Boolean(s.audioBase64)).length,
      totalCount: nextSegments.length,
      expiresAtMs: meta.expiresAtMs,
      syncing: true,
    });

    try {
      await syncVideoDubSessionToFirestore({
        sessionId,
        userId,
        videoTitle: videoFile?.name || 'YouTube Video',
        videoSizeBytes: videoFile?.size || 0,
        videoDurationSec: videoDuration,
        analyzedUntilSec: analyzedUntilSecRef.current || undefined,
        targetLanguage: effectiveTargetLanguage,
        detectedSourceLanguage: detectedSourceLang || undefined,
        dubTone,
        selectedVoiceId,
        modelMode: dubModelMode,
        segments: nextSegments,
        segmentIndicesToSync: indicesToSync,
        previousTotalSegments: prevCloudTotalSegmentsRef.current,
        status: computedStatus,
        createdAt: meta.createdAt,
        expiresAt: meta.expiresAt,
        expiresAtMs: meta.expiresAtMs,
      });

      if (cleanedSessionsRef.current.has(sessionId) || dubSessionIdRef.current !== sessionId) {
        return;
      }

      prevCloudTotalSegmentsRef.current = nextSegments.length;
      const activeIds = new Set(nextSegments.map((s) => s.id));
      for (const existingId of Array.from(syncedSegmentMapRef.current.keys())) {
        if (!activeIds.has(existingId)) {
          syncedSegmentMapRef.current.delete(existingId);
        }
      }
      for (const idx of indicesToSync) {
        const seg = nextSegments[idx];
        if (seg) {
          const sig = `${idx}|${seg.startSec}|${seg.endSec}|${seg.dubbedText}|${seg.audioBase64 ? seg.audioBase64.length : 0}|${seg.voiceId || ''}|${seg.effectPreset || ''}`;
          syncedSegmentMapRef.current.set(seg.id, sig);
        }
      }

      setCloudBackupState({
        sessionId,
        syncedCount: nextSegments.filter((s) => Boolean(s.audioBase64)).length,
        totalCount: nextSegments.length,
        expiresAtMs: meta.expiresAtMs,
        syncing: false,
      });
    } catch {
      backupDirtyRef.current = true;
      setCloudBackupState((prev) => (prev ? { ...prev, syncing: false } : null));
    } finally {
      backupInFlightRef.current = false;
    }
  };

  // Periodic 5-second background Firebase sync for active dubbing/editing changes
  useEffect(() => {
    if (!userId || segments.length === 0) return;
    const timer = window.setInterval(() => {
      if (!backupDirtyRef.current || backupInFlightRef.current) return;
      backupDirtyRef.current = false;
      void persistDubBackup(segmentsRef.current);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [userId, segments.length]);

  const cleanupCurrentDubBackup = async (reason: 'downloaded' | 'manual' = 'downloaded') => {
    const id = dubSessionIdRef.current;
    cleanedSessionsRef.current.add(id);
    backupDirtyRef.current = false;
    syncedSegmentMapRef.current.clear();
    prevCloudTotalSegmentsRef.current = 0;
    dubSessionMetaRef.current = null;
    setCloudBackupState(null);
    await deleteLocalVideoDubSession(id);
    if (userId) {
      await deleteVideoDubSessionFromFirestore(id).catch(() => {});
    }
    if (reason === 'downloaded') {
      setStatusMessage({
        type: 'success',
        text: 'Dubbed video saved! Temporary cloud & local backup automatically cleaned up.',
      });
    }
  };

  const handleRestoreRecoverableBackup = async () => {
    if (!recoverableBackup) return;
    setIsRestoringBackup(true);
    try {
      let restoredSegments: DubTimelineSegment[] = [];
      let restoredTitle = recoverableBackup.videoTitle;
      let restoredDur = 0;
      let restoredAnalyzedUntil = 0;
      let restoredSourceLang: string | undefined;
      let restoredTargetLang = recoverableBackup.targetLanguage;
      let restoredFile: File | null = null;

      if (recoverableBackup.localSession) {
        const ls = recoverableBackup.localSession;
        restoredTargetLang = ls.targetLanguage;
        restoredSegments = ls.segments.map((s) => ({
          ...s,
          effectPreset: (s.effectPreset as SegmentEffectPresetId) || undefined,
          isTranslated:
            typeof s.isTranslated === 'boolean'
              ? s.isTranslated
              : Boolean(s.dubbedText && s.originalText && s.dubbedText.trim() !== s.originalText.trim()),
          translatedTargetLang: s.translatedTargetLang || ls.targetLanguage,
        }));
        restoredTitle = ls.videoTitle;
        restoredDur = ls.videoDurationSec;
        restoredAnalyzedUntil =
          typeof ls.analyzedUntilSec === 'number' && ls.analyzedUntilSec > 0
            ? ls.analyzedUntilSec
            : restoredSegments.length > 0
            ? Math.max(...restoredSegments.map((s) => s.endSec))
            : 0;
        restoredSourceLang = ls.detectedSourceLanguage;
        if (ls.videoFileBlob) {
          restoredFile = new File([ls.videoFileBlob], ls.videoTitle || 'recovered-video.mp4', {
            type: ls.videoMimeType || 'video/mp4',
          });
        }
        dubSessionIdRef.current = ls.id;
        dubSessionMetaRef.current = {
          createdAt: ls.createdAt,
          expiresAt: ls.expiresAt,
          expiresAtMs: ls.expiresAtMs,
        };
      } else if (recoverableBackup.cloudSession) {
        const cs = recoverableBackup.cloudSession;
        const cloudSegs = await loadVideoDubSegmentsFromFirestore(cs.id, cs.totalSegments || 500);
        restoredTargetLang = cs.targetLanguage;
        restoredSegments = cloudSegs.map((s) => ({
          ...s,
          effectPreset: (s.effectPreset as SegmentEffectPresetId) || undefined,
          isTranslated: Boolean(s.dubbedText && s.originalText && s.dubbedText.trim() !== s.originalText.trim()),
          translatedTargetLang: cs.targetLanguage,
        }));
        restoredTitle = cs.videoTitle;
        restoredDur = cs.videoDurationSec;
        restoredAnalyzedUntil =
          typeof cs.analyzedUntilSec === 'number' && cs.analyzedUntilSec > 0
            ? cs.analyzedUntilSec
            : restoredSegments.length > 0
            ? Math.max(...restoredSegments.map((s) => s.endSec))
            : 0;
        restoredSourceLang = cs.detectedSourceLanguage;
        dubSessionIdRef.current = cs.id;
        dubSessionMetaRef.current = {
          createdAt: cs.createdAt,
          expiresAt: cs.expiresAt,
          expiresAtMs: cs.expiresAtMs,
        };
      }

      if (restoredFile) {
        if (videoUrlRef.current) revokeBlobUrlSafely(videoUrlRef.current, 15000);
        setVideoFile(restoredFile);
        setVideoUrl(URL.createObjectURL(restoredFile));
      }
      if (restoredDur > 0) {
        videoDurationRef.current = restoredDur;
        setVideoDuration(restoredDur);
      }
      analyzedUntilSecRef.current = restoredAnalyzedUntil;
      setAnalyzedUntilSec(restoredAnalyzedUntil);
      if (restoredSourceLang) setDetectedSourceLang(restoredSourceLang);
      if (TARGET_LANGUAGES.some((l) => l.id === restoredTargetLang)) {
        setTargetLanguage(restoredTargetLang);
      } else if (restoredTargetLang) {
        setTargetLanguage('__custom__');
        setCustomLanguage(restoredTargetLang);
      }

      setSegments(restoredSegments);
      segmentsRef.current = restoredSegments;
      cleanedSessionsRef.current.delete(dubSessionIdRef.current);
      syncedSegmentMapRef.current.clear();
      if (recoverableBackup.source === 'firebase') {
        prevCloudTotalSegmentsRef.current = restoredSegments.length;
        restoredSegments.forEach((s, idx) => {
          const sig = `${idx}|${s.startSec}|${s.endSec}|${s.dubbedText}|${s.audioBase64 ? s.audioBase64.length : 0}|${s.voiceId || ''}|${s.effectPreset || ''}`;
          syncedSegmentMapRef.current.set(s.id, sig);
        });
      } else {
        // Restored from IndexedDB local store: mark dirty so any segments not yet in Firebase sync smoothly
        prevCloudTotalSegmentsRef.current = recoverableBackup.cloudSession?.totalSegments || 0;
        backupDirtyRef.current = true;
      }

      if (restoredSegments.some((s) => Boolean(s.audioBase64))) {
        await rebuildMasterTimelineAudio(restoredSegments, autoFitTiming, undefined, restoredDur);
      }

      setCloudBackupState({
        sessionId: dubSessionIdRef.current,
        syncedCount: restoredSegments.filter((s) => Boolean(s.audioBase64)).length,
        totalCount: restoredSegments.length,
        expiresAtMs: recoverableBackup.expiresAtMs,
        syncing: false,
      });
      setRecoverableBackup(null);

      setStatusMessage({
        type: 'success',
        text: restoredFile
          ? `Restored "${restoredTitle}" with ${restoredSegments.filter((s) => Boolean(s.audioBase64)).length}/${restoredSegments.length} dubbed segments! Click "Dub All Segments" to finish or export now.`
          : `Restored ${restoredSegments.length} timeline & audio segments from Firebase backup! Re-upload "${restoredTitle}" if you want to render full video.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Could not restore dubbing backup.',
      });
    } finally {
      setIsRestoringBackup(false);
    }
  };

  // Keep video original volume and dubbed audio volume synchronized
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, originalAudioVol / 100));
    }
  }, [originalAudioVol, videoUrl]);

  useEffect(() => {
    if (dubAudioRef.current) {
      dubAudioRef.current.volume = Math.max(0, Math.min(1, dubbedAudioVol / 100));
    }
  }, [dubbedAudioVol, masterDubUrl]);

  // Rebuild timeline master audio whenever dubbed clips, autoFitTiming, or DSP effects change
  const rebuildMasterTimelineAudio = async (
    nextSegments: DubTimelineSegment[],
    fitTiming = autoFitTiming,
    overrideMasterPost?: PostProcessingConfig,
    overrideDurationSec?: number
  ) => {
    const seq = ++rebuildSeqRef.current;
    const dubbedClips = nextSegments.filter((s) => Boolean(s.audioBase64));
    if (dubbedClips.length === 0) {
      if (masterDubUrlRef.current) revokeBlobUrlSafely(masterDubUrlRef.current, 15000);
      setMasterDubUrl(null);
      setMasterDubBase64(null);
      setReadyAudioDownload(null);
      setReadyVideoDownload(null);
      return;
    }

    const masterPost: PostProcessingConfig = overrideMasterPost ?? {
      roomAmbience,
      audioDynamics,
      pitchSemitones,
    };

    const targetTimelineSec =
      (overrideDurationSec && overrideDurationSec > 0 ? overrideDurationSec : 0) ||
      videoDurationRef.current ||
      Math.max(...dubbedClips.map((c) => c.endSec));

    const res = await buildTimelineDubbedAudio(
      dubbedClips.map((s) => {
        const segPreset =
          s.effectPreset && s.effectPreset !== 'master'
            ? VOICE_EFFECT_PRESETS[s.effectPreset]
            : null;
        return {
          id: s.id,
          startSec: s.startSec,
          endSec: s.endSec,
          audioBase64: s.audioBase64!,
          roomAmbience: segPreset ? segPreset.roomAmbience : masterPost.roomAmbience,
          audioDynamics: segPreset ? segPreset.audioDynamics : masterPost.audioDynamics,
          pitchSemitones: segPreset ? segPreset.pitchSemitones : masterPost.pitchSemitones,
        };
      }),
      targetTimelineSec,
      fitTiming,
      masterPost
    );

    if (seq !== rebuildSeqRef.current) {
      revokeBlobUrlSafely(res.blobUrl, 5000);
      return;
    }

    if (masterDubUrlRef.current) revokeBlobUrlSafely(masterDubUrlRef.current, 15000);
    setMasterDubUrl(res.blobUrl);
    setMasterDubBase64(res.wavBase64);
    if (res.segmentTimings && Object.keys(res.segmentTimings).length > 0) {
      const updatedTimings = segmentsRef.current.map((seg) => {
        const timing = res.segmentTimings[seg.id];
        if (!timing) return seg;
        return {
          ...seg,
          appliedSpeed: timing.appliedSpeed,
          fittedDurationSec: timing.fittedDurationSec,
        };
      });
      segmentsRef.current = updatedTimings;
      setSegments(updatedTimings);
    }
    setReadyAudioDownload(null);
    setReadyVideoDownload(null);
  };

  useEffect(() => {
    const hasDubbed = segments.some((s) => Boolean(s.audioBase64));
    if (!hasDubbed) return;
    const t = window.setTimeout(() => {
      void rebuildMasterTimelineAudio(segmentsRef.current, autoFitTiming, {
        roomAmbience,
        audioDynamics,
        pitchSemitones,
      });
    }, 450);
    return () => window.clearTimeout(t);
  }, [roomAmbience, audioDynamics, pitchSemitones]);

  const persistInitialVideoUploadBackup = async (file: File, durationSec: number, sessionId: string) => {
    const meta = ensureSessionMeta();
    await saveLocalVideoDubBlob(sessionId, file, meta.expiresAtMs);
    await saveLocalVideoDubSession({
      id: sessionId,
      videoTitle: file.name || 'YouTube Video',
      videoSizeBytes: file.size || 0,
      videoMimeType: file.type || 'video/mp4',
      videoDurationSec: durationSec,
      targetLanguage: effectiveTargetLanguage,
      dubTone,
      selectedVoiceId,
      modelMode: dubModelMode,
      segments: [],
      status: 'analyzing',
      expiresAt: meta.expiresAt,
      expiresAtMs: meta.expiresAtMs,
      createdAt: meta.createdAt,
      updatedAt: new Date().toISOString(),
    });

    if (!userId) return false;
    try {
      await syncVideoDubSessionToFirestore({
        sessionId,
        userId,
        videoTitle: file.name || 'YouTube Video',
        videoSizeBytes: file.size || 0,
        videoDurationSec: durationSec,
        targetLanguage: effectiveTargetLanguage,
        dubTone,
        selectedVoiceId,
        modelMode: dubModelMode,
        segments: [],
        segmentIndicesToSync: [],
        previousTotalSegments: 0,
        status: 'analyzing',
        createdAt: meta.createdAt,
        expiresAt: meta.expiresAt,
        expiresAtMs: meta.expiresAtMs,
      });
      setCloudBackupState({
        sessionId,
        syncedCount: 0,
        totalCount: 0,
        expiresAtMs: meta.expiresAtMs,
        syncing: false,
      });
      return true;
    } catch {
      return false;
    }
  };

  const handleSelectVideoFile = (file: File | null, knownDurationSec = 0, silentVoiceNotice = false) => {
    if (!file) return;
    if (!file.type.startsWith('video/') && !file.type.startsWith('audio/')) {
      setStatusMessage({
        type: 'error',
        text: 'Please upload a valid video (MP4, WebM, MOV) or voice/audio file (MP3, WAV, M4A).',
      });
      return;
    }

    unlockAnnouncementAudio();
    if (videoUrlRef.current) revokeBlobUrlSafely(videoUrlRef.current, 15000);
    if (masterDubUrlRef.current) revokeBlobUrlSafely(masterDubUrlRef.current, 15000);
    if (readyAudioDownloadUrlRef.current) revokeBlobUrlSafely(readyAudioDownloadUrlRef.current, 15000);
    if (readyVideoDownloadUrlRef.current) revokeBlobUrlSafely(readyVideoDownloadUrlRef.current, 15000);

    const nextDur = knownDurationSec > 0 ? Number(knownDurationSec.toFixed(2)) : 0;
    const newSessionId = `dub_${Date.now()}`;
    videoDurationRef.current = nextDur;
    analyzedUntilSecRef.current = 0;
    setAnalyzedUntilSec(0);
    setVideoFile(file);
    setVideoUrl(URL.createObjectURL(file));
    setVideoDuration(nextDur);
    setCurrentTime(0);
    setIsPlaying(false);
    setSegments([]);
    segmentsRef.current = [];
    setDetectedSourceLang(null);
    setDetectedVideoStyle(null);
    setDetectedStyleReason('');
    setMasterDubUrl(null);
    setMasterDubBase64(null);
    setReadyAudioDownload(null);
    setReadyVideoDownload(null);
    dubSessionIdRef.current = newSessionId;
    dubSessionMetaRef.current = null;
    syncedSegmentMapRef.current.clear();
    prevCloudTotalSegmentsRef.current = 0;
    backupDirtyRef.current = false;
    setCloudBackupState(null);
    setStatusMessage({
      type: 'info',
      text: `Loaded "${file.name}". ${userId ? 'Syncing session with Firebase — ' : ''}Click "Analyze & Build Timeline" to start.`,
    });

    void (async () => {
      const cloudOk = await persistInitialVideoUploadBackup(file, nextDur, newSessionId);
      if (!silentVoiceNotice) {
        if (cloudOk) {
          void speakDubbingNoticeOnce(
            'upload_ready_cloud',
            'आपका वीडियो अपलोड हो गया है और फायरबेस पर सुरक्षित सेव कर दिया गया है। अब टाइमलाइन बनाकर वीडियो डबिंग शुरू करें।',
            newSessionId
          );
        } else {
          void speakDubbingNoticeOnce(
            'upload_ready_local',
            'आपका वीडियो अपलोड हो गया है। अब टाइमलाइन बनाकर वीडियो डबिंग शुरू करें।',
            newSessionId
          );
        }
      }
    })();
  };

  const handleStartMicRecording = async () => {
    if (isRecordingMic) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusMessage({
        type: 'error',
        text: 'Microphone recording is unavailable in this browser.',
      });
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
      setRecordingSeconds(0);
      setIsRecordingMic(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (recTimerRef.current !== null) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        setIsRecordingMic(false);

        const elapsedSec = Math.max(0.5, (Date.now() - recStartMsRef.current) / 1000);
        const blobType = recorder.mimeType || 'audio/webm';
        const audioBlob = new Blob(recChunksRef.current, { type: blobType });
        if (audioBlob.size < 256) {
          setStatusMessage({ type: 'error', text: 'Recorded voice clip was empty. Please try again.' });
          return;
        }
        const ext = blobType.includes('mp4') ? 'm4a' : 'webm';
        const recordedFile = new File([audioBlob], `youtube-voice-${Date.now()}.${ext}`, {
          type: blobType.split(';')[0] || 'audio/webm',
        });
        handleSelectVideoFile(recordedFile, elapsedSec);
      };

      recorder.start(250);
      recTimerRef.current = window.setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - recStartMsRef.current) / 1000));
      }, 250);

      setStatusMessage({
        type: 'info',
        text: 'Recording your YouTube voiceover... Click "Stop Recording" when finished.',
      });
    } catch (err: any) {
      setIsRecordingMic(false);
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Microphone access denied or unavailable.',
      });
    }
  };

  const handleStopMicRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  // Analyze video/audio in 4-minute windows with window-by-window checkpointing for zero-token-waste resume
  const analyzeMediaInWindows = async (
    file: File,
    knownDurationSec: number,
    onProgress?: (msg: string) => void,
    resumeOptions?: {
      resumeFromSec?: number;
      existingSegments?: DubTimelineSegment[];
      existingSourceLang?: string | null;
      onWindowSegments?: (
        accumulated: DubTimelineSegment[],
        analyzedEndSec: number,
        detectedSourceLang: string
      ) => void;
    }
  ): Promise<{
    totalDurationSec: number;
    detectedSourceLanguage: string;
    detectedVideoStyle: string;
    detectedStyleReason: string;
    modelUsed: string;
    segments: DubTimelineSegment[];
    analyzedUntilSec: number;
  }> => {
    let totalDurationSec = knownDurationSec;
    let windows: Array<{
      startOffsetSec: number;
      durationSec: number;
      audioBase64: string;
      mimeType: string;
    }> = [];

    try {
      let analysisMediaSource: File | Blob = file;
      if (preCleanSourceAudio && file.size <= 160 * 1024 * 1024) {
        onProgress?.('3-Mode Voice Cleaner: Filtering background noise before timeline analysis...');
        try {
          const preCleaned = await cleanAndSoftenAudioSource(file, {
            engineMode: 'auto',
            rnnoiseStrength: 0.88,
            deHumAndRumble: true,
            vadGateStrength: 0.48,
            softenerPreset: 'none',
            outputFormat: 'mp3',
            includeOriginalBlob: false,
          });
          if (preCleaned.cleanedBlobUrl) revokeBlobUrlSafely(preCleaned.cleanedBlobUrl, 0);
          const cleanBytes = base64ToUint8Array(preCleaned.cleanedBase64);
          analysisMediaSource = new File([cleanBytes], 'cleaned-source.mp3', {
            type: preCleaned.cleanedMimeType || 'audio/mpeg',
          });
        } catch {
          analysisMediaSource = file;
        }
      }

      const extracted = await extractVideoAudioWindowsForAnalysis(analysisMediaSource as File, 240);
      windows = extracted.windows;
      if (extracted.totalDurationSec > 0) {
        totalDurationSec = extracted.totalDurationSec;
      }
    } catch (extractErr: any) {
      const errMsg = String(extractErr?.message || '');
      if (
        errMsg.includes('400 MB') ||
        errMsg.includes('650 MB') ||
        errMsg.includes('25 minutes') ||
        errMsg.includes('insufficient')
      ) {
        throw extractErr;
      }
      if (file.size > 14 * 1024 * 1024) {
        throw new Error(
          'This video format could not be decoded locally and exceeds 14 MB. Please use MP4 (H.264/AAC) or WebM.'
        );
      }
      const fallbackBase64 = await fileToBase64(file);
      windows = [
        {
          startOffsetSec: 0,
          durationSec: totalDurationSec || 0,
          audioBase64: fallbackBase64,
          mimeType: file.type || 'video/mp4',
        },
      ];
    }

    const mergedSegments: DubTimelineSegment[] = [...(resumeOptions?.existingSegments || [])];
    let detectedSourceLanguage = resumeOptions?.existingSourceLang || '';
    let resolvedDetectedStyle = dubVideoStyle === 'auto' ? detectedVideoStyle || '' : dubVideoStyle;
    let resolvedStyleReason = detectedStyleReason || '';
    let modelUsed = dubModelMode;
    let lastEndSec =
      mergedSegments.length > 0 ? Math.max(...mergedSegments.map((s) => s.endSec)) : 0;
    let finalAnalyzedUntil = resumeOptions?.resumeFromSec || 0;

    for (let wIdx = 0; wIdx < windows.length; wIdx++) {
      const win = windows[wIdx];
      const winEndSec = Number((win.startOffsetSec + win.durationSec).toFixed(2));
      if (resumeOptions?.resumeFromSec && winEndSec <= resumeOptions.resumeFromSec - 0.5) {
        win.audioBase64 = '';
        continue;
      }

      onProgress?.(
        windows.length > 1
          ? `Analyzing chunk ${wIdx + 1}/${windows.length} (${formatTimestamp(win.startOffsetSec)} – ${formatTimestamp(
              winEndSec
            )})...`
          : 'Analyzing video style, human tone & second-by-second word timeline...'
      );

      const res = await fetch('/api/video-dub/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mediaBase64: win.audioBase64,
          mediaMimeType: win.mimeType,
          targetLanguage: effectiveTargetLanguage,
          tone: dubTone,
          videoStyle: dubVideoStyle,
          includeExpressions: dubNaturalExpressions,
          videoDurationSec: win.durationSec,
          modelMode: dubModelMode,
        }),
      });
      // Release large window base64 string immediately after request finishes sending
      win.audioBase64 = '';

      const data = await parseApiJsonResponse(res);
      if (!res.ok) {
        throw new Error(data.error || `Timeline analysis failed on chunk ${wIdx + 1}.`);
      }

      if (!detectedSourceLanguage && data.detectedSourceLanguage) {
        detectedSourceLanguage = data.detectedSourceLanguage;
      }
      if (!resolvedDetectedStyle && data.detectedVideoStyle) {
        resolvedDetectedStyle = data.detectedVideoStyle;
      }
      if (!resolvedStyleReason && data.detectedStyleReason) {
        resolvedStyleReason = data.detectedStyleReason;
      }
      if (data.modelUsed) {
        modelUsed = data.modelUsed;
      }

      const rawSegs: DubTimelineSegment[] = Array.isArray(data.segments) ? data.segments : [];
      const maxCap = totalDurationSec > 0 ? totalDurationSec : winEndSec + 60;

      for (let sIdx = 0; sIdx < rawSegs.length; sIdx++) {
        const seg = rawSegs[sIdx];
        const shiftedStart = Number((win.startOffsetSec + (Number(seg.startSec) || 0)).toFixed(2));
        const shiftedEnd = Number((win.startOffsetSec + (Number(seg.endSec) || 0)).toFixed(2));
        const safeStart = Math.max(lastEndSec, Math.min(maxCap - 0.3, shiftedStart));
        const safeEnd = Math.max(safeStart + 0.4, Math.min(maxCap, shiftedEnd));
        lastEndSec = Number(safeEnd.toFixed(2));

        mergedSegments.push({
          ...seg,
          id: `seg_${Date.now()}_${wIdx}_${sIdx}`,
          startSec: Number(safeStart.toFixed(2)),
          endSec: lastEndSec,
          isTranslated: effectiveTargetLanguage !== 'Original (Natural Re-Voice)',
          translatedTargetLang: effectiveTargetLanguage,
        });
      }

      finalAnalyzedUntil = Math.max(finalAnalyzedUntil, winEndSec);
      const sortedSnapshot = [...mergedSegments].sort((a, b) => a.startSec - b.startSec);
      resumeOptions?.onWindowSegments?.(
        sortedSnapshot,
        finalAnalyzedUntil,
        detectedSourceLanguage || 'Detected Audio'
      );

      if (wIdx < windows.length - 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    return {
      totalDurationSec,
      detectedSourceLanguage: detectedSourceLanguage || 'Detected Audio',
      detectedVideoStyle: resolvedDetectedStyle || 'youtube_video',
      detectedStyleReason: resolvedStyleReason,
      modelUsed,
      segments: [...mergedSegments].sort((a, b) => a.startSec - b.startSec),
      analyzedUntilSec: Math.max(finalAnalyzedUntil, totalDurationSec || 0),
    };
  };

  // Direct 1-click 3-Mode Voice Clean + Silk Soft (keeps original speaker's voice with 0% noise)
  const handleCleanOriginalVoiceOnly = async () => {
    if (!videoFile || isCleaningOriginalVoice || isAnalyzing || isBatchDubbing) return;
    try {
      setIsCleaningOriginalVoice(true);
      setStatusMessage({
        type: 'info',
        text: 'Running 3-Mode Voice Cleaner (RNNoise AI + De-Hum + Silk Soft Human Filter) on uploaded track...',
      });
      const cleaned = await cleanAndSoftenAudioSource(videoFile, {
        engineMode: 'auto',
        rnnoiseStrength: 0.88,
        deHumAndRumble: true,
        vadGateStrength: 0.56,
        softenerPreset: 'silk-soft',
        outputFormat: 'auto',
        includeOriginalBlob: false,
        onProgress: (pct, label) => {
          setStatusMessage({ type: 'info', text: `${label} (${pct}%)` });
        },
      });

      if (masterDubUrlRef.current) revokeBlobUrlSafely(masterDubUrlRef.current, 15000);

      setAudioDynamics('silk-soft');
      setRoomAmbience('none');
      setOriginalAudioVol(0);
      setDubbedAudioVol(100);
      setMasterDubBase64(cleaned.cleanedBase64);
      setMasterDubUrl(cleaned.cleanedBlobUrl);
      setReadyAudioDownload(null);
      setReadyVideoDownload(null);

      const engineTag =
        cleaned.methodUsed === 'lite-web-audio' ? 'Low-RAM Lite DSP' : 'RNNoise AI + Silk Soft';
      setStatusMessage({
        type: 'success',
        text: `Original voice cleaned & softened (${engineTag}, -${cleaned.noiseFloorReductionDb.toFixed(
          1
        )} dB background noise removed)! Preview synced audio or export clean Video/MP3 below.`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Could not clean original voice track.',
      });
    } finally {
      setIsCleaningOriginalVoice(false);
    }
  };

  // Extract spoken timeline & localize into target language (resumes strictly from last analyzed chunk if interrupted)
  const handleAnalyzeVideo = async () => {
    if (!videoFile) {
      setStatusMessage({ type: 'error', text: 'Please upload a video file first.' });
      return;
    }

    const isResuming =
      analyzedUntilSecRef.current > 0 &&
      segmentsRef.current.length > 0 &&
      (videoDurationRef.current <= 0 || analyzedUntilSecRef.current < videoDurationRef.current - 1);

    try {
      setIsAnalyzing(true);
      setStatusMessage({
        type: 'info',
        text: isResuming
          ? `Resuming timeline analysis from ${formatTimestamp(analyzedUntilSecRef.current)} (saving completed tokens)...`
          : 'Preparing chunked audio analysis for accurate second-by-second timeline...',
      });

      const result = await analyzeMediaInWindows(
        videoFile,
        videoDuration,
        (msg) => {
          setStatusMessage({ type: 'info', text: msg });
        },
        {
          resumeFromSec: isResuming ? analyzedUntilSecRef.current : 0,
          existingSegments: isResuming ? segmentsRef.current : [],
          existingSourceLang: isResuming ? detectedSourceLang : null,
          onWindowSegments: (accSegs, analyzedEndSec, srcLang) => {
            analyzedUntilSecRef.current = analyzedEndSec;
            setAnalyzedUntilSec(analyzedEndSec);
            segmentsRef.current = accSegs;
            setSegments(accSegs);
            if (srcLang) setDetectedSourceLang(srcLang);
            void persistDubBackup(accSegs, 'analyzing');
          },
        }
      );

      if (!videoDurationRef.current && result.totalDurationSec > 0) {
        videoDurationRef.current = result.totalDurationSec;
        setVideoDuration(result.totalDurationSec);
      }

      analyzedUntilSecRef.current = result.analyzedUntilSec;
      setAnalyzedUntilSec(result.analyzedUntilSec);
      setSegments(result.segments);
      segmentsRef.current = result.segments;
      setDetectedSourceLang(result.detectedSourceLanguage);
      if (result.detectedVideoStyle) {
        setDetectedVideoStyle(result.detectedVideoStyle);
        setDetectedStyleReason(result.detectedStyleReason || '');
        if (dubVideoStyle === 'auto') {
          applyDubVideoStyleCalibration(result.detectedVideoStyle);
        }
      }
      if (masterDubUrlRef.current) revokeBlobUrlSafely(masterDubUrlRef.current, 15000);
      setMasterDubUrl(null);
      setMasterDubBase64(null);
      setReadyAudioDownload(null);
      setReadyVideoDownload(null);

      // Reuse upload session ID (unless cleared) and sync analyzed timeline segments cleanly
      if (!dubSessionIdRef.current || cleanedSessionsRef.current.has(dubSessionIdRef.current)) {
        dubSessionIdRef.current = `dub_${Date.now()}`;
        dubSessionMetaRef.current = null;
      }
      syncedSegmentMapRef.current.clear();
      prevCloudTotalSegmentsRef.current = 0;
      backupDirtyRef.current = false;
      setRecoverableBackup(null);
      if (result.segments.length > 0) {
        void persistDubBackup(result.segments, 'analyzing', true);
      }

      const matchedStyleLabel =
        DUB_VIDEO_STYLES.find((s) => s.id === result.detectedVideoStyle)?.shortLabel ||
        result.detectedVideoStyle;

      setStatusMessage({
        type: 'success',
        text:
          result.segments.length > 0
            ? `Mapped ${result.segments.length} synced segments (${result.detectedSourceLanguage} · Style: ${matchedStyleLabel} · ${result.modelUsed}). Auto-calibrated voice & effects for 24h! Click "Dub All Segments".`
            : 'No spoken dialogue detected. You can add manual timeline segments below.',
      });
    } catch (err: any) {
      if (segmentsRef.current.length > 0) {
        void persistDubBackup(segmentsRef.current, 'analyzing');
      }
      setStatusMessage({
        type: 'error',
        text:
          segmentsRef.current.length > 0
            ? `${err?.message || 'Timeline analysis paused.'} ${segmentsRef.current.length} segments saved safely — click "Resume Analysis" to continue without losing tokens.`
            : err?.message || 'Failed to analyze uploaded media.',
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Strict 1-to-1 translation across every timeline segment batched client-side (25/batch) with instant resume on quota limits
  const handleTranslateTimelineSegments = async () => {
    if (segments.length === 0) return;

    const allSegs = segmentsRef.current;
    const untranslated = allSegs.filter(
      (s) => !(s.isTranslated && s.translatedTargetLang === effectiveTargetLanguage)
    );
    if (untranslated.length === 0) {
      setStatusMessage({
        type: 'success',
        text: `All ${allSegs.length} segments are already translated to ${effectiveTargetLanguage}. Click "Dub All Segments" to synthesize voice!`,
      });
      return;
    }

    try {
      setIsTranslatingTimeline(true);
      const batchSize = 25;

      for (let i = 0; i < untranslated.length; i += batchSize) {
        const slice = untranslated.slice(i, i + batchSize);
        setStatusMessage({
          type: 'info',
          text: `Translating remaining segments ${i + 1}–${Math.min(i + batchSize, untranslated.length)} of ${untranslated.length} into ${effectiveTargetLanguage}...`,
        });

        const res = await fetch('/api/video-dub/translate-segments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            segments: slice.map((s) => ({
              id: s.id,
              startSec: s.startSec,
              endSec: s.endSec,
              text: s.originalText || s.dubbedText,
            })),
            targetLanguage: effectiveTargetLanguage,
            tone: dubTone,
            videoStyle: effectiveDubStyleKey,
            includeExpressions: dubNaturalExpressions,
            modelMode: dubModelMode,
          }),
        });

        const data = await parseApiJsonResponse(res);
        if (!res.ok) {
          throw new Error(data.error || 'Timeline translation failed.');
        }

        const batchMap = new Map<string, { text: string; emotionStyle?: string }>();
        for (const item of Array.isArray(data.translations) ? data.translations : []) {
          if (item?.id && typeof item.translatedText === 'string') {
            batchMap.set(String(item.id), {
              text: item.translatedText,
              emotionStyle: typeof item.emotionStyle === 'string' ? item.emotionStyle : undefined,
            });
          }
        }

        // Persist this completed batch immediately so partial progress survives token/network limits
        const updatedAfterBatch = segmentsRef.current.map((seg) => {
          const hit = batchMap.get(seg.id);
          if (!hit) return seg;
          return {
            ...seg,
            dubbedText: hit.text,
            emotionStyle: hit.emotionStyle || seg.emotionStyle,
            isTranslated: true,
            translatedTargetLang: effectiveTargetLanguage,
            audioBase64: undefined,
            audioDurationSec: undefined,
            appliedSpeed: undefined,
            fittedDurationSec: undefined,
          };
        });
        segmentsRef.current = updatedAfterBatch;
        setSegments(updatedAfterBatch);
        void persistDubBackup(updatedAfterBatch, 'analyzing');

        if (i + batchSize < untranslated.length) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      if (masterDubUrlRef.current) revokeBlobUrlSafely(masterDubUrlRef.current, 15000);
      setMasterDubUrl(null);
      setMasterDubBase64(null);

      setStatusMessage({
        type: 'success',
        text: `Translated all ${segmentsRef.current.length} segments to ${effectiveTargetLanguage} matched to ${
          DUB_VIDEO_STYLES.find((s) => s.id === effectiveDubStyleKey)?.shortLabel || 'Video Style'
        } word timing! Click "Dub All Segments" to generate synced voice.`,
      });
    } catch (err: any) {
      const doneCount = segmentsRef.current.filter(
        (s) => s.isTranslated && s.translatedTargetLang === effectiveTargetLanguage
      ).length;
      setStatusMessage({
        type: 'error',
        text:
          doneCount > 0
            ? `${err?.message || 'Timeline translation paused.'} ${doneCount}/${segmentsRef.current.length} already saved — click "Translate Timeline" to resume from where it stopped.`
            : err?.message || 'Failed to translate timeline segments.',
      });
    } finally {
      setIsTranslatingTimeline(false);
    }
  };

  // Resolve voice settings for a specific segment (segment override or master default)
  const getVoicePayload = (overrideVoiceId?: string) => {
    const targetVoiceId = overrideVoiceId || selectedVoiceId;
    const customClone = clonedVoices.find((c) => c.id === targetVoiceId);
    if (customClone) {
      return {
        voiceName: customClone.baseVoice || 'Puck',
        personaPrompt: customClone.personaPrompt || '',
        pitch: parseFloat(customClone.targetPitch || '0') || 0,
        speed: parseFloat(customClone.recommendedSpeed || '1.0') || 1.0,
      };
    }
    return {
      voiceName: targetVoiceId || 'Puck',
      personaPrompt: '',
      pitch: 0,
      speed: 1.0,
    };
  };

  // Synthesize timing-locked human voice for a single segment
  const synthesizeSegment = async (
    seg: DubTimelineSegment,
    overrideStyleKey?: string
  ): Promise<DubTimelineSegment> => {
    const resolvedStyleKey = overrideStyleKey || effectiveDubStyleKey;
    const activeStyleOpt = DUB_VIDEO_STYLES.find((s) => s.id === resolvedStyleKey);
    const isCustomSelected = clonedVoices.some((c) => c.id === selectedVoiceId);
    const effectiveSegVoiceOverride =
      seg.voiceId ||
      (overrideStyleKey && dubVideoStyle === 'auto' && !isCustomSelected && activeStyleOpt?.recommendedVoiceId
        ? activeStyleOpt.recommendedVoiceId
        : undefined);
    const voiceCfg = getVoicePayload(effectiveSegVoiceOverride);
    const slotDurationSec = Math.max(0.4, Number((seg.endSec - seg.startSec).toFixed(2)));
    const segPresetHint =
      seg.effectPreset && seg.effectPreset !== 'master'
        ? VOICE_EFFECT_PRESETS[seg.effectPreset].hint
        : '';

    const autoChar = detectAutoCharacterForScript(
      seg.dubbedText,
      `${effectiveTargetLanguage} ${activeStyleOpt?.toneLabel || dubTone}`
    );

    let data: any = null;
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: seg.dubbedText,
            voiceName: voiceCfg.voiceName,
            personaPrompt: voiceCfg.personaPrompt,
            characterPrompt: !voiceCfg.personaPrompt ? autoChar.directorPrompt : '',
            style: `${activeStyleOpt?.toneLabel || dubTone}. ${seg.emotionStyle}. ${segPresetHint}`.trim(),
            pitch: voiceCfg.pitch,
            speed: voiceCfg.speed,
            targetDurationSec: slotDurationSec,
            videoStyle: resolvedStyleKey,
            naturalExpressions: dubNaturalExpressions,
            ttsModel: dubModelMode === 'eco' ? 'gemini-3.8-flash-lite-tts' : 'auto',
          }),
        });
        const parsed = await parseApiJsonResponse(res);
        if (!res.ok) {
          const msg = parsed?.error || `Failed to dub segment at ${formatTimestamp(seg.startSec)}`;
          const isRetryable = res.status >= 500 || res.status === 429;
          if (attempt === 0 && isRetryable) {
            await new Promise((r) => setTimeout(r, 700));
            continue;
          }
          throw new Error(msg);
        }
        data = parsed;
        lastError = null;
        break;
      } catch (err: any) {
        lastError = err instanceof Error ? err : new Error(String(err || 'Synthesis failed'));
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
      }
    }

    if (lastError || !data?.audioData) {
      throw lastError || new Error(`Failed to dub segment at ${formatTimestamp(seg.startSec)}`);
    }

    const audioDurationSec = await getBase64AudioDuration(data.audioData);
    // Compress segment clip to lightweight MP3 immediately so long videos & 50-video batches stay tiny in RAM/IDB/Firebase
    let compactAudio = data.audioData;
    try {
      const compressed = await compressBase64AudioForFirestore(data.audioData, 640_000);
      if (compressed.audioData) {
        compactAudio = compressed.audioData;
      }
    } catch {
      compactAudio = data.audioData;
    }

    return {
      ...seg,
      audioBase64: compactAudio,
      audioDurationSec,
      isDubbing: false,
    };
  };

  const handleDubSingleSegment = async (segId: string) => {
    const target = segmentsRef.current.find((s) => s.id === segId);
    if (!target || !target.dubbedText.trim()) return;

    const markBusy = segmentsRef.current.map((s) => (s.id === segId ? { ...s, isDubbing: true } : s));
    segmentsRef.current = markBusy;
    setSegments(markBusy);
    setStatusMessage(null);

    try {
      const updated = await synthesizeSegment(target);
      const nextList = segmentsRef.current.map((s) =>
        s.id === segId
          ? {
              ...s,
              audioBase64: updated.audioBase64,
              audioDurationSec: updated.audioDurationSec,
              isDubbing: false,
            }
          : s
      );
      segmentsRef.current = nextList;
      setSegments(nextList);
      void persistDubBackup(nextList);
      await rebuildMasterTimelineAudio(nextList);
      setStatusMessage({
        type: 'success',
        text: `Dubbed segment ${formatTimestamp(updated.startSec)} – ${formatTimestamp(updated.endSec)} synced & backed up.`,
      });
    } catch (err: any) {
      const nextErr = segmentsRef.current.map((s) => (s.id === segId ? { ...s, isDubbing: false } : s));
      segmentsRef.current = nextErr;
      setSegments(nextErr);
      setStatusMessage({ type: 'error', text: err?.message || 'Segment dubbing failed.' });
    }
  };

  const handleDubAllSegments = async () => {
    const activeSegments = segmentsRef.current.filter((s) => s.dubbedText.trim().length > 0);
    if (activeSegments.length === 0) {
      setStatusMessage({ type: 'error', text: 'No dubbed script lines available to synthesize.' });
      return;
    }

    const remainingSegments = activeSegments.filter((s) => !s.audioBase64);
    if (remainingSegments.length === 0) {
      await rebuildMasterTimelineAudio(segmentsRef.current);
      setStatusMessage({
        type: 'success',
        text: `All ${activeSegments.length} segments are already dubbed and synced!`,
      });
      return;
    }

    unlockAnnouncementAudio();
    cancelDubbingRef.current = false;
    setIsBatchDubbing(true);
    setBatchProgress({ current: activeSegments.length - remainingSegments.length, total: activeSegments.length });
    setStatusMessage({
      type: 'info',
      text: userId
        ? 'Syncing timeline to Firebase & starting video dubbing... Please stay on this website (you can work in other tabs while dubbing continues).'
        : 'Starting video dubbing... Please stay on this website until dubbing finishes.',
    });

    try {
      // Upload/sync current timeline to Firebase first, then announce once by voice
      await persistDubBackup(segmentsRef.current, 'dubbing', true);
      void speakDubbingNoticeOnce(
        'dubbing_started_firebase',
        userId
          ? 'आपका वीडियो फायरबेस पर पूरी तरह अपलोड होकर सिंक हो चुका है और अब वीडियो डबिंग शुरू हो गई है। जब तक वीडियो डब हो रहा है, कृपया आप यहीं पर रुकें। आप चाहें तो इसी वेबसाइट के दूसरे सेक्शन में काम कर सकते हैं, बैकग्राउंड में डबिंग होती रहेगी।'
          : 'वीडियो डबिंग शुरू हो गई है। जब तक वीडियो डब हो रहा है, कृपया आप यहीं इसी वेबसाइट पर रुकें। आप चाहें तो दूसरे टैब में काम कर सकते हैं।'
      );

      let doneCount = activeSegments.length - remainingSegments.length;
      for (let i = 0; i < remainingSegments.length; i++) {
        if (cancelDubbingRef.current) {
          break;
        }
        const segId = remainingSegments[i].id;
        const liveSeg = segmentsRef.current.find((item) => item.id === segId);
        if (!liveSeg || !liveSeg.dubbedText.trim()) {
          continue;
        }
        doneCount++;
        setBatchProgress({ current: doneCount, total: activeSegments.length });

        const busyList = segmentsRef.current.map((item) =>
          item.id === segId ? { ...item, isDubbing: true } : item
        );
        segmentsRef.current = busyList;
        setSegments(busyList);

        const dubbedSeg = await synthesizeSegment(liveSeg);
        const mergedList = segmentsRef.current.map((item) =>
          item.id === segId
            ? {
                ...item,
                audioBase64: dubbedSeg.audioBase64,
                audioDurationSec: dubbedSeg.audioDurationSec,
                isDubbing: false,
              }
            : item
        );
        segmentsRef.current = mergedList;
        setSegments(mergedList);

        // Save every completed segment locally right away, and sync incrementally to Firebase every 2 segments
        void saveLocalDubCheckpoint(mergedList, 'dubbing');
        backupDirtyRef.current = true;
        if ((i + 1) % 2 === 0 || i === remainingSegments.length - 1) {
          void persistDubBackup(mergedList);
        }

        // Quota-safe pacing in Eco mode to avoid RPM bursts on long or 50-video batches
        if (dubModelMode === 'eco' && i < remainingSegments.length - 1 && !cancelDubbingRef.current) {
          await new Promise((r) => setTimeout(r, 320));
        }
      }

      const finalList = segmentsRef.current;
      if (finalList.some((s) => Boolean(s.audioBase64))) {
        await rebuildMasterTimelineAudio(finalList);
      }

      if (cancelDubbingRef.current) {
        void persistDubBackup(finalList, 'dubbing');
        setStatusMessage({
          type: 'info',
          text: 'Dubbing paused! Completed segments are safely backed up — click "Dub All Segments" anytime to resume.',
        });
      } else {
        void persistDubBackup(finalList, 'ready');
        void speakDubbingNoticeOnce(
          'dubbing_completed',
          'बधाई हो! आपका वीडियो पूरी तरह डब हो चुका है और अब डाउनलोड के लिए तैयार है।'
        );
        setStatusMessage({
          type: 'success',
          text: `All ${activeSegments.length} dubbed voice segments are ready and backed up for 24h! Click "Download Dubbed Video" when ready.`,
        });
      }
    } catch (err: any) {
      const resetList = segmentsRef.current.map((s) => ({ ...s, isDubbing: false }));
      segmentsRef.current = resetList;
      setSegments(resetList);
      void persistDubBackup(resetList, 'dubbing');
      if (resetList.some((s) => Boolean(s.audioBase64))) {
        await rebuildMasterTimelineAudio(resetList).catch(() => {});
      }
      setStatusMessage({
        type: 'error',
        text: `${err?.message || 'Batch dubbing paused.'} Completed segments were saved safely — click "Dub All Segments" to resume.`,
      });
    } finally {
      setIsBatchDubbing(false);
      setBatchProgress(null);
    }
  };

  // Add up to 50 videos/audios into the quota-safe Batch Queue
  const handleAddFilesToBatchQueue = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const validFiles = Array.from(fileList).filter(
      (f) => f.type.startsWith('video/') || f.type.startsWith('audio/')
    );
    if (validFiles.length === 0) return;

    const remainingSlots = Math.max(0, 50 - batchQueue.length);
    const toAdd = validFiles.slice(0, remainingSlots);
    const newItems: BatchVideoItem[] = toAdd.map((file, idx) => ({
      id: `batch_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      status: 'pending',
    }));

    setBatchQueue((prev) => [...prev, ...newItems]);
    if (!videoFile && toAdd[0]) {
      handleSelectVideoFile(toAdd[0], 0, true);
    }
    setStatusMessage({
      type: 'info',
      text: `Added ${toAdd.length} file(s) to the 50-Video Batch Queue (${batchQueue.length + toAdd.length}/50). Using ${dubModelMode === 'eco' ? 'Eco Small-Model' : 'Pro'} mode.`,
    });
  };

  const handleLoadBatchItemIntoPlayer = async (item: BatchVideoItem) => {
    try {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (masterDubUrl) URL.revokeObjectURL(masterDubUrl);

      let resolvedBase64: string | null = item.masterDubBase64 || null;
      let nextMasterUrl: string | null = null;

      if (item.masterDubUrl) {
        const resp = await fetch(item.masterDubUrl);
        const blob = await resp.blob();
        nextMasterUrl = URL.createObjectURL(blob);
        if (!resolvedBase64) {
          const tempFile = new File([blob], 'master-dub', {
            type: item.masterMimeType || blob.type || 'audio/mpeg',
          });
          resolvedBase64 = await fileToBase64(tempFile);
        }
      } else if (resolvedBase64) {
        nextMasterUrl = base64ToBlobUrl(resolvedBase64, item.masterMimeType);
      }

      const loadedSegs = item.segments || [];
      videoDurationRef.current = item.durationSec || 0;
      setVideoFile(item.file);
      setVideoUrl(URL.createObjectURL(item.file));
      setVideoDuration(item.durationSec || 0);
      setDetectedSourceLang(item.detectedSourceLang || null);
      setSegments(loadedSegs);
      segmentsRef.current = loadedSegs;
      setMasterDubBase64(resolvedBase64);
      setMasterDubUrl(nextMasterUrl);
      setReadyAudioDownload(null);
      setReadyVideoDownload(null);
      dubSessionIdRef.current = `dub_${Date.now()}`;
      dubSessionMetaRef.current = null;
      syncedSegmentMapRef.current.clear();
      prevCloudTotalSegmentsRef.current = 0;
      backupDirtyRef.current = false;
      setCloudBackupState(null);
      setStatusMessage({
        type: 'success',
        text: `Loaded "${item.file.name}" into Synchronized Player. You can preview or click "Download Dubbed Video".`,
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Could not load batch video into player.',
      });
    }
  };

  const handleRunBatchQueue = async () => {
    const pendingItems = batchQueue.filter((item) => item.status !== 'done');
    if (pendingItems.length === 0) return;

    unlockAnnouncementAudio();
    cancelQueueRef.current = false;
    setIsProcessingQueue(true);
    setStatusMessage({
      type: 'info',
      text: `Starting Quota-Saver Batch Dubbing for ${pendingItems.length} video(s) using ${dubModelMode === 'eco' ? 'Small Lite Models' : 'Pro Models'}...`,
    });

    const batchNoticeScope = `batch_${Date.now()}`;
    let announcedBatchStart = false;

    for (const item of pendingItems) {
      if (cancelQueueRef.current) break;

      const updateItem = (patch: Partial<BatchVideoItem>) => {
        setBatchQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, ...patch } : q))
        );
      };

      try {
        let resolvedDuration = item.durationSec || 0;
        let detectedLang = item.detectedSourceLang || '';
        let itemStyleKey =
          dubVideoStyle === 'auto' ? item.detectedVideoStyle || 'youtube_video' : dubVideoStyle;
        let segs: DubTimelineSegment[] = Array.isArray(item.segments) ? [...item.segments] : [];

        const needsAnalysis =
          segs.length === 0 ||
          (typeof item.analyzedUntilSec === 'number' &&
            item.analyzedUntilSec > 0 &&
            resolvedDuration > 0 &&
            item.analyzedUntilSec < resolvedDuration - 1);

        if (needsAnalysis) {
          updateItem({
            status: 'analyzing',
            progressText:
              segs.length > 0 && item.analyzedUntilSec
                ? `Resuming timeline analysis from ${formatTimestamp(item.analyzedUntilSec)}...`
                : 'Analyzing video style & word-by-word timeline...',
            error: undefined,
          });

          const analyzed = await analyzeMediaInWindows(
            item.file,
            resolvedDuration,
            (msg) => {
              updateItem({ progressText: msg });
            },
            {
              resumeFromSec: item.analyzedUntilSec || 0,
              existingSegments: segs,
              existingSourceLang: detectedLang || null,
              onWindowSegments: (accSegs, endSec, lang) => {
                segs = accSegs;
                detectedLang = lang;
                updateItem({
                  segments: accSegs,
                  analyzedUntilSec: endSec,
                  detectedSourceLang: lang,
                });
              },
            }
          );

          resolvedDuration = analyzed.totalDurationSec || resolvedDuration;
          detectedLang = analyzed.detectedSourceLanguage;
          if (dubVideoStyle === 'auto' && analyzed.detectedVideoStyle) {
            itemStyleKey = analyzed.detectedVideoStyle;
          }
          segs = analyzed.segments;
        }

        if (segs.length === 0) {
          throw new Error('No spoken dialogue detected.');
        }

        const itemStyleOpt = DUB_VIDEO_STYLES.find((s) => s.id === itemStyleKey);
        const alreadyDubbedCount = segs.filter((s) => Boolean(s.audioBase64)).length;
        updateItem({
          status: 'dubbing',
          durationSec: resolvedDuration,
          analyzedUntilSec: resolvedDuration || item.analyzedUntilSec,
          detectedSourceLang: detectedLang || item.detectedSourceLang,
          detectedVideoStyle: itemStyleKey,
          segments: segs,
          progressText: `Dubbing (${itemStyleOpt?.shortLabel || itemStyleKey}) ${alreadyDubbedCount}/${segs.length} parts...`,
          error: undefined,
        });

        if (!announcedBatchStart) {
          announcedBatchStart = true;
          if (userId) {
            const meta = ensureSessionMeta();
            await syncVideoDubSessionToFirestore({
              sessionId: item.id,
              userId,
              videoTitle: item.file.name,
              videoSizeBytes: item.file.size,
              videoDurationSec: resolvedDuration,
              analyzedUntilSec: item.analyzedUntilSec || undefined,
              targetLanguage: effectiveTargetLanguage,
              detectedSourceLanguage: detectedLang,
              dubTone: itemStyleOpt?.toneLabel || dubTone,
              selectedVoiceId,
              modelMode: dubModelMode,
              segments: segs,
              segmentIndicesToSync: segs.map((_, idx) => idx),
              status: 'dubbing',
              createdAt: meta.createdAt,
              expiresAt: meta.expiresAt,
              expiresAtMs: meta.expiresAtMs,
            }).catch(() => {});
          }
          void speakDubbingNoticeOnce(
            'dubbing_started_firebase',
            userId
              ? 'आपका वीडियो फायरबेस पर पूरी तरह अपलोड होकर सिंक हो चुका है और अब वीडियो डबिंग शुरू हो गई है। जब तक वीडियो डब हो रहा है, कृपया आप यहीं पर रुकें। आप चाहें तो इसी वेबसाइट के दूसरे सेक्शन में काम कर सकते हैं, बैकग्राउंड में डबिंग होती रहेगी।'
              : 'वीडियो डबिंग शुरू हो गई है। जब तक वीडियो डब हो रहा है, कृपया आप यहीं इसी वेबसाइट पर रुकें। आप चाहें तो दूसरे टैब में काम कर सकते हैं।',
            batchNoticeScope
          );
        }

        const workingSegs: DubTimelineSegment[] = [...segs];
        for (let idx = 0; idx < workingSegs.length; idx++) {
          if (cancelQueueRef.current) {
            throw new Error('Batch paused by user.');
          }
          const seg = workingSegs[idx];
          if (seg.audioBase64 || !seg.dubbedText.trim()) {
            continue;
          }
          const doneNow = workingSegs.filter((s) => Boolean(s.audioBase64)).length;
          updateItem({ progressText: `Dubbing ${doneNow + 1}/${workingSegs.length} parts...` });
          const dubbed = await synthesizeSegment(seg, itemStyleKey);
          workingSegs[idx] = dubbed;
          // Persist completed segment audio on the batch item so interruptions NEVER re-spend tokens
          updateItem({
            segments: [...workingSegs],
            progressText: `Saved ${doneNow + 1}/${workingSegs.length} parts...`,
          });
          if (dubModelMode === 'eco' && idx < workingSegs.length - 1) {
            await new Promise((r) => setTimeout(r, 350));
          }
        }

        updateItem({ progressText: 'Stitching & time-syncing full timeline...' });
        const isCustomCloneActive = clonedVoices.some((c) => c.id === selectedVoiceId);
        const masterPost: PostProcessingConfig = {
          roomAmbience:
            dubVideoStyle === 'auto' && itemStyleOpt?.roomAmbience ? itemStyleOpt.roomAmbience : roomAmbience,
          audioDynamics:
            dubVideoStyle === 'auto' && itemStyleOpt?.audioDynamics ? itemStyleOpt.audioDynamics : audioDynamics,
          pitchSemitones:
            dubVideoStyle === 'auto' && !isCustomCloneActive && typeof itemStyleOpt?.pitchSemitones === 'number'
              ? itemStyleOpt.pitchSemitones
              : pitchSemitones,
        };
        const stitched = await buildTimelineDubbedAudio(
          workingSegs
            .filter((s) => Boolean(s.audioBase64))
            .map((s) => ({
              id: s.id,
              startSec: s.startSec,
              endSec: s.endSec,
              audioBase64: s.audioBase64!,
              roomAmbience: masterPost.roomAmbience,
              audioDynamics: masterPost.audioDynamics,
              pitchSemitones: masterPost.pitchSemitones,
            })),
          resolvedDuration || Math.max(...workingSegs.map((s) => s.endSec)),
          autoFitTiming,
          masterPost
        );

        // Strip bulky per-segment audio base64 only after final master Blob URL is built cleanly
        const slimSegments = workingSegs.map(({ audioBase64: _droppedAudio, ...rest }) => {
          const timing = stitched.segmentTimings?.[rest.id];
          return timing
            ? { ...rest, appliedSpeed: timing.appliedSpeed, fittedDurationSec: timing.fittedDurationSec }
            : rest;
        });
        updateItem({
          status: 'done',
          segments: slimSegments,
          masterDubBase64: undefined,
          masterDubUrl: stitched.blobUrl,
          masterMimeType: stitched.mimeType,
          durationSec: stitched.durationSec,
          progressText: `Ready (${workingSegs.length} synced parts · ${itemStyleOpt?.shortLabel || itemStyleKey})`,
        });

        // Short pause between videos so API rate limits recover smoothly across 50-video batches
        if (!cancelQueueRef.current) {
          await new Promise((r) => setTimeout(r, 600));
        }
      } catch (err: any) {
        updateItem({
          status: 'error',
          error: err?.message || 'Batch item failed.',
          progressText: undefined,
        });
      }
    }

    setIsProcessingQueue(false);
    setStatusMessage({
      type: cancelQueueRef.current ? 'info' : 'success',
      text: cancelQueueRef.current
        ? 'Batch queue paused. Completed videos remain saved below — click "Start Batch Dub" anytime to resume remaining items.'
        : 'Batch queue finished! Click "Save Audio" or "Load in Player" on any video below.',
    });
  };

  // Synced Video + Dubbed Track controls
  const seekToTime = (sec: number) => {
    const clamped = Math.max(0, Math.min(videoDuration || sec, sec));
    setCurrentTime(clamped);
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
    if (dubAudioRef.current) {
      dubAudioRef.current.currentTime = clamped;
    }
  };

  const togglePlayPause = async () => {
    const vid = videoRef.current;
    const dub = dubAudioRef.current;
    if (!vid) return;

    if (vid.paused) {
      if (dub && masterDubUrl) {
        dub.currentTime = vid.currentTime;
      }
      await vid.play();
      if (dub && masterDubUrl) {
        await dub.play().catch(() => {});
      }
      setIsPlaying(true);
    } else {
      vid.pause();
      dub?.pause();
      setIsPlaying(false);
    }
  };

  const handleVideoTimeUpdate = () => {
    if (isRenderingVideoRef.current) return;
    const vid = videoRef.current;
    if (!vid) return;
    setCurrentTime(vid.currentTime);
    const dub = dubAudioRef.current;
    if (dub && masterDubUrl && !vid.paused) {
      if (Math.abs(dub.currentTime - vid.currentTime) > 0.22) {
        dub.currentTime = vid.currentTime;
      }
      if (dub.paused && !dub.ended && vid.currentTime < (dub.duration || Infinity) - 0.1) {
        void dub.play().catch(() => {});
      }
    }
  };

  const handleImportSrt = async (file: File | null) => {
    if (!file) return;
    const content = await file.text();
    const parsed = parseSrtOrVtt(content);
    if (parsed.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'Could not find valid SRT, VTT, or YouTube timestamp lines (e.g. 0:00 Hello) in that file.',
      });
      return;
    }
    setSegments(parsed);
    segmentsRef.current = parsed;
    dubSessionIdRef.current = `dub_${Date.now()}`;
    dubSessionMetaRef.current = null;
    syncedSegmentMapRef.current.clear();
    void persistDubBackup(parsed, 'analyzing', true);
    setStatusMessage({
      type: 'success',
      text: `Imported ${parsed.length} timeline segments from ${file.name}. Auto-backed up! Click "Translate Timeline" or "Dub All Segments".`,
    });
  };

  const handleAddManualSegment = () => {
    const lastEnd = segmentsRef.current.length > 0 ? segmentsRef.current[segmentsRef.current.length - 1].endSec : 0;
    const startSec = Number(Math.min(Math.max(0, videoDuration - 1), lastEnd).toFixed(2));
    const endSec = Number(
      Math.min(videoDuration || startSec + 4, startSec + 4).toFixed(2)
    );
    const next = [
      ...segmentsRef.current,
      {
        id: `seg_manual_${Date.now()}`,
        startSec,
        endSec: Math.max(startSec + 0.5, endSec),
        speaker: 'Narrator',
        originalText: '',
        dubbedText: '',
        emotionStyle: dubTone,
      },
    ];
    setSegments(next);
    segmentsRef.current = next;
    backupDirtyRef.current = true;
  };

  const triggerDirectAnchorDownload = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleExportMasterDubAudio = async () => {
    if (!masterDubBase64 || exportingAudioRef.current) return;

    const cacheKey = `${masterDubBase64.length}:${masterDubBase64.slice(0, 64)}:${exportFormat}:${effectiveTargetLanguage}`;
    if (readyAudioDownload?.cacheKey === cacheKey && readyAudioDownload.url) {
      triggerDirectAnchorDownload(readyAudioDownload.url, readyAudioDownload.filename);
      setStatusMessage({
        type: 'success',
        text: `Downloaded cached timeline-synced track (.${exportFormat.toUpperCase()}).`,
      });
      return;
    }

    exportingAudioRef.current = true;
    try {
      setIsExporting(true);
      const baseSlug = (videoFile?.name || 'voxtube-dubbed-track')
        .replace(/\.[^.]+$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-');
      const result = await downloadAudioFile(
        masterDubBase64,
        `${baseSlug}-${effectiveTargetLanguage.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-dub`,
        undefined,
        exportFormat,
        false
      );
      if (readyAudioDownloadUrlRef.current && readyAudioDownloadUrlRef.current !== result.blobUrl) {
        revokeBlobUrlSafely(readyAudioDownloadUrlRef.current, 15000);
      }
      setReadyAudioDownload({ url: result.blobUrl, filename: result.filename, cacheKey });
      triggerDirectAnchorDownload(result.blobUrl, result.filename);
      setStatusMessage({
        type: 'success',
        text: `Exported timeline-synced master track (.${exportFormat.toUpperCase()}).`,
      });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to export dubbed audio.' });
    } finally {
      exportingAudioRef.current = false;
      setIsExporting(false);
    }
  };

  const handleExportSrt = () => {
    if (segments.length === 0) return;
    const srtContent = segments
      .map(
        (seg, idx) =>
          `${idx + 1}\n${formatSrtTimestamp(seg.startSec)} --> ${formatSrtTimestamp(seg.endSec)}\n${seg.dubbedText || seg.originalText}`
      )
      .join('\n\n');
    const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const baseName = (videoFile?.name || 'voxtube-subtitles').replace(/\.[^.]+$/, '');
    triggerDirectAnchorDownload(
      url,
      `${baseName}-${effectiveTargetLanguage.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.srt`
    );
    revokeBlobUrlSafely(url, 10000);
  };

  // Render full dubbed Video (.WebM / .MP4) by muxing scaled video frames + synced dubbed audio
  const handleExportDubbedVideo = async () => {
    const vid = videoRef.current;
    if (!vid || !videoUrl || !masterDubBase64 || isRenderingVideoRef.current) return;

    const videoCacheKey = `${masterDubBase64.length}:${masterDubBase64.slice(0, 48)}:${originalAudioVol}:${dubbedAudioVol}:${videoFile?.name || ''}:${videoFile?.size || 0}`;
    if (readyVideoDownload?.cacheKey === videoCacheKey && readyVideoDownload.url) {
      triggerDirectAnchorDownload(readyVideoDownload.url, readyVideoDownload.filename);
      setStatusMessage({
        type: 'success',
        text: 'Downloaded cached dubbed video! Tap "Save Video" below anytime without re-rendering.',
      });
      return;
    }

    cancelVideoRenderRef.current = false;
    isRenderingVideoRef.current = true;
    setIsRenderingVideo(true);
    setVideoRenderPct(0);
    setStatusMessage({
      type: 'info',
      text: 'Rendering dubbed video with natural voice & effects (plays in real time to record cleanly)...',
    });

    const wasMuted = vid.muted;
    const prevVol = vid.volume;
    let renderCtx: AudioContext | null = null;
    let recorder: MediaRecorder | null = null;
    let origAudioEl: HTMLAudioElement | null = null;
    let videoStream: MediaStream | null = null;
    let combinedStream: MediaStream | null = null;
    let rafId = 0;
    let timerPumpId = 0;

    try {
      vid.pause();
      dubAudioRef.current?.pause();
      if (Math.abs(vid.currentTime) > 0.05) {
        await new Promise<void>((resolve) => {
          const onSeeked = () => resolve();
          vid.addEventListener('seeked', onSeeked, { once: true });
          vid.currentTime = 0;
          window.setTimeout(resolve, 400);
        });
      } else {
        vid.currentTime = 0;
      }

      // Cap canvas export resolution to max 1280px width/height so 4K mobile videos never OOM during capture
      const rawW = vid.videoWidth || 1280;
      const rawH = vid.videoHeight || 720;
      const scale = Math.min(1, 1280 / Math.max(rawW, rawH));
      const width = Math.max(2, Math.round((rawW * scale) / 2) * 2);
      const height = Math.max(2, Math.round((rawH * scale) / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const canvasCtx = canvas.getContext('2d');
      if (!canvasCtx || typeof canvas.captureStream !== 'function') {
        throw new Error('Browser canvas stream capture is unavailable.');
      }
      canvasCtx.drawImage(vid, 0, 0, width, height);

      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      renderCtx = new AudioCtxClass();
      if (renderCtx.state === 'suspended') {
        await renderCtx.resume();
      }

      const dest = renderCtx.createMediaStreamDestination();

      // Decode mastered dubbed track into Web Audio buffer source
      const bytes = base64ToUint8Array(masterDubBase64);
      const dubBuffer = await renderCtx.decodeAudioData(bytes.buffer.slice(0));
      const dubSource = renderCtx.createBufferSource();
      dubSource.buffer = dubBuffer;
      const dubGain = renderCtx.createGain();
      dubGain.gain.value = Math.max(0, Math.min(1, dubbedAudioVol / 100));
      dubSource.connect(dubGain);
      dubGain.connect(dest);

      // Optional ducked original video audio if originalAudioVol > 0
      if (originalAudioVol > 0) {
        try {
          origAudioEl = new Audio(videoUrl);
          origAudioEl.crossOrigin = 'anonymous';
          const origNode = renderCtx.createMediaElementSource(origAudioEl);
          const origGain = renderCtx.createGain();
          origGain.gain.value = Math.max(0, Math.min(1, originalAudioVol / 100));
          origNode.connect(origGain);
          origGain.connect(dest);
        } catch {
          origAudioEl = null;
        }
      }

      videoStream = canvas.captureStream(30);
      combinedStream = new MediaStream([
        ...videoStream.getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);

      const candidateMimes = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4;codecs=avc1,mp4a',
        'video/mp4',
      ];
      const supportedMime =
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) || ''
          : '';

      recorder = supportedMime
        ? new MediaRecorder(combinedStream, { mimeType: supportedMime })
        : new MediaRecorder(combinedStream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder!.onstop = () => {
          if (cancelVideoRenderRef.current) {
            reject(new Error('Video render cancelled.'));
            return;
          }
          const finalMime = recorder?.mimeType || supportedMime || 'video/webm';
          resolve(new Blob(chunks, { type: finalMime }));
        };
        recorder!.onerror = (ev) => reject(ev);
      });

      const handleRenderEnded = () => {
        if (recorder && recorder.state === 'recording') {
          recorder.stop();
        }
      };
      vid.addEventListener('ended', handleRenderEnded, { once: true });

      vid.muted = true;
      await vid.play();
      if (origAudioEl) {
        origAudioEl.currentTime = vid.currentTime || 0;
        await origAudioEl.play().catch(() => {});
      }
      recorder.start(250);
      dubSource.start(0, Math.max(0, vid.currentTime || 0));

      const totalDur = Math.max(0.5, vid.duration || videoDuration || dubBuffer.duration);

      const paintCurrentFrame = () => {
        if (cancelVideoRenderRef.current || vid.ended) {
          if (recorder && recorder.state === 'recording') {
            recorder.stop();
          }
          return false;
        }
        canvasCtx.drawImage(vid, 0, 0, width, height);
        setVideoRenderPct(Math.min(99, Math.round((vid.currentTime / totalDur) * 100)));
        return true;
      };

      const drawLoop = () => {
        if (!paintCurrentFrame()) return;
        rafId = requestAnimationFrame(drawLoop);
      };
      rafId = requestAnimationFrame(drawLoop);
      // Backup timer keeps frame progress updating even if tab/rAF slows down
      timerPumpId = window.setInterval(() => {
        if (vid.ended || cancelVideoRenderRef.current) {
          paintCurrentFrame();
        }
      }, 250);

      const renderedBlob = await donePromise;
      vid.removeEventListener('ended', handleRenderEnded);
      setVideoRenderPct(100);
      const dlUrl = URL.createObjectURL(renderedBlob);
      const baseName = (videoFile?.name || 'voxtube-dubbed').replace(/\.[^.]+$/, '');
      const isMp4 = (renderedBlob.type || supportedMime).toLowerCase().includes('mp4');
      const ext = isMp4 ? 'mp4' : 'webm';
      const videoFilename = `${baseName}-natural-voice.${ext}`;
      triggerDirectAnchorDownload(dlUrl, videoFilename);
      if (readyVideoDownloadUrlRef.current && readyVideoDownloadUrlRef.current !== dlUrl) {
        revokeBlobUrlSafely(readyVideoDownloadUrlRef.current, 15000);
      }
      setReadyVideoDownload({ url: dlUrl, filename: videoFilename, cacheKey: videoCacheKey });

      setStatusMessage({
        type: 'success',
        text: `Dubbed video (.${ext.toUpperCase()}) ready! Tap "Save Video" below if blocked on mobile — cloud backup auto-cleans on Save or within 24 hours.`,
      });
    } catch (err: any) {
      if (!cancelVideoRenderRef.current) {
        setStatusMessage({
          type: 'error',
          text: err?.message || 'Could not render dubbed video file.',
        });
      }
    } finally {
      if (rafId) cancelAnimationFrame(rafId);
      if (timerPumpId) window.clearInterval(timerPumpId);
      if (recorder && recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      videoStream?.getTracks().forEach((t) => t.stop());
      combinedStream?.getTracks().forEach((t) => t.stop());
      if (origAudioEl) {
        origAudioEl.pause();
        origAudioEl.src = '';
        origAudioEl = null;
      }
      vid.pause();
      vid.muted = wasMuted;
      vid.volume = prevVol;
      vid.currentTime = 0;
      setCurrentTime(0);
      setIsPlaying(false);
      if (renderCtx) {
        void renderCtx.close().catch(() => {});
      }
      isRenderingVideoRef.current = false;
      setIsRenderingVideo(false);
      setVideoRenderPct(0);
    }
  };

  const activeCaptionSegment = segments.find(
    (s) => currentTime >= s.startSec && currentTime <= s.endSec
  );
  const dubbedCount = segments.filter((s) => Boolean(s.audioBase64)).length;

  return (
    <div className="space-y-6">
      {/* Main Setup & Upload Card */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                YouTube Voice &amp; Video Second-by-Second Translator
              </h2>
              <p className="text-xs text-slate-400">
                Record your voice or upload any YouTube video/audio to translate every second 1-to-1 along exact timestamps &amp; dub cleanly
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400 font-mono tabular-nums">
            <button
              type="button"
              onClick={() => setVoiceGuideEnabled((prev) => !prev)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-sans font-medium transition ${
                voiceGuideEnabled
                  ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
              title="Toggle spoken Hindi audio status announcements"
            >
              {voiceGuideEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{voiceGuideEnabled ? 'Voice Guide ON' : 'Voice Guide OFF'}</span>
            </button>
            {cloudBackupState && (
              <span
                className="flex items-center gap-1.5 text-emerald-400"
                title="Background backup auto-deletes after download or in 24 hours"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>
                  {cloudBackupState.syncing
                    ? 'Saving backup...'
                    : `Cloud Backup ${cloudBackupState.syncedCount}/${cloudBackupState.totalCount} (24h)`}
                </span>
              </span>
            )}
            {detectedSourceLang && <span>Source: {detectedSourceLang}</span>}
            {detectedSourceLang && segments.length > 0 && <span aria-hidden="true">·</span>}
            {segments.length > 0 && (
              <span>
                {dubbedCount}/{segments.length} dubbed
              </span>
            )}
          </div>
        </div>

        {/* 24-Hour Interrupted Video Dubbing Recovery Banner */}
        {recoverableBackup && segments.length === 0 && (
          <div className="bg-amber-950/45 border border-amber-600/60 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start sm:items-center gap-2.5">
              <RotateCcw className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div>
                <p className="font-bold text-amber-100">
                  Recovered Dubbing Backup: &ldquo;{recoverableBackup.videoTitle}&rdquo; ({recoverableBackup.dubbedCount}/{recoverableBackup.totalSegments} parts · {recoverableBackup.targetLanguage})
                </p>
                <p className="text-[11px] text-amber-200/80">
                  {recoverableBackup.source === 'local'
                    ? 'Video file & dubbed segments recovered safely! Auto-deletes after download or in 24 hours.'
                    : 'Timeline & dubbed audio backed up on Firebase. Auto-deletes after download or in 24 hours.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => void handleRestoreRecoverableBackup()}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold transition"
              >
                {isRestoringBackup ? 'Restoring...' : 'Restore & Resume'}
              </button>
              <button
                type="button"
                disabled={isRestoringBackup}
                onClick={() => {
                  const idToDelete = recoverableBackup.id;
                  setRecoverableBackup(null);
                  void deleteLocalVideoDubSession(idToDelete);
                  if (userId) void deleteVideoDubSessionFromFirestore(idToDelete).catch(() => {});
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
              >
                Delete
              </button>
            </div>
          </div>
        )}

        {/* Upload Dropzone + Direct Voice Recorder & Configuration Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Upload Box & Mic Voice Recorder */}
          <div className="lg:col-span-5 flex flex-col gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,audio/*"
              className="hidden"
              onChange={(e) => {
                handleSelectVideoFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleSelectVideoFile(e.dataTransfer.files?.[0] || null);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 min-h-[124px] border border-dashed border-slate-700 hover:border-indigo-500 bg-slate-950/70 rounded-xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition"
            >
              <Upload className="w-6 h-6 text-indigo-400 mb-1.5" />
              {videoFile ? (
                <div className="space-y-1 max-w-full">
                  <p className="text-xs font-semibold text-white truncate max-w-[280px]">
                    {videoFile.name}
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {(videoFile.size / (1024 * 1024)).toFixed(2)} MB
                    {videoDuration > 0 ? ` · ${formatTimestamp(videoDuration)}` : ''}
                  </p>
                  <span className="inline-block text-[11px] text-indigo-400 underline pt-0.5">
                    Click or drop another video or voice file
                  </span>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-200">
                    Upload Video or Voice Track (MP4, WebM, MP3, WAV)
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Drag &amp; drop or browse your YouTube video or voiceover recording
                  </p>
                </div>
              )}
            </div>

            <input
              ref={batchInputRef}
              type="file"
              multiple
              accept="video/*,audio/*"
              className="hidden"
              onChange={(e) => {
                handleAddFilesToBatchQueue(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {isRecordingMic ? (
                <button
                  type="button"
                  onClick={handleStopMicRecording}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold shadow-lg transition"
                >
                  <Square className="w-3.5 h-3.5 fill-white" />
                  <span className="font-mono tabular-nums">
                    Stop ({Math.floor(recordingSeconds / 60)}:
                    {String(recordingSeconds % 60).padStart(2, '0')})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartMicRecording()}
                  disabled={isAnalyzing || isBatchDubbing}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 hover:border-indigo-500/60 disabled:opacity-40 text-slate-200 text-xs font-semibold transition"
                >
                  <Mic className="w-3.5 h-3.5 text-rose-400" />
                  <span>Record Voice (Mic)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => batchInputRef.current?.click()}
                disabled={isProcessingQueue || batchQueue.length >= 50}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-emerald-700/50 hover:border-emerald-500 disabled:opacity-40 text-emerald-300 text-xs font-semibold transition"
                title="Select multiple videos (up to 50) for quota-saving small-model batch dubbing"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Batch Queue ({batchQueue.length}/50)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/75 border border-slate-800 rounded-xl px-3 py-2 text-[11px]">
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preCleanSourceAudio}
                  onChange={(e) => setPreCleanSourceAudio(e.target.checked)}
                  className="rounded bg-slate-900 border-slate-700 text-teal-500 focus:ring-teal-500"
                />
                <span>Auto-Clean Noisy Voice (RNNoise)</span>
              </label>
              <button
                type="button"
                onClick={() => void handleCleanOriginalVoiceOnly()}
                disabled={!videoFile || isCleaningOriginalVoice || isAnalyzing || isBatchDubbing}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600/25 hover:bg-teal-600/40 border border-teal-500/40 disabled:opacity-40 text-teal-200 font-semibold transition whitespace-nowrap"
                title="Clean background noise & apply Silk Soft warmth to the uploaded voice/video without re-voicing"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isCleaningOriginalVoice ? 'Cleaning...' : 'Clean Original Voice'}</span>
              </button>
            </div>
          </div>

          {/* Dubbing Settings */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Languages className="w-3.5 h-3.5 text-indigo-400" />
                Target Language (All World Languages)
              </label>
              <select
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
              >
                {TARGET_LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>
              {targetLanguage === '__custom__' && (
                <input
                  type="text"
                  value={customLanguage}
                  onChange={(e) => setCustomLanguage(e.target.value)}
                  placeholder="Type any world language or dialect (e.g. Maithili, Kazakh, Icelandic)..."
                  className="w-full mt-1.5 bg-slate-950 border border-indigo-500/60 text-slate-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-400"
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-purple-400" />
                AI Dubbing Voice
              </label>
              <select
                value={selectedVoiceId}
                onChange={(e) => setSelectedVoiceId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
              >
                <optgroup label="Core Google Studio Voices">
                  {BUILTIN_VOICE_OPTIONS.filter((v) => v.tier === 'core').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Expanded Google Character Voices (21+)">
                  {BUILTIN_VOICE_OPTIONS.filter((v) => v.tier === 'extended').map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </optgroup>
                {clonedVoices.length > 0 && (
                  <optgroup label="Your Voice Lab Personas">
                    {clonedVoices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.voiceName} ({c.baseVoice})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Video Style &amp; Auto Human Voice
              </label>
              <select
                value={dubVideoStyle}
                onChange={(e) => {
                  const nextStyle = e.target.value;
                  setDubVideoStyle(nextStyle);
                  if (nextStyle !== 'auto') {
                    applyDubVideoStyleCalibration(nextStyle);
                  } else if (detectedVideoStyle) {
                    applyDubVideoStyleCalibration(detectedVideoStyle);
                  }
                }}
                className="w-full bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
                title="Automatically detects Podcast, Educational, Motivational, Vlog, etc., or lock a specific human delivery style"
              >
                {DUB_VIDEO_STYLES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label}
                  </option>
                ))}
              </select>
              {detectedVideoStyle && (
                <p
                  className="text-[11px] text-emerald-300/90 truncate"
                  title={detectedStyleReason || 'Auto-matched voice, acoustics & phrasing to detected video type'}
                >
                  Matched: {DUB_VIDEO_STYLES.find((s) => s.id === detectedVideoStyle)?.shortLabel || detectedVideoStyle}
                  {detectedStyleReason ? ` · ${detectedStyleReason}` : ''}
                </p>
              )}
            </div>

            <div className="flex flex-col justify-end space-y-2">
              <div className="flex items-center justify-between gap-2 bg-slate-950/90 border border-slate-800 rounded-xl px-2.5 py-1.5 text-[11px]">
                <span className="text-slate-400 font-medium">AI Engine:</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDubModelMode('eco')}
                    className={`px-2 py-0.5 rounded-md font-semibold transition ${
                      dubModelMode === 'eco'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="Uses Gemini Flash-Lite + Flash-Lite TTS for high quota & 50+ video batches"
                  >
                    Eco Lite (50+ Videos)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDubModelMode('pro')}
                    className={`px-2 py-0.5 rounded-md font-semibold transition ${
                      dubModelMode === 'pro'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="Uses flagship models for maximum expressiveness"
                  >
                    Pro Quality
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoFitTiming}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAutoFitTiming(checked);
                      void rebuildMasterTimelineAudio(segments, checked);
                    }}
                    className="rounded bg-slate-950 border-slate-700 text-indigo-500 focus:ring-indigo-500"
                  />
                  <span>Auto Word-Timing &amp; Speed Sync</span>
                </label>

                <label
                  className="flex items-center space-x-1.5 text-xs text-purple-200 cursor-pointer"
                  title="Embed style-matched <breath> pauses and natural human expressions (laughs remain disabled in Educational Strict mode)"
                >
                  <input
                    type="checkbox"
                    checked={dubNaturalExpressions}
                    onChange={(e) => setDubNaturalExpressions(e.target.checked)}
                    className="rounded bg-slate-950 border-slate-700 text-purple-500 focus:ring-purple-500"
                  />
                  <span>Human Cues</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAnalyzeVideo}
                  disabled={!videoFile || isAnalyzing}
                  className="flex-1 flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 text-white text-xs font-semibold shadow-lg transition whitespace-nowrap"
                >
                  {isAnalyzing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Extracting Timeline...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {analyzedUntilSec > 0 &&
                        segments.length > 0 &&
                        (videoDuration <= 0 || analyzedUntilSec < videoDuration - 1)
                          ? `Resume Analysis (from ${formatTimestamp(analyzedUntilSec)})`
                          : 'Analyze & Build Timeline'}
                      </span>
                    </>
                  )}
                </button>

                <input
                  ref={srtInputRef}
                  type="file"
                  accept=".srt,.vtt,.txt"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportSrt(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => srtInputRef.current?.click()}
                  className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition whitespace-nowrap"
                  title="Import .SRT, .VTT, or YouTube timestamp text (e.g. 0:00 Hello)"
                >
                  Import SRT / Times
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Natural Voice Effects & Mastering Rack */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-purple-400" />
              <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                Natural Voice Effects &amp; Mastering
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(Object.keys(VOICE_EFFECT_PRESETS) as Array<Exclude<SegmentEffectPresetId, 'master'>>).map(
                (presetKey) => {
                  const preset = VOICE_EFFECT_PRESETS[presetKey];
                  const isActive =
                    roomAmbience === preset.roomAmbience &&
                    audioDynamics === preset.audioDynamics &&
                    pitchSemitones === preset.pitchSemitones;
                  return (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => {
                        setRoomAmbience(preset.roomAmbience);
                        setAudioDynamics(preset.audioDynamics);
                        setPitchSemitones(preset.pitchSemitones);
                      }}
                      title={preset.hint}
                      className={`px-2.5 py-1 rounded-lg border transition whitespace-nowrap ${
                        isActive
                          ? 'bg-purple-600/30 border-purple-500 text-purple-200 font-semibold'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                }
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-indigo-400" />
                Room Ambience Effect
              </label>
              <select
                value={roomAmbience}
                onChange={(e) => setRoomAmbience(e.target.value as RoomAmbiencePreset)}
                className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500"
              >
                {(Object.keys(ROOM_AMBIENCE_CONFIGS) as RoomAmbiencePreset[]).map((key) => (
                  <option key={key} value={key}>
                    {ROOM_AMBIENCE_CONFIGS[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                Voice Dynamics Effect
              </label>
              <select
                value={audioDynamics}
                onChange={(e) => setAudioDynamics(e.target.value as AudioDynamicsPreset)}
                className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500"
              >
                {(Object.keys(AUDIO_DYNAMICS_CONFIGS) as AudioDynamicsPreset[]).map((key) => (
                  <option key={key} value={key}>
                    {AUDIO_DYNAMICS_CONFIGS[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <label className="font-medium text-slate-300 flex items-center gap-1.5">
                  <Music2 className="w-3.5 h-3.5 text-purple-400" />
                  Natural Pitch Shift
                </label>
                <span className="font-mono tabular-nums text-purple-300">
                  {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones} st
                </span>
              </div>
              <input
                type="range"
                min={-6}
                max={6}
                step={0.5}
                value={pitchSemitones}
                onChange={(e) => setPitchSemitones(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-purple-500 mt-2"
              />
              <div className="flex justify-between text-[10px] text-slate-500 tabular-nums">
                <span>Deeper (-6)</span>
                <span>Natural (0)</span>
                <span>Brighter (+6)</span>
              </div>
            </div>
          </div>
        </div>

        {/* Status Banner */}
        {statusMessage && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs flex items-center space-x-2 ${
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

      {/* 50-Video Quota-Saver Batch Dubbing Queue */}
      {batchQueue.length > 0 && (
        <div className="bg-slate-900/60 border border-emerald-800/50 rounded-2xl p-5 shadow-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-white">
                Multi-Video Batch Dubbing Queue ({batchQueue.filter((q) => q.status === 'done').length}/{batchQueue.length} Done · Max 50)
              </h3>
              <p className="text-[11px] text-slate-400">
                Processes each video chunk-by-chunk with {dubModelMode === 'eco' ? 'Small Lite Models (Quota-Saver)' : 'Pro Models'} into {effectiveTargetLanguage}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isProcessingQueue ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelQueueRef.current = true;
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition"
                >
                  Pause Batch
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRunBatchQueue()}
                  disabled={batchQueue.every((q) => q.status === 'done')}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition"
                >
                  Start Batch Dub
                </button>
              )}
              <button
                type="button"
                disabled={isProcessingQueue}
                onClick={() => {
                  batchQueue.forEach((q) => {
                    if (q.masterDubUrl) URL.revokeObjectURL(q.masterDubUrl);
                  });
                  setBatchQueue([]);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 text-xs font-medium border border-slate-700 transition"
              >
                Clear Queue
              </button>
            </div>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {batchQueue.map((item, idx) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-200 truncate max-w-[260px]">
                    {idx + 1}. {item.file.name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {item.error ? (
                      <span className="text-red-300">{item.error}</span>
                    ) : (
                      item.progressText || (item.status === 'pending' ? 'Waiting in queue' : item.status)
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.status === 'done' && item.masterDubUrl && (
                    <>
                      <a
                        href={item.masterDubUrl}
                        download={`${item.file.name.replace(/\.[^.]+$/, '')}-${effectiveTargetLanguage.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-dub.${item.masterMimeType === 'audio/mpeg' ? 'mp3' : 'wav'}`}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition"
                      >
                        Save Audio
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleLoadBatchItemIntoPlayer(item)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 text-white text-[11px] font-semibold transition"
                      >
                        Load in Player / Video Export
                      </button>
                    </>
                  )}
                  {item.status === 'error' && !isProcessingQueue && (
                    <button
                      type="button"
                      onClick={() =>
                        setBatchQueue((prev) =>
                          prev.map((q) => (q.id === item.id ? { ...q, status: 'pending', error: undefined } : q))
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-amber-600/30 hover:bg-amber-600/50 text-amber-200 text-[11px] font-semibold border border-amber-600/40"
                    >
                      {item.segments?.some((s) => Boolean(s.audioBase64)) || (item.analyzedUntilSec || 0) > 0
                        ? 'Resume'
                        : 'Retry'}
                    </button>
                  )}
                  {!isProcessingQueue && (
                    <button
                      type="button"
                      onClick={() => {
                        if (item.masterDubUrl) URL.revokeObjectURL(item.masterDubUrl);
                        setBatchQueue((prev) => prev.filter((q) => q.id !== item.id));
                      }}
                      className="p-1 rounded text-slate-500 hover:text-red-400"
                      title="Remove from queue"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Synchronized Video + Timeline Scrubbing Preview */}
      {videoUrl && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Captions className="w-4 h-4 text-indigo-400" />
              Synchronized Video &amp; Dubbed Audio Preview
            </h3>

            {/* Audio Track Mix Sliders */}
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-400 whitespace-nowrap">Original Video Audio:</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={originalAudioVol}
                  onChange={(e) => setOriginalAudioVol(parseInt(e.target.value, 10))}
                  className="w-20 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-slate-400"
                />
                <span className="font-mono tabular-nums text-slate-300 w-9 text-right">
                  {originalAudioVol}%
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-indigo-300 whitespace-nowrap">Dubbed Voice:</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={dubbedAudioVol}
                  onChange={(e) => setDubbedAudioVol(parseInt(e.target.value, 10))}
                  className="w-20 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                />
                <span className="font-mono tabular-nums text-indigo-300 w-9 text-right">
                  {dubbedAudioVol}%
                </span>
              </div>
            </div>
          </div>

          {/* Video / Audio Player Viewport */}
          <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
            <video
              ref={videoRef}
              src={videoUrl}
              playsInline
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (dur && Number.isFinite(dur) && dur > 0) {
                  videoDurationRef.current = dur;
                  setVideoDuration(dur);
                }
                e.currentTarget.volume = originalAudioVol / 100;
              }}
              onTimeUpdate={handleVideoTimeUpdate}
              onPlay={() => {
                if (isRenderingVideoRef.current) return;
                setIsPlaying(true);
                if (dubAudioRef.current && masterDubUrl) {
                  dubAudioRef.current.currentTime = videoRef.current?.currentTime || 0;
                  void dubAudioRef.current.play().catch(() => {});
                }
              }}
              onPause={() => {
                if (isRenderingVideoRef.current) return;
                setIsPlaying(false);
                dubAudioRef.current?.pause();
              }}
              onEnded={() => {
                if (isRenderingVideoRef.current) return;
                setIsPlaying(false);
                dubAudioRef.current?.pause();
              }}
              onClick={() => {
                if (!isRenderingVideo) void togglePlayPause();
              }}
              className={`w-full mx-auto cursor-pointer ${
                videoFile?.type.startsWith('audio/')
                  ? 'h-44 object-contain opacity-0'
                  : 'max-h-[360px] object-contain bg-black'
              }`}
            />

            {videoFile?.type.startsWith('audio/') && (
              <div
                onClick={() => {
                  if (!isRenderingVideo) void togglePlayPause();
                }}
                className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center cursor-pointer bg-slate-950"
              >
                <div className="p-3 rounded-full bg-indigo-600/20 border border-indigo-500/30 text-indigo-300 mb-2">
                  <Mic className="w-5 h-5" />
                </div>
                <p className="text-xs font-semibold text-white truncate max-w-md">
                  {videoFile.name}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Voice Timeline Track · {isPlaying ? 'Playing synced preview' : 'Click to preview audio + translation'}
                </p>
              </div>
            )}

            {/* Measured contrast scrim for live dubbed subtitle preview */}
            {activeCaptionSegment && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 py-4 text-center">
                <p className="text-sm sm:text-base font-semibold text-white drop-shadow max-w-2xl mx-auto">
                  {activeCaptionSegment.dubbedText || activeCaptionSegment.originalText}
                </p>
              </div>
            )}

            {/* Hidden master timeline dubbed audio synced to video */}
            {masterDubUrl && <audio ref={dubAudioRef} src={masterDubUrl} className="hidden" />}
          </div>

          {/* Playback Transport + Visual Timeline Track */}
          <div className="space-y-3 bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void togglePlayPause()}
                className="w-9 h-9 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shrink-0 transition"
                title={isPlaying ? 'Pause Video + Dub' : 'Play Video + Dub'}
              >
                {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
              </button>

              <input
                type="range"
                min={0}
                max={videoDuration || 1}
                step={0.05}
                value={currentTime}
                onChange={(e) => seekToTime(parseFloat(e.target.value))}
                className="flex-1 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />

              <span className="text-xs font-mono tabular-nums text-slate-300 shrink-0">
                {formatTimestamp(currentTime)} / {formatTimestamp(videoDuration)}
              </span>
            </div>

            {/* Proportional Visual Timeline Track */}
            {videoDuration > 0 && segments.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Interactive Dubbing Timeline (click any block to jump)</span>
                  <span className="font-mono tabular-nums">
                    {masterDubUrl ? 'Master Dub Track Synced' : 'Previewing Original Timeline'}
                  </span>
                </div>
                <div
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    seekToTime(pct * videoDuration);
                  }}
                  className="relative h-9 bg-slate-900 border border-slate-800 rounded-lg overflow-hidden cursor-pointer"
                >
                  {segments.map((seg) => {
                    const leftPct = Math.max(0, Math.min(100, (seg.startSec / videoDuration) * 100));
                    const widthPct = Math.max(
                      1.2,
                      Math.min(100 - leftPct, ((seg.endSec - seg.startSec) / videoDuration) * 100)
                    );
                    const isActive = currentTime >= seg.startSec && currentTime <= seg.endSec;
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          seekToTime(seg.startSec);
                        }}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        title={`${formatTimestamp(seg.startSec)} – ${formatTimestamp(seg.endSec)}: ${seg.dubbedText}`}
                        className={`absolute top-1 bottom-1 rounded text-[10px] font-medium truncate px-1 transition ${
                          seg.audioBase64
                            ? isActive
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-emerald-600/60 hover:bg-emerald-500/80 text-white'
                            : isActive
                            ? 'bg-indigo-500 text-white'
                            : 'bg-indigo-600/45 hover:bg-indigo-500/70 text-slate-100'
                        }`}
                      >
                        {seg.dubbedText || seg.originalText}
                      </button>
                    );
                  })}

                  {/* Playhead Cursor */}
                  <div
                    style={{ left: `${Math.min(100, (currentTime / videoDuration) * 100)}%` }}
                    className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Timeline Segments Editor & Master Dubbing Export */}
      {(segments.length > 0 || videoFile) && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-center space-x-2">
              <Clock className="w-4 h-4 text-indigo-400" />
              <h3 className="text-sm font-bold text-white">
                Timeline Dialogue Segments ({segments.length})
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddManualSegment}
                className="flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Segment</span>
              </button>

              <button
                type="button"
                onClick={() => void handleTranslateTimelineSegments()}
                disabled={isTranslatingTimeline || isBatchDubbing || segments.length === 0}
                className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold shadow transition"
                title="Translate every segment 1-to-1 into the selected Target Language without shifting any second"
              >
                {isTranslatingTimeline ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Translating Timeline...</span>
                  </>
                ) : (
                  <>
                    <Languages className="w-3.5 h-3.5" />
                    <span>Translate Timeline → {effectiveTargetLanguage.split(' ')[0]}</span>
                  </>
                )}
              </button>

              {isBatchDubbing ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelDubbingRef.current = true;
                  }}
                  className="flex items-center space-x-1.5 px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shadow transition"
                >
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Pause ({batchProgress?.current}/{batchProgress?.total})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDubAllSegments}
                  disabled={isTranslatingTimeline || segments.length === 0}
                  className="flex items-center space-x-1.5 px-4 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white text-xs font-semibold shadow transition"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>
                    {dubbedCount > 0 && dubbedCount < segments.length
                      ? `Resume Dubbing (${dubbedCount}/${segments.length})`
                      : 'Dub All Segments'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {segments.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400 space-y-2">
              <p>
                No timeline segments yet. Click &ldquo;Analyze &amp; Build Timeline&rdquo; above, import an SRT/timestamp file, or add segments manually.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
              {segments.map((seg, idx) => {
                const slotSec = Math.max(0.1, seg.endSec - seg.startSec);
                return (
                  <div
                    key={seg.id}
                    className={`p-3 rounded-xl border transition space-y-2 text-xs ${
                      currentTime >= seg.startSec && currentTime <= seg.endSec
                        ? 'bg-indigo-950/35 border-indigo-500/70'
                        : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() => seekToTime(seg.startSec)}
                          className="text-indigo-300 hover:text-white font-semibold"
                          title="Jump video to segment start"
                        >
                          #{idx + 1}
                        </button>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          value={seg.startSec}
                          onChange={(e) => {
                            const parsed = parseFloat(e.target.value);
                            if (Number.isNaN(parsed) || parsed < 0) return;
                            const next = segmentsRef.current.map((item) =>
                              item.id === seg.id ? { ...item, startSec: parsed } : item
                            );
                            segmentsRef.current = next;
                            setSegments(next);
                            backupDirtyRef.current = true;
                          }}
                          onBlur={() => {
                            const next = segmentsRef.current.map((item) => {
                              if (item.id !== seg.id) return item;
                              const safeStart = Math.max(0, Number(item.startSec) || 0);
                              const safeEnd = Math.max(safeStart + 0.2, Number(item.endSec) || safeStart + 1);
                              return { ...item, startSec: safeStart, endSec: safeEnd };
                            });
                            segmentsRef.current = next;
                            setSegments(next);
                            if (next.some((s) => Boolean(s.audioBase64))) {
                              void rebuildMasterTimelineAudio(next);
                            }
                          }}
                          className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-200"
                          aria-label={`Segment ${idx + 1} start seconds`}
                        />
                        <span className="text-slate-500">→</span>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          value={seg.endSec}
                          onChange={(e) => {
                            const parsed = parseFloat(e.target.value);
                            if (Number.isNaN(parsed) || parsed < 0) return;
                            const next = segmentsRef.current.map((item) =>
                              item.id === seg.id ? { ...item, endSec: parsed } : item
                            );
                            segmentsRef.current = next;
                            setSegments(next);
                            backupDirtyRef.current = true;
                          }}
                          onBlur={() => {
                            const next = segmentsRef.current.map((item) => {
                              if (item.id !== seg.id) return item;
                              const safeEnd = Math.max(item.startSec + 0.2, Number(item.endSec) || item.startSec + 1);
                              return { ...item, endSec: safeEnd };
                            });
                            segmentsRef.current = next;
                            setSegments(next);
                            if (next.some((s) => Boolean(s.audioBase64))) {
                              void rebuildMasterTimelineAudio(next);
                            }
                          }}
                          className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-200"
                          aria-label={`Segment ${idx + 1} end seconds`}
                        />
                        <span className="text-[11px] text-slate-400">
                          {slotSec.toFixed(1)}s slot
                          {(seg.fittedDurationSec || seg.audioDurationSec)
                            ? ` · ${(seg.fittedDurationSec || seg.audioDurationSec || 0).toFixed(1)}s synced`
                            : ''}
                          {typeof seg.appliedSpeed === 'number' && Math.abs(seg.appliedSpeed - 1) >= 0.02
                            ? ` (${seg.appliedSpeed.toFixed(2)}x fit)`
                            : seg.audioBase64
                            ? ' (Exact fit)'
                            : ''}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Per-segment Voice Override */}
                        <select
                          aria-label={`Segment ${idx + 1} voice`}
                          value={seg.voiceId || ''}
                          onChange={(e) => {
                            const val = e.target.value || undefined;
                            const next = segmentsRef.current.map((item) =>
                              item.id === seg.id ? { ...item, voiceId: val } : item
                            );
                            segmentsRef.current = next;
                            setSegments(next);
                            backupDirtyRef.current = true;
                          }}
                          className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
                          title="Choose speaker voice for this segment"
                        >
                          <option value="">Master Voice</option>
                          {BUILTIN_VOICE_OPTIONS.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.id}
                            </option>
                          ))}
                          {clonedVoices.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.voiceName}
                            </option>
                          ))}
                        </select>

                        {/* Per-segment Effect Override */}
                        <select
                          aria-label={`Segment ${idx + 1} voice effect`}
                          value={seg.effectPreset || 'master'}
                          onChange={(e) => {
                            const val = e.target.value as SegmentEffectPresetId;
                            const next = segmentsRef.current.map((item) =>
                              item.id === seg.id ? { ...item, effectPreset: val } : item
                            );
                            segmentsRef.current = next;
                            setSegments(next);
                            backupDirtyRef.current = true;
                            void rebuildMasterTimelineAudio(next);
                          }}
                          className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-purple-200"
                          title="Choose natural acoustic effect for this segment"
                        >
                          <option value="master">Master Effects</option>
                          {(
                            Object.keys(VOICE_EFFECT_PRESETS) as Array<
                              Exclude<SegmentEffectPresetId, 'master'>
                            >
                          ).map((presetKey) => (
                            <option key={presetKey} value={presetKey}>
                              {VOICE_EFFECT_PRESETS[presetKey].label}
                            </option>
                          ))}
                        </select>

                        {seg.audioBase64 && (
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                if (clipPreviewAudioRef.current) {
                                  clipPreviewAudioRef.current.pause();
                                }
                                if (clipPreviewUrl) URL.revokeObjectURL(clipPreviewUrl);
                                const url = base64ToBlobUrl(seg.audioBase64!);
                                setClipPreviewUrl(url);
                                const a = new Audio(url);
                                clipPreviewAudioRef.current = a;
                                void a.play().catch(() => {});
                              } catch {
                                setStatusMessage({
                                  type: 'error',
                                  text: 'Could not preview this segment clip. Try clicking Re-Dub.',
                                });
                              }
                            }}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px] font-medium transition"
                          >
                            Play Clip
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDubSingleSegment(seg.id)}
                          disabled={seg.isDubbing || isBatchDubbing || !seg.dubbedText.trim()}
                          className="px-2.5 py-1 rounded bg-indigo-600/80 hover:bg-indigo-500 disabled:opacity-40 text-white text-[11px] font-medium transition"
                        >
                          {seg.isDubbing ? 'Dubbing...' : seg.audioBase64 ? 'Re-Dub' : 'Dub'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = segmentsRef.current.filter((item) => item.id !== seg.id);
                            segmentsRef.current = next;
                            setSegments(next);
                            if (next.length > 0) {
                              void persistDubBackup(next);
                            } else {
                              void cleanupCurrentDubBackup('manual');
                            }
                            void rebuildMasterTimelineAudio(next);
                          }}
                          className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-red-950/40 transition"
                          title="Delete segment"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {seg.originalText && (
                      <p className="text-[11px] text-slate-400">
                        Original ({seg.speaker}): &ldquo;{seg.originalText}&rdquo;
                      </p>
                    )}

                    <textarea
                      rows={2}
                      value={seg.dubbedText}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = segmentsRef.current.map((item) =>
                          item.id === seg.id ? { ...item, dubbedText: val } : item
                        );
                        segmentsRef.current = next;
                        setSegments(next);
                        backupDirtyRef.current = true;
                      }}
                      placeholder={`Enter ${effectiveTargetLanguage} dubbing dialogue for this timeline window...`}
                      className="w-full bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500 resize-none"
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Export Master Track & SRT Subtitles */}
          {(segments.length > 0 || Boolean(masterDubBase64)) && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportSrt}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-400" />
                  <span>Download .SRT Subtitles</span>
                </button>

                {onSendScriptToStudio && (
                  <button
                    type="button"
                    onClick={() => {
                      const combined = segments
                        .map((s) => s.dubbedText.trim())
                        .filter(Boolean)
                        .join(' <breath> ');
                      const title = `${videoFile?.name?.replace(/\.[^.]+$/, '') || 'Video'} (${effectiveTargetLanguage} Dub)`;
                      onSendScriptToStudio(title, combined);
                    }}
                    className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-medium border border-slate-700 transition"
                  >
                    <span>Open Script in Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Export Dubbed Video (.WebM) — shown only when source is a video */}
                {videoUrl && !videoFile?.type.startsWith('audio/') && (
                  isRenderingVideo ? (
                    <button
                      type="button"
                      onClick={() => {
                        cancelVideoRenderRef.current = true;
                      }}
                      className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shadow transition tabular-nums"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Rendering Video {videoRenderPct}% (Cancel)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleExportDubbedVideo()}
                      disabled={!masterDubBase64 || isExporting}
                      className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-40 text-white text-xs font-semibold shadow transition"
                      title="Render and download video (.webm) with the new natural AI voice & effects baked in"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Download Dubbed Video</span>
                    </button>
                  )
                )}

                <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 p-1 rounded-xl">
                  <select
                    aria-label="Master dubbed track export format"
                    value={exportFormat}
                    onChange={(e) => setExportFormat(e.target.value as AudioExportFormat)}
                    disabled={!masterDubBase64 || isExporting}
                    className="bg-slate-900 border border-slate-700 text-slate-200 text-xs font-mono font-semibold rounded-lg px-2.5 py-1.5 focus:outline-none disabled:opacity-40"
                    title={AUDIO_EXPORT_FORMATS[exportFormat].description}
                  >
                    <option value="mp3">MP3 (192 kbps)</option>
                    <option value="wav">WAV (Lossless)</option>
                    <option value="ogg">OGG (Vorbis)</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleExportMasterDubAudio}
                    disabled={!masterDubBase64 || isExporting}
                    className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white text-xs font-semibold shadow transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {isExporting
                        ? `Exporting ${exportFormat.toUpperCase()}...`
                        : `Export Audio (.${exportFormat.toUpperCase()})`}
                    </span>
                  </button>
                </div>
              </div>

              {(readyAudioDownload || readyVideoDownload || cloudBackupState) && (
                <div className="w-full flex flex-col gap-2 bg-emerald-950/45 border border-emerald-700/60 rounded-xl px-3.5 py-2.5 text-xs text-emerald-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-emerald-200 flex items-center gap-1.5">
                        <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                        <span>
                          {readyVideoDownload
                            ? 'Dubbed Video Ready to Save'
                            : readyAudioDownload
                            ? 'Dubbed Audio Ready to Save'
                            : 'Background Crash Backup Active (Firebase + Local)'}
                        </span>
                      </p>
                      <p className="text-[11px] text-emerald-200/80">
                        Notice: Aapka dubbing progress safe hai. Video download karne ke baad ya{' '}
                        <span className="font-semibold text-amber-300">24 ghante mein</span> cloud backup apne-aap delete ho jayega.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {readyAudioDownload && (
                        <a
                          href={readyAudioDownload.url}
                          download={readyAudioDownload.filename}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition"
                        >
                          Save Audio ({readyAudioDownload.filename})
                        </a>
                      )}
                      {readyVideoDownload && (
                        <a
                          href={readyVideoDownload.url}
                          download={readyVideoDownload.filename}
                          onClick={() => {
                            window.setTimeout(() => {
                              void cleanupCurrentDubBackup('downloaded');
                            }, 1500);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition"
                        >
                          Save Video ({readyVideoDownload.filename})
                        </a>
                      )}
                      {cloudBackupState && (
                        <button
                          type="button"
                          onClick={() => void cleanupCurrentDubBackup('downloaded')}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] border border-slate-700 transition"
                          title="Delete temporary Firebase backup right now"
                        >
                          Clear Backup Now
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
