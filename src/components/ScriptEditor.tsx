import React, { useState } from 'react';
import {
  Globe,
  Brain,
  Copy,
  Check,
  RotateCcw,
  BookOpen,
  Save,
  Clock,
  FileText,
  AlertCircle,
  Volume2,
  Wand2,
  Trash2,
  Sparkles,
} from 'lucide-react';
import { splitTextIntoSpeechChunks, parseApiJsonResponse, cleanNonSpokenScriptMarkers } from '../lib/audioUtils';

export interface VoiceCalibrationConfig {
  voiceStyle: string;
  recommendedVoiceId?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  recommendedSpeed?: number;
  recommendedPitch?: number;
  roomAmbience?: 'none' | 'studio' | 'small-room' | 'cathedral';
  audioDynamics?: 'none' | 'silk-soft' | 'compressor' | 'normalizer' | 'podcast-master';
}

export interface HumanVoiceStyleOption {
  id: string;
  label: string;
  shortTone: string;
  hint: string;
  ttsStyleDirection: string;
  recommendedVoiceId?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  recommendedSpeed?: number;
  recommendedPitch?: number;
  roomAmbience?: 'none' | 'studio' | 'small-room' | 'cathedral';
  audioDynamics?: 'none' | 'silk-soft' | 'compressor' | 'normalizer' | 'podcast-master';
}

export const HUMAN_VOICE_STYLES: HumanVoiceStyleOption[] = [
  {
    id: 'educational',
    label: '🎓 Educational Video (Strict Academic & Clear)',
    shortTone: 'Educational Strict',
    hint: 'Strict factual structure, step-by-step <breath> pauses only, ZERO jokes/slang',
    ttsStyleDirection:
      'Strict, authoritative educational instructor with crystal-clear articulation, disciplined academic tone, zero casual slang or laughter, and clean deliberate pauses between key steps and concepts',
    recommendedVoiceId: 'Charon',
    recommendedSpeed: 0.96,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
  },
  {
    id: 'motivational',
    label: '🔥 Motivational Speaker (Keynote Authority)',
    shortTone: 'Motivational Keynote',
    hint: 'Commanding chest voice, deep <breath> before breakthroughs, inspiring cadence',
    ttsStyleDirection:
      'Commanding, deeply inspiring motivational keynote speaker with resonant chest voice, dramatic pauses before key breakthroughs, rising emotional conviction, and impactful punchline authority',
    recommendedVoiceId: 'Fenrir',
    recommendedSpeed: 0.98,
    recommendedPitch: -1,
    roomAmbience: 'studio',
    audioDynamics: 'podcast-master',
  },
  {
    id: 'youtube_video',
    label: '🎬 YouTube Video (Creator Retention)',
    shortTone: 'YouTube Video',
    hint: 'Engaging hook, retention flow, <breath>, <gasp>, |yeah|',
    ttsStyleDirection:
      'Energetic, warm YouTube video creator voice with authentic human breathing pauses and engaging cadence',
    recommendedVoiceId: 'Puck',
    recommendedSpeed: 1.0,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'compressor',
  },
  {
    id: 'vlog',
    label: '📹 Daily Vlog / Block Style (ब्लॉग)',
    shortTone: 'Vlog Style',
    hint: 'Friend-to-friend casual talk, warm <laugh>, <breath>, |yeah|, |mhm|',
    ttsStyleDirection:
      'Casual, friendly daily vlog creator speaking naturally to close friends with organic breathing and light chuckles',
    recommendedVoiceId: 'Puck',
    recommendedSpeed: 1.02,
    recommendedPitch: 0,
  },
  {
    id: 'instagram_reel',
    label: '📱 Instagram Reels / Shorts (Viral)',
    shortTone: 'Instagram Reel',
    hint: 'Fast punchy hook, snappy cadence, crisp <breath>, <gasp>',
    ttsStyleDirection:
      'Fast-paced, punchy Instagram Reel and YouTube Shorts creator with high energy and sharp rhythmic delivery',
    recommendedVoiceId: 'Puck',
    recommendedSpeed: 1.08,
    recommendedPitch: 0.5,
    audioDynamics: 'compressor',
  },
  {
    id: 'podcast',
    label: '🎙️ Podcast / Natural Chat',
    shortTone: 'Podcast Chat',
    hint: 'Relaxed authentic talk, thoughtful <breath>, <laugh>, |mhm|',
    ttsStyleDirection:
      'Relaxed, conversational podcast host voice with warm natural cadence, organic laughs, and thoughtful pauses',
    recommendedVoiceId: 'Zephyr',
    recommendedSpeed: 0.98,
    recommendedPitch: 0,
    roomAmbience: 'small-room',
    audioDynamics: 'podcast-master',
  },
  {
    id: 'storytelling',
    label: '🎥 Documentary / Deep Storytelling',
    shortTone: 'Storytelling',
    hint: 'Cinematic narration, dramatic <breath>, <gasp> reveals',
    ttsStyleDirection:
      'Deep, cinematic documentary narrator with gripping suspense pauses and vivid storytelling gravitas',
    recommendedVoiceId: 'Charon',
    recommendedSpeed: 0.95,
    recommendedPitch: -1,
    roomAmbience: 'studio',
  },
  {
    id: 'comedy',
    label: '😂 Comedy / Roast / Entertainment',
    shortTone: 'Comedy / Roast',
    hint: 'Witty timing, expressive <laugh>, <gasp>, |yeah| reactions',
    ttsStyleDirection:
      'Playful, expressive comedy creator with lively comedic timing, genuine chuckles, and dynamic reactions',
    recommendedVoiceId: 'Puck',
    recommendedSpeed: 1.04,
    recommendedPitch: 0.5,
  },
  {
    id: 'horror_suspense',
    label: '🕯️ Horror / Mystery / Suspense',
    shortTone: 'Horror Suspense',
    hint: 'Eerie tense pacing, hushed <breath>, chilling <gasp>',
    ttsStyleDirection:
      'Tense, atmospheric mystery and suspense storyteller with eerie whispers and dramatic breath pauses',
    recommendedVoiceId: 'Charon',
    recommendedSpeed: 0.92,
    recommendedPitch: -2,
    roomAmbience: 'cathedral',
  },
  {
    id: 'emotional',
    label: '💛 Emotional / Heartfelt Story',
    shortTone: 'Emotional Story',
    hint: 'Warm sincere storytelling, soft tender <breath> pauses',
    ttsStyleDirection:
      'Sincere, warm emotional narrator with tender pauses and heartfelt human empathy',
    recommendedVoiceId: 'Kore',
    recommendedSpeed: 0.95,
    recommendedPitch: 0,
  },
  {
    id: 'tutorial',
    label: '💡 Tech Explainer / Tutorial',
    shortTone: 'Tech Tutorial',
    hint: 'Crisp step-by-step teaching with clean <breath> breaks',
    ttsStyleDirection:
      'Clear, articulate strict tutorial instructor with crisp pacing and smooth explanatory transitions',
    recommendedVoiceId: 'Kore',
    recommendedSpeed: 0.98,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
  },
  {
    id: 'natural_clean',
    label: '✨ Exact Words + Light Breath Cues',
    shortTone: 'Natural Clean',
    hint: 'Keep exact original wording, only clean & add natural <breath>',
    ttsStyleDirection:
      'Clear, natural human broadcast voice following exact script wording with organic breathing pauses',
  },
];

interface ScriptEditorProps {
  scriptTitle: string;
  setScriptTitle: (title: string) => void;
  scriptText: string;
  setScriptText: (text: string) => void;
  onSaveScript?: (title: string, content: string, language: string, tone: string) => void;
  onAutoSaveScriptSnapshot?: (
    title: string,
    content: string,
    language: string,
    tone: string,
    source: 'pasted' | 'generated' | 'translated' | 'edited'
  ) => void;
  isSavingScript?: boolean;
  naturalExpressions?: boolean;
  setNaturalExpressions?: React.Dispatch<React.SetStateAction<boolean>>;
  onCalibrateVoice?: (calibration: VoiceCalibrationConfig) => void;
  onAutoConvertToVoice?: (
    text: string,
    options?: { append?: boolean; voiceStyle?: string; calibration?: VoiceCalibrationConfig }
  ) => void;
  preferredTextModel?: string;
  availableTextModels?: string[];
}

const LANGUAGES = [
  { id: 'Hindi', label: 'Hindi (हिंदी)', flag: '🇮🇳' },
  { id: 'Hinglish', label: 'Hinglish (Conversational YouTube)', flag: '🇮🇳' },
  { id: 'English', label: 'English (US / Global)', flag: '🇺🇸' },
  { id: 'Spanish', label: 'Spanish (Español)', flag: '🇪🇸' },
  { id: 'Japanese', label: 'Japanese (日本語)', flag: '🇯🇵' },
  { id: 'Portuguese', label: 'Portuguese (Português)', flag: '🇧🇷' },
  { id: 'French', label: 'French (Français)', flag: '🇫🇷' },
  { id: 'German', label: 'German (Deutsch)', flag: '🇩🇪' },
  { id: 'Korean', label: 'Korean (한국어)', flag: '🇰🇷' },
  { id: 'Arabic', label: 'Arabic (العربية)', flag: '🇦🇪' },
];

const CREATOR_TONES = [
  'Strict Educational / Classroom Lecture',
  'Motivational Keynote Speaker',
  'High-Energy Tech / Gaming Hook',
  'Deep Storytelling & Documentary',
  'Friendly Conversational Vlog',
  'Dramatic Mystery / Thriller',
];

const TEMPLATES = [
  {
    name: 'Viral 5-Sec Hook Intro',
    text: "Stop scrolling! What if I told you that everything you knew about artificial intelligence was flipped upside down this morning? <breath> In the next three minutes, I am going to reveal the exact method that top creators use to scale to 1 million views.",
  },
  {
    name: 'Tech Spec Breakdown',
    text: "Let's talk performance. On paper, these benchmarks look unbelievable, but how does it actually hold up under real-world pressure? <breath> I tested this relentlessly for 48 hours, and here are the three crucial things nobody is talking about.",
  },
  {
    name: 'Storytelling Narrative',
    text: "It was 3 AM when the notification finally came through. <breath> After six months of dead ends, the data finally aligned. <laugh> And what we found changed the course of the entire project forever.",
  },
  {
    name: 'Call to Action Outro',
    text: "If you found this breakdown valuable, smash that subscribe button and turn on notifications! |yeah| Drop a comment below with your favorite tip, and I'll see you in the next video.",
  },
];

export const ScriptEditor: React.FC<ScriptEditorProps> = ({
  scriptTitle,
  setScriptTitle,
  scriptText,
  setScriptText,
  onSaveScript,
  onAutoSaveScriptSnapshot,
  isSavingScript,
  naturalExpressions = true,
  setNaturalExpressions,
  onCalibrateVoice,
  onAutoConvertToVoice,
  preferredTextModel,
  availableTextModels,
}) => {
  const [selectedLanguage, setSelectedLanguage] = useState('Hindi');
  const [selectedTone, setSelectedTone] = useState(CREATOR_TONES[0]);
  const [selectedHumanStyle, setSelectedHumanStyle] = useState<string>('educational');
  const [isTranslating, setIsTranslating] = useState(false);
  const [isDoctoring, setIsDoctoring] = useState(false);
  const [isPreparingVoice, setIsPreparingVoice] = useState(false);
  const [isTransformingStyle, setIsTransformingStyle] = useState(false);
  const [isCleaningScript, setIsCleaningScript] = useState(false);
  const [autoVoiceOnPaste, setAutoVoiceOnPaste] = useState(true);
  const [copied, setCopied] = useState(false);
  const [doctorFeedback, setDoctorFeedback] = useState<string | null>(null);
  const [optimizedScript, setOptimizedScript] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'info' | 'error' | 'success'; text: string } | null>(null);
  const [selectedDoctorModel, setSelectedDoctorModel] = useState<string>(
    preferredTextModel || 'gemini-3.5-flash-lite'
  );
  const [doctorQuotaNotice, setDoctorQuotaNotice] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const translationChunkCacheRef = React.useRef<Map<string, string>>(new Map());
  const doctorChunkCacheRef = React.useRef<Map<string, { analysis: string; optimized: string }>>(new Map());

  React.useEffect(() => {
    if (preferredTextModel) {
      setSelectedDoctorModel(preferredTextModel);
    }
  }, [preferredTextModel]);

  const activeHumanStyleOption =
    HUMAN_VOICE_STYLES.find((s) => s.id === selectedHumanStyle) || HUMAN_VOICE_STYLES[0];

  const pushUndo = (previousText: string) => {
    setUndoStack((prev) => [...prev.slice(-14), previousText]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setScriptText(last);
  };

  const handleClearScript = () => {
    if (!scriptText) return;
    pushUndo(scriptText);
    setScriptText('');
    setStatusMessage(null);
  };

  // Statistics
  const words = scriptText.trim() ? scriptText.trim().split(/\s+/).length : 0;
  const characters = scriptText.length;
  const autoChunkCount = characters > 0 ? splitTextIntoSpeechChunks(scriptText, 1400).length : 0;
  // Standard speech pacing ~150 words/min
  const estimatedSeconds = Math.round((words / 150) * 60);
  const estimatedMinutes = Math.floor(estimatedSeconds / 60);
  const remSeconds = estimatedSeconds % 60;

  const handleTranslate = async () => {
    if (!scriptText.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter a script before translating.' });
      return;
    }

    try {
      setIsTranslating(true);
      setStatusMessage(null);

      const chunks = splitTextIntoSpeechChunks(scriptText, 2200);
      if (chunks.length === 0) return;

      let fullTranslatedText = '';
      if (chunks.length === 1) {
        const cacheKey = `${selectedLanguage}::${naturalExpressions}::${chunks[0]}`;
        const cached = translationChunkCacheRef.current.get(cacheKey);
        if (cached) {
          fullTranslatedText = cached;
        } else {
          const res = await fetch('/api/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: chunks[0],
              targetLanguage: selectedLanguage,
              tone: selectedTone,
              includeExpressions: naturalExpressions,
              preferredModel: preferredTextModel,
            }),
          });
          const data = await parseApiJsonResponse(res);
          if (!res.ok) throw new Error(data.error || 'Translation failed');
          fullTranslatedText = data.translatedText || '';
          if (fullTranslatedText.trim()) {
            translationChunkCacheRef.current.set(cacheKey, fullTranslatedText);
          }
        }
      } else {
        const translatedParts: string[] = new Array(chunks.length);
        const batchSize = 3;
        let done = 0;

        for (let i = 0; i < chunks.length; i += batchSize) {
          const batch = chunks.slice(i, i + batchSize);
          await Promise.all(
            batch.map(async (chunk, offset) => {
              const cacheKey = `${selectedLanguage}::${naturalExpressions}::${chunk}`;
              const cached = translationChunkCacheRef.current.get(cacheKey);
              if (cached) {
                translatedParts[i + offset] = cached;
                done++;
                setStatusMessage({
                  type: 'info',
                  text: `Resuming cached part ${done} of ${chunks.length} (${selectedLanguage})...`,
                });
                return;
              }

              const res = await fetch('/api/translate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  text: chunk,
                  targetLanguage: selectedLanguage,
                  tone: selectedTone,
                  includeExpressions: naturalExpressions,
                  preferredModel: preferredTextModel,
                }),
              });
              const data = await parseApiJsonResponse(res);
              if (!res.ok) {
                throw new Error(data.error || `Translation stopped at part ${i + offset + 1}/${chunks.length}`);
              }
              const resultText = (data.translatedText || chunk).trim();
              translationChunkCacheRef.current.set(cacheKey, resultText);
              translatedParts[i + offset] = resultText;
              done++;
              setStatusMessage({
                type: 'info',
                text: `Translating part ${done} of ${chunks.length} into ${selectedLanguage}...`,
              });
            })
          );
        }

        fullTranslatedText = translatedParts.join('\n\n');
      }

      if (!fullTranslatedText.trim()) {
        throw new Error('Translation returned empty output.');
      }

      pushUndo(scriptText);
      setScriptText(fullTranslatedText);
      onAutoSaveScriptSnapshot?.(
        scriptTitle,
        fullTranslatedText,
        selectedLanguage,
        selectedTone,
        'translated'
      );
      setStatusMessage({
        type: 'success',
        text: autoVoiceOnPaste
          ? `Translated & saved to Library (24h)! Converting into human voice...`
          : `Translated faithfully into ${selectedLanguage} & auto-saved to Library (24h)!`,
      });
      if (autoVoiceOnPaste && fullTranslatedText.trim()) {
        const cal: VoiceCalibrationConfig = {
          voiceStyle: activeHumanStyleOption.ttsStyleDirection,
          recommendedVoiceId: activeHumanStyleOption.recommendedVoiceId,
          recommendedSpeed: activeHumanStyleOption.recommendedSpeed,
          recommendedPitch: activeHumanStyleOption.recommendedPitch,
          roomAmbience: activeHumanStyleOption.roomAmbience,
          audioDynamics: activeHumanStyleOption.audioDynamics,
        };
        onAutoConvertToVoice?.(fullTranslatedText, {
          voiceStyle: cal.voiceStyle,
          calibration: cal,
        });
      }
    } catch (err: any) {
      console.error('Translation error:', err);
      setStatusMessage({
        type: 'error',
        text: `${err.message || 'Translation failed.'} Completed chunks remain cached — click "Translate Script" again to resume where it stopped without re-using tokens.`,
      });
    } finally {
      setIsTranslating(false);
    }
  };

  const humanizeTextChunked = async (rawText: string, styleMode = selectedHumanStyle): Promise<string> => {
    const chunks = splitTextIntoSpeechChunks(rawText, 2000);
    if (chunks.length === 0) return rawText;
    const styleLabel =
      HUMAN_VOICE_STYLES.find((s) => s.id === styleMode)?.shortTone || 'Human Voice';

    if (chunks.length === 1) {
      const res = await fetch('/api/humanize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: chunks[0],
          tone: selectedTone,
          styleMode,
          includeExpressions: naturalExpressions,
          chunkIndex: 0,
          totalChunks: 1,
          preferredModel: preferredTextModel,
        }),
      });
      const data = await parseApiJsonResponse(res);
      return res.ok && data.preparedText ? data.preparedText : chunks[0];
    }

    const rawWordCount = rawText.trim() ? rawText.trim().split(/\s+/).length : 0;
    const preparedParts: string[] = new Array(chunks.length);
    const batchSize = 3;
    let completed = 0;

    for (let i = 0; i < chunks.length; i += batchSize) {
      const batch = chunks.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (chunk, offset) => {
          const partIndex = i + offset;
          try {
            const res = await fetch('/api/humanize', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: chunk,
                tone: selectedTone,
                styleMode,
                includeExpressions: naturalExpressions,
                chunkIndex: partIndex,
                totalChunks: chunks.length,
                preferredModel: preferredTextModel,
              }),
            });
            const data = await parseApiJsonResponse(res);
            preparedParts[partIndex] = res.ok && data.preparedText ? data.preparedText : chunk;
          } catch {
            preparedParts[partIndex] = chunk;
          } finally {
            completed++;
            setStatusMessage({
              type: 'info',
              text: `Analyzing & adapting part ${completed}/${chunks.length} (${rawWordCount} words) into ${styleLabel}...`,
            });
          }
        })
      );
    }

    return preparedParts.join('\n\n');
  };

  const handleTransformScriptOnly = async (overrideStyleId?: string) => {
    if (!scriptText.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter or paste a script first.' });
      return;
    }
    const targetStyleId = overrideStyleId || selectedHumanStyle;
    const targetStyle = HUMAN_VOICE_STYLES.find((s) => s.id === targetStyleId) || activeHumanStyleOption;
    try {
      setIsTransformingStyle(true);
      setStatusMessage({
        type: 'info',
        text:
          targetStyleId === 'educational' || targetStyleId === 'tutorial'
            ? `Analyzing script & structuring into ${targetStyle.label} with strict academic <breath> pauses (zero slang)...`
            : targetStyleId === 'motivational'
            ? `Analyzing emotional arc & adapting into ${targetStyle.label} with commanding <breath> pauses...`
            : `Analyzing script & converting into ${targetStyle.label} with natural human vocal cues...`,
      });
      const preCleaned = cleanNonSpokenScriptMarkers(scriptText).cleanedText || scriptText;
      const transformed = await humanizeTextChunked(preCleaned, targetStyleId);
      if (transformed && transformed.trim()) {
        pushUndo(scriptText);
        setScriptText(transformed);
        const cal: VoiceCalibrationConfig = {
          voiceStyle: targetStyle.ttsStyleDirection,
          recommendedVoiceId: targetStyle.recommendedVoiceId,
          recommendedSpeed: targetStyle.recommendedSpeed,
          recommendedPitch: targetStyle.recommendedPitch,
          roomAmbience: targetStyle.roomAmbience,
          audioDynamics: targetStyle.audioDynamics,
        };
        onCalibrateVoice?.(cal);
        onAutoSaveScriptSnapshot?.(
          scriptTitle,
          transformed,
          selectedLanguage,
          targetStyle.shortTone,
          'generated'
        );
        setStatusMessage({
          type: 'success',
          text: `Converted to "${targetStyle.shortTone}" & calibrated Studio voice${targetStyle.recommendedVoiceId ? ` (${targetStyle.recommendedVoiceId})` : ''}! (Undo available)`,
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Failed to transform script into selected Human Voice style.',
      });
    } finally {
      setIsTransformingStyle(false);
    }
  };

  const prepareAndSpeakText = async (
    rawText: string,
    options?: { append?: boolean; basePrefix?: string; skipUndo?: boolean; styleMode?: string }
  ) => {
    const cleanInput = cleanNonSpokenScriptMarkers(rawText).cleanedText || rawText;
    if (!cleanInput.trim()) return;
    const isAppend = Boolean(options?.append);
    const styleMode = options?.styleMode || selectedHumanStyle;
    const targetStyle = HUMAN_VOICE_STYLES.find((s) => s.id === styleMode) || activeHumanStyleOption;
    const targetChunks = splitTextIntoSpeechChunks(cleanInput, 1400).length;
    const cal: VoiceCalibrationConfig = {
      voiceStyle: targetStyle.ttsStyleDirection,
      recommendedVoiceId: targetStyle.recommendedVoiceId,
      recommendedSpeed: targetStyle.recommendedSpeed,
      recommendedPitch: targetStyle.recommendedPitch,
      roomAmbience: targetStyle.roomAmbience,
      audioDynamics: targetStyle.audioDynamics,
    };

    try {
      setIsPreparingVoice(true);
      setStatusMessage({
        type: 'info',
        text:
          targetChunks > 1
            ? `Adapting ${targetChunks} chunks to "${targetStyle.shortTone}" & starting human voice...`
            : `Analyzing script into "${targetStyle.shortTone}" with calibrated vocal delivery...`,
      });

      const readySegment = await humanizeTextChunked(cleanInput, styleMode);

      if (isAppend && typeof options?.basePrefix === 'string') {
        const prefixClean = options.basePrefix.trimEnd();
        const combined = prefixClean ? `${prefixClean}\n\n${readySegment}` : readySegment;
        if (!options?.skipUndo) pushUndo(scriptText);
        setScriptText(combined);
        onAutoSaveScriptSnapshot?.(scriptTitle, combined, selectedLanguage, targetStyle.shortTone, 'pasted');
      } else {
        if (!options?.skipUndo) pushUndo(scriptText);
        setScriptText(readySegment);
        onAutoSaveScriptSnapshot?.(scriptTitle, readySegment, selectedLanguage, targetStyle.shortTone, 'pasted');
      }

      setStatusMessage({
        type: 'success',
        text: isAppend
          ? `New text adapted to ${targetStyle.shortTone} & saved! Joining onto existing audio...`
          : targetChunks > 1
          ? `Converted to ${targetStyle.shortTone} (${targetChunks} chunks · 24h)! Generating merged voice...`
          : `Converted to ${targetStyle.shortTone} & calibrated (${targetStyle.recommendedVoiceId || 'Auto'})! Synthesizing...`,
      });
      onAutoConvertToVoice?.(readySegment, {
        append: isAppend,
        voiceStyle: cal.voiceStyle,
        calibration: cal,
      });
    } catch {
      onAutoConvertToVoice?.(cleanInput, {
        append: isAppend,
        voiceStyle: cal.voiceStyle,
        calibration: cal,
      });
    } finally {
      setIsPreparingVoice(false);
    }
  };

  const runCleanScriptMarkers = async (
    rawSegment: string
  ): Promise<{ cleanedText: string; removedMarkers: string[] }> => {
    const localPass = cleanNonSpokenScriptMarkers(rawSegment);
    const baseText = localPass.cleanedText || rawSegment.trim();
    if (!baseText) return { cleanedText: '', removedMarkers: localPass.removedMarkers };

    try {
      const res = await fetch('/api/clean-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: baseText,
          preferredModel: preferredTextModel,
        }),
      });
      const data = await parseApiJsonResponse(res);
      if (res.ok && typeof data.cleanedText === 'string' && data.cleanedText.trim()) {
        const aiRemoved = Array.isArray(data.removedMarkers) ? data.removedMarkers : [];
        return {
          cleanedText: data.cleanedText.trim(),
          removedMarkers: Array.from(new Set([...localPass.removedMarkers, ...aiRemoved])).slice(0, 10),
        };
      }
    } catch {
      // Fallback to local regex pass cleanly
    }
    return { cleanedText: baseText, removedMarkers: localPass.removedMarkers };
  };

  const handleManualCleanScenes = async () => {
    if (!scriptText.trim()) return;
    try {
      setIsCleaningScript(true);
      setStatusMessage({
        type: 'info',
        text: 'AI checking & stripping non-spoken Scene headers (Scene 2, Second Scene, सीन, etc.)...',
      });
      const { cleanedText, removedMarkers } = await runCleanScriptMarkers(scriptText);
      if (cleanedText && cleanedText !== scriptText.trim()) {
        pushUndo(scriptText);
        setScriptText(cleanedText);
        onAutoSaveScriptSnapshot?.(scriptTitle, cleanedText, selectedLanguage, selectedTone, 'edited');
        setStatusMessage({
          type: 'success',
          text:
            removedMarkers.length > 0
              ? `Cleaned non-spoken markers (${removedMarkers.slice(0, 4).join(', ')}). Undo available.`
              : 'Removed stray non-spoken markers & formatting cleanly!',
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: 'Script is clean — no non-spoken Scene headers or symbols found!',
        });
      }
    } finally {
      setIsCleaningScript(false);
    }
  };

  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (!pastedText || !pastedText.trim()) return;

    // Intercept paste so Scene headers / visual cues / symbols are stripped BEFORE TTS sees them
    e.preventDefault();
    const target = e.currentTarget;
    const start = target.selectionStart ?? scriptText.length;
    const end = target.selectionEnd ?? scriptText.length;
    const beforeSelection = scriptText.slice(0, start);
    const afterSelection = scriptText.slice(end);
    const trimmedEndLen = scriptText.trimEnd().length;
    const isAppendingAtEnd = start === end && trimmedEndLen > 0 && start >= trimmedEndLen;

    const immediate = cleanNonSpokenScriptMarkers(pastedText);
    const immediatePart = immediate.cleanedText || pastedText.trim();
    const immediateFullText = `${beforeSelection}${immediatePart}${afterSelection}`;

    pushUndo(scriptText);
    setScriptText(immediateFullText);
    onAutoSaveScriptSnapshot?.(scriptTitle, immediateFullText, selectedLanguage, selectedTone, 'pasted');

    void (async () => {
      setIsCleaningScript(true);
      try {
        setStatusMessage({
          type: 'info',
          text: 'Checking pasted script with AI to strip non-spoken Scene headers & markers...',
        });
        const aiClean = await runCleanScriptMarkers(pastedText);
        const finalPart = aiClean.cleanedText || immediatePart;
        const finalFullText = `${beforeSelection}${finalPart}${afterSelection}`;
        const allRemoved = Array.from(new Set([...immediate.removedMarkers, ...aiClean.removedMarkers]));

        if (finalFullText !== immediateFullText) {
          setScriptText(finalFullText);
        }
        onAutoSaveScriptSnapshot?.(scriptTitle, finalFullText, selectedLanguage, selectedTone, 'pasted');

        if (autoVoiceOnPaste) {
          if (allRemoved.length > 0) {
            setStatusMessage({
              type: 'success',
              text: `Auto-removed non-spoken markers (${allRemoved.slice(0, 4).join(', ')}). Converting clean dialogue to voice...`,
            });
          }
          if (isAppendingAtEnd) {
            await prepareAndSpeakText(finalPart, {
              append: true,
              basePrefix: beforeSelection,
              skipUndo: true,
            });
          } else {
            await prepareAndSpeakText(finalFullText, { append: false, skipUndo: true });
          }
        } else {
          setStatusMessage({
            type: 'success',
            text:
              allRemoved.length > 0
                ? `Cleaned non-spoken markers (${allRemoved.slice(0, 4).join(', ')}) & saved to Library (24h)!`
                : 'Pasted script verified clean & auto-saved to Library (deletes automatically in 24h).',
          });
        }
      } finally {
        setIsCleaningScript(false);
      }
    })();
  };

  const handleDoctorScript = async () => {
    if (!scriptText.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter a script to optimize.' });
      return;
    }

    try {
      setIsDoctoring(true);
      setStatusMessage(null);
      setDoctorQuotaNotice(null);

      const chunks = splitTextIntoSpeechChunks(scriptText, 2400);
      if (chunks.length <= 1) {
        const res = await fetch('/api/script-doctor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            script: scriptText,
            goal: selectedTone,
            model: selectedDoctorModel,
          }),
        });

        const data = await parseApiJsonResponse(res);
        if (!res.ok) throw new Error(data.error || 'Optimization failed');

        setDoctorFeedback(data.analysis);
        setOptimizedScript(data.optimizedScript || null);
        if (data.quotaNotice) {
          setDoctorQuotaNotice(data.quotaNotice);
        }
        setStatusMessage({
          type: 'success',
          text: `High Thinking Analysis complete via ${data.modelUsed || 'Gemini'}!`,
        });
        return;
      }

      // Large script (3,000–5,000+ words): process in sections so nothing truncates
      const assessments: string[] = [];
      const optimizedParts: string[] = [];
      let lastModelUsed = selectedDoctorModel;
      let notice: string | null = null;

      for (let i = 0; i < chunks.length; i++) {
        const cacheKey = `${selectedDoctorModel}::${selectedTone}::${chunks[i]}`;
        const cached = doctorChunkCacheRef.current.get(cacheKey);
        if (cached) {
          assessments.push(`--- Section ${i + 1}/${chunks.length} ---\n${cached.analysis}`);
          optimizedParts.push(cached.optimized);
          continue;
        }

        setStatusMessage({
          type: 'info',
          text: `Deep Think Doctor analyzing section ${i + 1} of ${chunks.length}...`,
        });
        const res = await fetch('/api/script-doctor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            script: chunks[i],
            goal: selectedTone,
            model: selectedDoctorModel,
          }),
        });
        const data = await parseApiJsonResponse(res);
        if (!res.ok) {
          if (assessments.length > 0) {
            setDoctorFeedback(assessments.join('\n\n'));
            setOptimizedScript(optimizedParts.join('\n\n'));
          }
          throw new Error(data.error || `Optimization stopped on section ${i + 1}/${chunks.length}`);
        }
        if (data.modelUsed) lastModelUsed = data.modelUsed;
        if (data.quotaNotice) notice = data.quotaNotice;
        const analysisText = data.analysis || '';
        const optText = (data.optimizedScript || chunks[i]).trim();
        doctorChunkCacheRef.current.set(cacheKey, { analysis: analysisText, optimized: optText });
        if (analysisText) {
          assessments.push(`--- Section ${i + 1}/${chunks.length} ---\n${analysisText}`);
        }
        optimizedParts.push(optText);
      }

      setDoctorFeedback(assessments.join('\n\n'));
      setOptimizedScript(optimizedParts.join('\n\n'));
      if (notice) setDoctorQuotaNotice(notice);
      setStatusMessage({
        type: 'success',
        text: `Full ${chunks.length}-section High Thinking Analysis complete via ${lastModelUsed}!`,
      });
    } catch (err: any) {
      console.error('Script doctor error:', err);
      setStatusMessage({
        type: 'error',
        text: `${err.message || 'Script doctor failed.'} Finished sections stay cached so retrying saves tokens.`,
      });
    } finally {
      setIsDoctoring(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMessage({ type: 'error', text: 'Could not copy automatically. Please select text and copy manually.' });
    }
  };

  const insertVocalCue = (cue: string) => {
    setScriptText(`${scriptText} ${cue} `);
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col space-y-4">
      {/* Header and Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center space-x-2">
          <FileText className="w-5 h-5 text-indigo-400" />
          <input
            type="text"
            value={scriptTitle}
            onChange={(e) => setScriptTitle(e.target.value)}
            className="bg-transparent font-semibold text-white text-base focus:outline-none border-b border-transparent focus:border-indigo-500 transition px-1"
            placeholder="Script Title..."
          />
        </div>

        {/* Word Count, Auto-Chunk & Duration Badge */}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 bg-slate-950/70 px-3 py-1.5 rounded-lg border border-slate-800">
          <span>{words} words</span>
          <span className="text-slate-600">•</span>
          <span>{characters} chars</span>
          {autoChunkCount > 1 && (
            <>
              <span className="text-slate-600">•</span>
              <span className="text-emerald-400 font-medium" title="Long script will automatically process in chunks and merge into one continuous audio file">
                Auto-Chunk: {autoChunkCount} parts
              </span>
            </>
          )}
          <span className="text-slate-600">•</span>
          <span className="flex items-center space-x-1 text-indigo-400 font-medium">
            <Clock className="w-3.5 h-3.5" />
            <span>
              ~{estimatedMinutes > 0 ? `${estimatedMinutes}m ` : ''}
              {remSeconds}s spoken
            </span>
          </span>
        </div>
      </div>

      {/* Quick Templates bar */}
      <div className="flex items-center space-x-2 overflow-x-auto pb-1 text-xs">
        <span className="text-slate-400 whitespace-nowrap flex items-center gap-1">
          <BookOpen className="w-3.5 h-3.5" /> Templates:
        </span>
        {TEMPLATES.map((tmpl) => (
          <button
            key={tmpl.name}
            onClick={() => {
              if (scriptText !== tmpl.text) pushUndo(scriptText);
              setScriptText(tmpl.text);
            }}
            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700/60 transition whitespace-nowrap"
          >
            {tmpl.name}
          </button>
        ))}
      </div>

      {/* Vocal Breath Cues & Auto-Voice Toggle Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-950/40 p-2 rounded-xl border border-slate-800/60">
        <div className="flex items-center space-x-2 overflow-x-auto">
          <span className="text-slate-400 font-medium whitespace-nowrap">TTS Audio Cues:</span>
          <button
            onClick={() => insertVocalCue('<breath>')}
            className="px-2 py-0.5 rounded bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-300 border border-indigo-700/40"
            title="Natural breathing pause"
          >
            + &lt;breath&gt;
          </button>
          <button
            onClick={() => insertVocalCue('<laugh>')}
            className="px-2 py-0.5 rounded bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border border-amber-700/40"
            title="Light chuckle"
          >
            + &lt;laugh&gt;
          </button>
          <button
            onClick={() => insertVocalCue('<gasp>')}
            className="px-2 py-0.5 rounded bg-pink-950/60 hover:bg-pink-900/60 text-pink-300 border border-pink-700/40"
            title="Dramatic intake"
          >
            + &lt;gasp&gt;
          </button>
          <button
            onClick={() => insertVocalCue('|yeah|')}
            className="px-2 py-0.5 rounded bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-300 border border-cyan-700/40"
            title="Affirmative backchannel"
          >
            + |yeah|
          </button>
          <button
            onClick={() => insertVocalCue('|mhm|')}
            className="px-2 py-0.5 rounded bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-700/40"
            title="Agreement filler"
          >
            + |mhm|
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleManualCleanScenes}
            disabled={isCleaningScript || !scriptText.trim()}
            className="flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-amber-700/50 bg-amber-950/50 hover:bg-amber-900/60 text-amber-200 text-[11px] font-medium disabled:opacity-40 transition whitespace-nowrap"
            title="AI Check & Strip non-spoken Scene 1/2, Second Scene, Camera/Visual notes, and stray symbols"
          >
            <Sparkles className="w-3 h-3" />
            <span>{isCleaningScript ? 'Cleaning Scenes...' : 'Clean Scenes / Notes'}</span>
          </button>
          {setNaturalExpressions && (
            <button
              type="button"
              onClick={() => setNaturalExpressions((prev) => !prev)}
              className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition whitespace-nowrap ${
                naturalExpressions
                  ? 'bg-purple-950/70 border-purple-600/60 text-purple-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
              title="Automatically enable natural <breath>, <laugh>, <gasp>, |yeah|, and |mhm| expressions during human voice conversion"
            >
              <span>Breath &amp; Laugh Cues: {naturalExpressions ? 'ON' : 'OFF'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const next = !autoVoiceOnPaste;
              setAutoVoiceOnPaste(next);
              if (next && setNaturalExpressions) {
                setNaturalExpressions(true);
              }
            }}
            className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition whitespace-nowrap ${
              autoVoiceOnPaste
                ? 'bg-emerald-950/70 border-emerald-600/60 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
            title="Automatically clean scenes, prepare pasted text with selected Human Voice Style, and convert into AI human voice"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Auto Human-Voice: {autoVoiceOnPaste ? 'ON' : 'OFF'}</span>
          </button>
        </div>
      </div>

      {/* Multi-Format Human Voice Style Selector & Action Bar */}
      <div className="bg-gradient-to-r from-indigo-950/50 via-slate-950/80 to-purple-950/40 border border-indigo-800/50 rounded-xl p-3 space-y-2 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
            <label htmlFor="human-voice-style-select" className="text-slate-200 font-semibold whitespace-nowrap">
              Human Voice Style:
            </label>
            <select
              id="human-voice-style-select"
              value={selectedHumanStyle}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedHumanStyle(nextId);
                const matched = HUMAN_VOICE_STYLES.find((s) => s.id === nextId);
                if (matched) {
                  onCalibrateVoice?.({
                    voiceStyle: matched.ttsStyleDirection,
                    recommendedVoiceId: matched.recommendedVoiceId,
                    recommendedSpeed: matched.recommendedSpeed,
                    recommendedPitch: matched.recommendedPitch,
                    roomAmbience: matched.roomAmbience,
                    audioDynamics: matched.audioDynamics,
                  });
                }
              }}
              className="flex-1 min-w-0 bg-slate-900 border border-indigo-700/60 text-indigo-100 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-purple-500"
            >
              {HUMAN_VOICE_STYLES.map((styleOpt) => (
                <option key={styleOpt.id} value={styleOpt.id}>
                  {styleOpt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleTransformScriptOnly()}
              disabled={isTransformingStyle || isPreparingVoice || !scriptText.trim()}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-purple-700/80 hover:bg-purple-600 border border-purple-500/60 text-white text-[11px] font-semibold disabled:opacity-40 transition whitespace-nowrap"
              title="Analyze script and convert into selected Video/Human Voice style with <breath>, <laugh>, <gasp>, |yeah|, |mhm| cues"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isTransformingStyle ? 'Converting Style...' : 'Apply Human Style'}</span>
            </button>
            <button
              type="button"
              onClick={() => prepareAndSpeakText(scriptText)}
              disabled={isPreparingVoice || isTransformingStyle || !scriptText.trim()}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 border border-indigo-500/60 text-white text-[11px] font-semibold disabled:opacity-40 transition whitespace-nowrap"
              title="Convert script to selected Human Voice Style AND generate AI speech right now"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>{isPreparingVoice ? 'Converting...' : 'Humanize & Speak'}</span>
            </button>
          </div>
        </div>
        <p className="text-[11px] text-slate-400">
          {activeHumanStyleOption.hint} · Uses your exact language and places vocal cues automatically.
        </p>
      </div>

      {/* Text Editor Area */}
      <div className="relative">
        <textarea
          rows={9}
          value={scriptText}
          onChange={(e) => setScriptText(e.target.value)}
          onPaste={handleTextareaPaste}
          placeholder="Paste any text here — it will automatically prepare for natural human speaking and convert into AI human voice..."
          className="w-full bg-slate-950/80 border border-slate-800 rounded-xl p-4 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition resize-y leading-relaxed font-sans"
        />

        {/* Floating Undo, Clear & Copy Buttons */}
        <div className="absolute top-3 right-3 flex items-center space-x-1">
          {undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition text-xs flex items-center space-x-1"
              title="Undo last script change"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          {scriptText.length > 0 && (
            <button
              type="button"
              onClick={handleClearScript}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-red-900/70 text-slate-300 hover:text-red-300 transition text-xs flex items-center space-x-1"
              title="Clear script"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition text-xs flex items-center space-x-1"
            title="Copy script"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Translation & High-Thinking Controls */}
      <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          {/* Target Language Selection */}
          <div className="flex items-center space-x-2 w-full md:w-auto">
            <Globe className="w-4 h-4 text-indigo-400 shrink-0" />
            <select
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500 w-full"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.id} value={lang.id}>
                  {lang.flag} {lang.label}
                </option>
              ))}
            </select>
          </div>

          {/* YouTube Tone Selection */}
          <div className="flex items-center space-x-2 w-full md:w-auto">
            <span className="text-xs text-slate-400 shrink-0">Tone:</span>
            <select
              value={selectedTone}
              onChange={(e) => setSelectedTone(e.target.value)}
              className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500 w-full"
            >
              {CREATOR_TONES.map((tone) => (
                <option key={tone} value={tone}>
                  {tone}
                </option>
              ))}
            </select>
          </div>

          {/* Action Buttons: Translate & High Thinking */}
          <div className="flex flex-wrap items-center space-x-2 w-full md:w-auto justify-end gap-y-2">
            <select
              value={selectedDoctorModel}
              onChange={(e: any) => setSelectedDoctorModel(e.target.value)}
              className="bg-slate-900 border border-purple-800/60 text-purple-200 text-xs rounded-lg px-2 py-1.5 focus:outline-none"
              title="Select Thinking AI Model"
            >
              <option value="gemini-3.5-flash-lite">🚀 Gemini 3.5 Flash-Lite (Fast &amp; High Free Quota)</option>
              <option value="gemini-4-hydrogen">⚡ Gemini 4 Hydrogen (High Thinking)</option>
              <option value="gemini-4-carbon">🧠 Gemini 4 Carbon (Ultra Thinking / Paid Key)</option>
              {(availableTextModels || [])
                .filter(
                  (m) =>
                    m !== 'gemini-3.5-flash-lite' &&
                    m !== 'gemini-4-hydrogen' &&
                    m !== 'gemini-4-carbon'
                )
                .map((m) => (
                  <option key={m} value={m}>
                    🤖 {m}
                  </option>
                ))}
            </select>

            <button
              onClick={handleTranslate}
              disabled={isTranslating}
              className="flex-1 md:flex-initial flex items-center justify-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium shadow transition"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isTranslating ? 'Translating...' : 'Translate Script'}</span>
            </button>

            <button
              onClick={handleDoctorScript}
              disabled={isDoctoring}
              className="flex-1 md:flex-initial flex items-center justify-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 disabled:opacity-50 text-white text-xs font-medium shadow transition"
              title="Deep AI Script Optimization using Gemini Thinking Mode"
            >
              <Brain className="w-3.5 h-3.5" />
              <span>{isDoctoring ? 'Analyzing...' : 'Deep Think Doctor'}</span>
            </button>
          </div>
        </div>

        {/* Save to Firestore Option */}
        {onSaveScript && (
          <div className="flex justify-end pt-1">
            <button
              onClick={() => onSaveScript(scriptTitle, scriptText, selectedLanguage, selectedTone)}
              disabled={isSavingScript || !scriptText.trim()}
              className="flex items-center space-x-1.5 text-xs text-slate-400 hover:text-indigo-300 disabled:opacity-50 transition"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSavingScript ? 'Saving...' : 'Save Script to Cloud'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Status banner */}
      {statusMessage && (
        <div
          className={`px-3 py-2 rounded-lg text-xs flex items-center space-x-2 ${
            statusMessage.type === 'error'
              ? 'bg-red-950/60 border border-red-800 text-red-200'
              : statusMessage.type === 'info'
              ? 'bg-indigo-950/60 border border-indigo-800 text-indigo-200'
              : 'bg-emerald-950/60 border border-emerald-800 text-emerald-200'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Script Doctor Feedback Drawer / Panel */}
      {doctorFeedback && (
        <div className="mt-2 p-4 rounded-xl bg-slate-950 border border-purple-900/50 text-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-900/30 pb-2">
            <span className="font-semibold text-purple-300 flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-purple-400" />
              Gemini High-Thinking Creator Assessment:
            </span>
            <div className="flex items-center gap-2">
              {optimizedScript && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      pushUndo(scriptText);
                      setScriptText(optimizedScript);
                      onAutoSaveScriptSnapshot?.(
                        scriptTitle,
                        optimizedScript,
                        selectedLanguage,
                        selectedTone,
                        'generated'
                      );
                      setStatusMessage({
                        type: 'success',
                        text: 'Optimized script applied & auto-saved to Library (24h)!',
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-medium transition"
                  >
                    Apply to Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushUndo(scriptText);
                      setScriptText(optimizedScript);
                      onAutoSaveScriptSnapshot?.(
                        scriptTitle,
                        optimizedScript,
                        selectedLanguage,
                        selectedTone,
                        'generated'
                      );
                      setStatusMessage({
                        type: 'success',
                        text: 'Optimized script saved to Library (24h)! Converting to AI human voice...',
                      });
                      const cal: VoiceCalibrationConfig = {
                        voiceStyle: activeHumanStyleOption.ttsStyleDirection,
                        recommendedVoiceId: activeHumanStyleOption.recommendedVoiceId,
                        recommendedSpeed: activeHumanStyleOption.recommendedSpeed,
                        recommendedPitch: activeHumanStyleOption.recommendedPitch,
                        roomAmbience: activeHumanStyleOption.roomAmbience,
                        audioDynamics: activeHumanStyleOption.audioDynamics,
                      };
                      onAutoConvertToVoice?.(optimizedScript, {
                        voiceStyle: cal.voiceStyle,
                        calibration: cal,
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium flex items-center gap-1 transition"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Apply &amp; Speak</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setDoctorFeedback(null);
                  setOptimizedScript(null);
                  setDoctorQuotaNotice(null);
                }}
                className="text-slate-500 hover:text-slate-300 px-1.5 py-1"
              >
                Dismiss
              </button>
            </div>
          </div>

          {doctorQuotaNotice && (
            <div className="bg-amber-950/40 border border-amber-800/60 text-amber-300 rounded-lg p-2 text-[11px]">
              {doctorQuotaNotice} (To enable Gemini 4 Carbon, select a billing-enabled key in Settings &gt; Secrets).
            </div>
          )}

          <div className="whitespace-pre-wrap leading-relaxed text-slate-300 max-h-60 overflow-y-auto">
            {doctorFeedback}
          </div>
        </div>
      )}
    </div>
  );
};
