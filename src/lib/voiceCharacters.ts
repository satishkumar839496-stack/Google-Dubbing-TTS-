import type { AudioDynamicsPreset, RoomAmbiencePreset } from './audioUtils';

export type CoreGoogleVoiceId = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export type GooglePrebuiltVoiceId =
  | CoreGoogleVoiceId
  | 'Aoede'
  | 'Leda'
  | 'Orus'
  | 'Achird'
  | 'Algenib'
  | 'Algieba'
  | 'Alnilam'
  | 'Autonoe'
  | 'Callirrhoe'
  | 'Despina'
  | 'Enceladus'
  | 'Gacrux'
  | 'Iapetus'
  | 'Sadachbia'
  | 'Schedar'
  | 'Sulafat';

export interface GooglePrebuiltVoiceOption {
  id: GooglePrebuiltVoiceId;
  name: string;
  gender: 'Male' | 'Female';
  tone: string;
  description: string;
  avatarColor: string;
  tier: 'core' | 'extended';
  coreFallbackVoice: CoreGoogleVoiceId;
}

export const GOOGLE_PREBUILT_VOICES: GooglePrebuiltVoiceOption[] = [
  {
    id: 'Puck',
    name: 'Puck',
    gender: 'Male',
    tone: 'Upbeat & Punchy',
    description: 'High-energy YouTube creator favorite for fast hooks, reviews, and challenges.',
    avatarColor: 'from-blue-500 to-indigo-600',
    tier: 'core',
    coreFallbackVoice: 'Puck',
  },
  {
    id: 'Charon',
    name: 'Charon',
    gender: 'Male',
    tone: 'Deep & Authoritative',
    description: 'Calm, scholarly documentary & strict educational clarity.',
    avatarColor: 'from-slate-600 to-slate-800',
    tier: 'core',
    coreFallbackVoice: 'Charon',
  },
  {
    id: 'Kore',
    name: 'Kore',
    gender: 'Female',
    tone: 'Warm & Articulate',
    description: 'Clear educational explainers, tutorials, and warm narrative voiceovers.',
    avatarColor: 'from-purple-500 to-pink-600',
    tier: 'core',
    coreFallbackVoice: 'Kore',
  },
  {
    id: 'Fenrir',
    name: 'Fenrir',
    gender: 'Male',
    tone: 'Dramatic & Resonant',
    description: 'Commanding chest presence for motivational keynotes & bold intros.',
    avatarColor: 'from-amber-600 to-red-600',
    tier: 'core',
    coreFallbackVoice: 'Fenrir',
  },
  {
    id: 'Zephyr',
    name: 'Zephyr',
    gender: 'Female',
    tone: 'Bright & Conversational',
    description: 'Friendly everyday host for podcasts, Q&A, and relaxed vlogs.',
    avatarColor: 'from-teal-500 to-emerald-600',
    tier: 'core',
    coreFallbackVoice: 'Zephyr',
  },
  {
    id: 'Orus',
    name: 'Orus',
    gender: 'Male',
    tone: 'Calm & Firm Anchor',
    description: 'Steady Indian Hindi anchor, newsroom & serious commentary voice.',
    avatarColor: 'from-orange-500 to-amber-700',
    tier: 'extended',
    coreFallbackVoice: 'Charon',
  },
  {
    id: 'Aoede',
    name: 'Aoede',
    gender: 'Female',
    tone: 'Relaxed & Velvety',
    description: 'Natural breezy tone well-suited for soft Hindi & emotional storytelling.',
    avatarColor: 'from-pink-500 to-rose-600',
    tier: 'extended',
    coreFallbackVoice: 'Zephyr',
  },
  {
    id: 'Leda',
    name: 'Leda',
    gender: 'Female',
    tone: 'Youthful & Expressive',
    description: 'Vibrant creator energy for Reels, Shorts & upbeat narration.',
    avatarColor: 'from-fuchsia-500 to-purple-600',
    tier: 'extended',
    coreFallbackVoice: 'Zephyr',
  },
  {
    id: 'Gacrux',
    name: 'Gacrux',
    gender: 'Male',
    tone: 'Mature Educator',
    description: 'Rich experienced mentor tone for lectures, Marathi & Hindi explainers.',
    avatarColor: 'from-emerald-600 to-teal-800',
    tier: 'extended',
    coreFallbackVoice: 'Charon',
  },
  {
    id: 'Sulafat',
    name: 'Sulafat',
    gender: 'Female',
    tone: 'Warm Storyteller',
    description: 'Graceful literary voice for Bengali, Hindi fiction & human biographies.',
    avatarColor: 'from-violet-500 to-indigo-700',
    tier: 'extended',
    coreFallbackVoice: 'Kore',
  },
  {
    id: 'Achird',
    name: 'Achird',
    gender: 'Male',
    tone: 'Clear Tech Guide',
    description: 'Crisp consonant diction ideal for South Indian & bilingual tech tutorials.',
    avatarColor: 'from-cyan-500 to-blue-700',
    tier: 'extended',
    coreFallbackVoice: 'Puck',
  },
  {
    id: 'Algenib',
    name: 'Algenib',
    gender: 'Male',
    tone: 'Crisp Baritone',
    description: 'Focused gravelly authority for finance, business & thriller recaps.',
    avatarColor: 'from-zinc-600 to-slate-800',
    tier: 'extended',
    coreFallbackVoice: 'Charon',
  },
  {
    id: 'Algieba',
    name: 'Algieba',
    gender: 'Male',
    tone: 'Smooth Lounge',
    description: 'Polished radio-friendly baritone for essays and audiobooks.',
    avatarColor: 'from-indigo-500 to-slate-700',
    tier: 'extended',
    coreFallbackVoice: 'Charon',
  },
  {
    id: 'Alnilam',
    name: 'Alnilam',
    gender: 'Male',
    tone: 'Powerful Bass',
    description: 'Heavy stage authority for trailers & dramatic motivational speeches.',
    avatarColor: 'from-red-600 to-rose-900',
    tier: 'extended',
    coreFallbackVoice: 'Fenrir',
  },
  {
    id: 'Autonoe',
    name: 'Autonoe',
    gender: 'Female',
    tone: 'Poised Broadcast',
    description: 'Crisp international & British news-anchor articulation.',
    avatarColor: 'from-sky-500 to-indigo-700',
    tier: 'extended',
    coreFallbackVoice: 'Kore',
  },
  {
    id: 'Callirrhoe',
    name: 'Callirrhoe',
    gender: 'Female',
    tone: 'Easygoing Host',
    description: 'Warm, approachable lifestyle & podcast conversation delivery.',
    avatarColor: 'from-emerald-500 to-green-700',
    tier: 'extended',
    coreFallbackVoice: 'Zephyr',
  },
  {
    id: 'Despina',
    name: 'Despina',
    gender: 'Female',
    tone: 'Silky Smooth',
    description: 'Gentle soothing voice suited for calm explainers & wellness.',
    avatarColor: 'from-rose-400 to-pink-600',
    tier: 'extended',
    coreFallbackVoice: 'Zephyr',
  },
  {
    id: 'Enceladus',
    name: 'Enceladus',
    gender: 'Male',
    tone: 'Intimate Narrative',
    description: 'Breathy close-mic warmth for late-night podcasts & stories.',
    avatarColor: 'from-slate-500 to-indigo-900',
    tier: 'extended',
    coreFallbackVoice: 'Charon',
  },
  {
    id: 'Iapetus',
    name: 'Iapetus',
    gender: 'Male',
    tone: 'Clear Explainer',
    description: 'Friendly upbeat delivery for business, commerce & product demos.',
    avatarColor: 'from-amber-500 to-orange-700',
    tier: 'extended',
    coreFallbackVoice: 'Puck',
  },
  {
    id: 'Sadachbia',
    name: 'Sadachbia',
    gender: 'Female',
    tone: 'Lively & Dynamic',
    description: 'Expressive animated voice for viral Shorts & entertainment.',
    avatarColor: 'from-yellow-500 to-orange-600',
    tier: 'extended',
    coreFallbackVoice: 'Zephyr',
  },
  {
    id: 'Schedar',
    name: 'Schedar',
    gender: 'Male',
    tone: 'Even & Grounded',
    description: 'Balanced documentary storyteller with calm pacing.',
    avatarColor: 'from-stone-600 to-slate-800',
    tier: 'extended',
    coreFallbackVoice: 'Charon',
  },
];

export type CharacterRegionGroup = 'indian' | 'global' | 'pro';

export interface VoiceCharacterProfile {
  id: string;
  label: string;
  shortLabel: string;
  regionGroup: CharacterRegionGroup;
  flag: string;
  accentNote: string;
  voiceId: GooglePrebuiltVoiceId;
  recommendedSpeed: number;
  recommendedPitch: number;
  roomAmbience: RoomAmbiencePreset;
  audioDynamics: AudioDynamicsPreset;
  directorPrompt: string;
}

export const VOICE_CHARACTER_PROFILES: VoiceCharacterProfile[] = [
  // Indian & Regional Characters
  {
    id: 'in_hindi_pro',
    label: 'Hindi Pro Storyteller & Anchor',
    shortLabel: 'Hindi Anchor',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Pure Hindi · Measured Pause Rhythm',
    voiceId: 'Orus',
    recommendedSpeed: 0.96,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Authentic native Indian Hindi broadcaster with natural retroflex Devanagari pronunciation, warm trustworthy timbre, zero robotic rush, and clean natural breath pauses between sentences',
  },
  {
    id: 'in_hinglish_host',
    label: 'Indian Hinglish YouTube Creator',
    shortLabel: 'Hinglish Creator',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Hindi + Indian English · Dynamic Pauses',
    voiceId: 'Puck',
    recommendedSpeed: 1.0,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Modern charismatic Indian YouTube creator seamlessly blending Hindi and Indian-English words with natural urban conversational inflection and crisp punchline pauses',
  },
  {
    id: 'in_hindi_komal',
    label: 'Hindi Komal Soft (Gentle Narrative)',
    shortLabel: 'Hindi Komal Soft',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Velvety Soft Hindi · Calm Pauses',
    voiceId: 'Aoede',
    recommendedSpeed: 0.92,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'silk-soft',
    directorPrompt:
      'Velvety soft, warm, gentle Indian Hindi speaker with soothing conversational poise, clear pronunciation, smooth calm breath pauses, and zero harshness',
  },
  {
    id: 'in_punjabi_bold',
    label: 'Punjabi Energetic & Bold Creator',
    shortLabel: 'Punjabi Bold',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Punjabi Inflection · High-Energy Beats',
    voiceId: 'Fenrir',
    recommendedSpeed: 1.0,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Bold, expressive North-Indian Punjabi speaker with lively rhythmic emphasis, warm charismatic chest energy, and upbeat storytelling pauses',
  },
  {
    id: 'in_marathi_clear',
    label: 'Marathi Clear Narrator & Explainer',
    shortLabel: 'Marathi Clear',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Marathi-Hindi Diction · Clean Stops',
    voiceId: 'Gacrux',
    recommendedSpeed: 0.96,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Articulate Maharashtra Marathi & Hindi narrator with crisp consonant enunciation, warm scholarly cadence, and structured pauses between thoughts',
  },
  {
    id: 'in_bengali_lyrical',
    label: 'Bengali Warm Storyteller',
    shortLabel: 'Bengali Storyteller',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Lyrical Bengali Flow · Gentle Pauses',
    voiceId: 'Sulafat',
    recommendedSpeed: 0.94,
    recommendedPitch: 0,
    roomAmbience: 'small-room',
    audioDynamics: 'silk-soft',
    directorPrompt:
      'Warm, expressive Bengali-accented storyteller with soft rounded vowels, lyrical emotional flow, and thoughtful narrative pauses',
  },
  {
    id: 'in_south_indian_tech',
    label: 'South Indian Tech Pro (Tamil / Telugu)',
    shortLabel: 'South Indian Pro',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Tamil/Telugu/English Diction · Crisp Stops',
    voiceId: 'Achird',
    recommendedSpeed: 0.96,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Crystal-clear South Indian educator & tech presenter fluent across Tamil, Telugu, and Indian English with sharp syllable clarity and disciplined instructional pauses',
  },
  {
    id: 'in_gujarati_business',
    label: 'Gujarati Business & Finance Explainer',
    shortLabel: 'Gujarati Business',
    regionGroup: 'indian',
    flag: '🇮🇳',
    accentNote: 'Gujarati Warmth · Clear Numbers',
    voiceId: 'Iapetus',
    recommendedSpeed: 0.98,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Friendly, confident Indian Gujarati business & finance explainer speaking clearly with engaging numerical emphasis and natural conversational pauses',
  },

  // USA & Global Characters
  {
    id: 'us_viral_challenge',
    label: 'US Viral Challenge Host (MrBeast-Style Pacing)',
    shortLabel: 'US Viral Host',
    regionGroup: 'global',
    flag: '🇺🇸',
    accentNote: 'US English · Fast Hooks & Reveal Beats',
    voiceId: 'Puck',
    recommendedSpeed: 1.0,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Ultra-engaging American YouTube challenge creator speaking with explosive front-loaded hook energy, crisp General American consonants, enthusiastic upward pitch inflections, tight zero-lag transitions, and sharp dramatic breath beats right before big reveals',
  },
  {
    id: 'us_doc_pro',
    label: 'US Cinematic Documentary Pro',
    shortLabel: 'US Documentary',
    regionGroup: 'global',
    flag: '🇺🇸',
    accentNote: 'US Baritone · Cinematic Slow Pauses',
    voiceId: 'Charon',
    recommendedSpeed: 0.95,
    recommendedPitch: -1,
    roomAmbience: 'studio',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Deep, cinematic General American documentary narrator with controlled resonant chest authority, steady gravitas, and deliberate dramatic pauses between key story beats',
  },
  {
    id: 'us_podcast_chill',
    label: 'US Candid Podcast Host',
    shortLabel: 'US Podcast',
    regionGroup: 'global',
    flag: '🇺🇸',
    accentNote: 'US Casual · Natural Breath & Laughs',
    voiceId: 'Zephyr',
    recommendedSpeed: 0.98,
    recommendedPitch: 0,
    roomAmbience: 'small-room',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Warm, relatable American podcast host talking close to a studio mic with effortless conversational phrasing, natural micro-breaths, and friendly relaxed pauses',
  },
  {
    id: 'uk_broadcast_pro',
    label: 'UK / Global Broadcast Anchor',
    shortLabel: 'UK Broadcast',
    regionGroup: 'global',
    flag: '🇬🇧',
    accentNote: 'British Crisp · Poised Studio Stops',
    voiceId: 'Autonoe',
    recommendedSpeed: 0.97,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Poised British international broadcast presenter with crisp Received Pronunciation, calm journalistic clarity, and authoritative studio pauses',
  },

  // Strict Education & Motivation Pro Characters
  {
    id: 'pro_strict_edu',
    label: 'Strict Educational Video Instructor',
    shortLabel: 'Strict Educational',
    regionGroup: 'pro',
    flag: '🎓',
    accentNote: 'Zero Laughs · Academic Step Pauses',
    voiceId: 'Charon',
    recommendedSpeed: 0.96,
    recommendedPitch: 0,
    roomAmbience: 'none',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Strict, authoritative educational instructor with crystal-clear articulation, disciplined academic tone, zero casual slang or laughter, and clean deliberate pauses between key steps and concepts',
  },
  {
    id: 'pro_motivational',
    label: 'Motivational Keynote Speaker',
    shortLabel: 'Motivational Pro',
    regionGroup: 'pro',
    flag: '🔥',
    accentNote: 'Keynote Chest Authority · Punchline Beats',
    voiceId: 'Fenrir',
    recommendedSpeed: 0.98,
    recommendedPitch: -1,
    roomAmbience: 'studio',
    audioDynamics: 'podcast-master',
    directorPrompt:
      'Commanding, deeply inspiring motivational keynote speaker with resonant chest voice, dramatic pauses before key breakthroughs, rising emotional conviction, and impactful punchline authority',
  },
];

export function resolveCoreVoiceFallback(voiceId: string): CoreGoogleVoiceId {
  const matched = GOOGLE_PREBUILT_VOICES.find((v) => v.id === voiceId);
  return matched ? matched.coreFallbackVoice : 'Puck';
}

/**
 * Automatically detects the ideal speaking Character (Indian Regional, US Viral Host,
 * Strict Educational, Motivational, etc.) based on script language/script cues & style hint.
 */
export function detectAutoCharacterForScript(
  rawText: string,
  styleHint = ''
): VoiceCharacterProfile {
  const text = (rawText || '').trim();
  const combinedHint = `${styleHint} ${text.slice(0, 260)}`.toLowerCase();

  // Explicit strict educational / motivational intent first when styleHint mentions it
  if (/educational|strict academic|classroom|lecture|tutorial|exam|syllabus|chapter|lesson|formula|maths|science/i.test(styleHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'pro_strict_edu')!;
  }
  if (/motivational|keynote|inspire|success|discipline|hustle/i.test(styleHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'pro_motivational')!;
  }

  // Indian regional scripts (Unicode detection)
  if (/[\u0A00-\u0A7F]/.test(text) || /\b(sat shri akal|paaji|veer|tusi|punjabi|changa)\b/i.test(text)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_punjabi_bold')!;
  }
  if (/[\u0980-\u09FF]/.test(text) || /\b(nomoshkar|bangla|bengali|kolkata|kemon acho)\b/i.test(text)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_bengali_lyrical')!;
  }
  if (/[\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/.test(text) || /\b(vanakkam|namaskaram|anna|tamil|telugu|chennai|hyderabad)\b/i.test(text)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_south_indian_tech')!;
  }
  if (/[\u0A80-\u0AFF]/.test(text) || /\b(kem cho|majama|gujarati|ahmedabad|surat)\b/i.test(text)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_gujarati_business')!;
  }

  // Devanagari detection: Marathi markers vs pure Hindi vs Hinglish
  if (/[\u0900-\u097F]/.test(text)) {
    if (/(आहे|आहेत|नाही|तुम्ही|आपण|मराठी|नमस्कार|पाहूया|करूया)/.test(text)) {
      return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_marathi_clear')!;
    }
    const latinWords = (text.match(/\b[a-zA-Z]{3,}\b/g) || []).length;
    if (latinWords >= 4) {
      return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_hinglish_host')!;
    }
    if (/soft|komal|calm|story|kahani|sukoon|claude/i.test(styleHint)) {
      return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_hindi_komal')!;
    }
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_hindi_pro')!;
  }

  // Roman Hindi / Hinglish detection
  if (/\b(namaste|dosto|aaj|hum|aap|kaise|kya|kyunki|lekin|samajhte|video mein|batao|bhai)\b/i.test(text)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'in_hinglish_host')!;
  }

  // Educational or Motivational cues in English script
  if (/\b(formula|definition|concept|step one|chapter|theorem|students|academic|exam)\b/i.test(combinedHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'pro_strict_edu')!;
  }
  if (/\b(never give up|believe in yourself|greatness|mindset|unstoppable|champion)\b/i.test(combinedHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'pro_motivational')!;
  }

  // US Viral Challenge Host cues (MrBeast-style YouTube hooks & challenges)
  if (/\b(\$\d+|million|challenge|last to leave|survive|subscribe|insane|unbelievable|mrbeast|crazy|win \$)\b/i.test(combinedHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'us_viral_challenge')!;
  }

  // UK Broadcast cues
  if (/\b(british|uk|london|bbc|global report|received pronunciation)\b/i.test(combinedHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'uk_broadcast_pro')!;
  }

  // US Documentary / Podcast fallback for pure English
  if (/\b(documentary|mystery|history|ancient|century|timeline|investigation)\b/i.test(combinedHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'us_doc_pro')!;
  }
  if (/\b(podcast|welcome back|guys|hey everyone|today's video)\b/i.test(combinedHint)) {
    return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'us_viral_challenge')!;
  }

  return VOICE_CHARACTER_PROFILES.find((c) => c.id === 'us_doc_pro')!;
}
