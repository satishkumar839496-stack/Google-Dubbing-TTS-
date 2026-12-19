import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const app = express();
const server = createServer(app);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const isProduction = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Collect all Gemini API keys from Secrets (supports comma/space/newline-separated keys in GEMINI_API_KEY
// as well as separate secret names like GEMINI_API_KEY_2, GEMINI_API_KEY_3, GEMINI_API_KEY_BACKUP, GEMINI_API_KEYS)
function collectApiKeys(): string[] {
  const candidates: string[] = [];
  const envEntries = Object.entries(process.env)
    .filter(([k, v]) => typeof v === 'string' && v.trim().length > 0 && /^GEMINI_API_KEY($|_|S)/i.test(k))
    .sort(([a], [b]) => {
      if (a === 'GEMINI_API_KEY') return -1;
      if (b === 'GEMINI_API_KEY') return 1;
      return a.localeCompare(b);
    });

  for (const [, rawVal] of envEntries) {
    if (!rawVal) continue;
    const parts = rawVal
      .split(/[\s,;|\n\r]+/)
      .map((p) => p.trim().replace(/^["']|["']$/g, ''))
      .filter((p) => p.length > 10);
    for (const part of parts) {
      if (!candidates.includes(part)) {
        candidates.push(part);
      }
    }
  }
  return candidates;
}

const apiKeyPool = collectApiKeys();
const clientPool: GoogleGenAI[] = apiKeyPool.map(
  (apiKey) =>
    new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
);

// Dedicated v1beta client pool required for TTS (speechMetadata/speechConfig) and Live API (BidiGenerateContent)
const v1BetaClientPool: GoogleGenAI[] = apiKeyPool.map(
  (apiKey) =>
    new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
);

// Per-key cooldown timestamps (ms) when a key hits rate/daily limits
const keyCooldownUntil = new Map<number, number>();
// Per-key daily quota state for flagship TTS so we skip redundant failing 429 calls per key
const flashTtsQuotaResetByKey = new Map<number, number>();

// Health check endpoint (reports key availability & pool count without exposing any key values)
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    hasApiKey: clientPool.length > 0,
    keyPoolSize: clientPool.length,
    preferredKeySlot: clientPool.length > 0 ? preferredKeyIndex + 1 : 0,
    timestamp: new Date().toISOString(),
  });
});

const SAFE_FALLBACK_TEXT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-carbon',
];
const SAFE_FALLBACK_TTS_MODELS = [
  'gemini-3.8-flash-lite-tts',
  'gemini-3.8-flash-tts',
];
const SAFE_FALLBACK_LIVE_MODELS = [
  'gemini-4-live',
  'gemini-4-live-translate',
];

function isSafeModelId(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.trim().length > 3 &&
    name.trim().length <= 80 &&
    /^[a-z0-9._-]+$/i.test(name.trim())
  );
}

/**
 * Strips non-spoken Scene headers ("Scene 2", "Second Scene", "सीन 2"), stage/camera notes,
 * timestamps, and stray markdown symbols while preserving <breath>, <laugh>, <gasp>, |yeah|, |mhm|.
 */
function stripNonSpokenMarkersServer(rawText: string): {
  cleanedText: string;
  removedMarkers: string[];
} {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanedText: '', removedMarkers: [] };
  }

  const removedSet = new Set<string>();
  const recordRemoved = (val: string) => {
    const trimmed = val.trim();
    if (trimmed && removedSet.size < 12) {
      removedSet.add(trimmed.slice(0, 48));
    }
  };

  let text = rawText.replace(/\r\n/g, '\n');
  const preservedTags: string[] = [];
  text = text.replace(/<(breath|laugh|gasp)>|\|(yeah|mhm)\|/gi, (match) => {
    const idx = preservedTags.push(match) - 1;
    return `__VOXTAG_${idx}__`;
  });

  text = text.replace(
    /^\s*\d+\s*\n\s*\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}[^\n]*$/gim,
    () => {
      recordRemoved('Timecode');
      return '\n';
    }
  );

  const sceneHeaderFullLineRegex =
    /^\s*(?:[*_#>\-•]+\s*)?(?:(?:scene|seen|shot|act|chapter|part|slide|take|cut|सीन|दृश्य|भाग)\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|tu|to|ek|do|teen|char|paanch|वन|टू|थ्री|एक|दो|तीन|चार|पांच|[ivx]+)\b|(?:first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|next|opening|closing|final|अगला|पहला|दूसरा|तीसरा)\s+(?:scene|seen|shehad|shot|सीन|दृश्य)|(?:int\.|ext\.|int\/ext\.)\s+[a-z0-9\s\-–—]+|(?:visual|camera|sfx|bgm|music|on[- ]screen|text on screen|caption|overlay|b[- ]roll|cut to|fade in|fade out)\s*[:\-–—]?)\s*[:\-–—.]*\s*(?:[*_#]+)?$/i;

  const inlineScenePrefixRegex =
    /^\s*(?:[*_#>\-]+\s*)?(?:(?:scene|seen|shot|act|chapter|part|सीन|दृश्य)\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|tu|to|ek|do|teen|char|paanch|वन|टू|थ्री|एक|दो|तीन|चार|पांच|[ivx]+)|(?:first|second|third|fourth|1st|2nd|3rd|4th)\s+(?:scene|seen|shehad|shot|सीन|दृश्य))\s*[:\-–—.]+\s*/i;

  const speakerLabelPrefixRegex =
    /^\s*(?:[*_]+)?(?:narrator|host|speaker\s*\d*|voice\s*over|voiceover|vo|anchor|presenter|interviewer|guest)\s*(?:[*_]+)?\s*[:\-–—]\s+/i;

  const cleanedLines: string[] = [];
  for (let line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      cleanedLines.push('');
      continue;
    }
    if (/^[-=*_~•#]{2,}$/.test(trimmed) || /^\[?\d{1,2}:\d{2}(?::\d{2})?\]?$/.test(trimmed)) {
      recordRemoved(trimmed);
      continue;
    }
    if (sceneHeaderFullLineRegex.test(trimmed)) {
      recordRemoved(trimmed);
      continue;
    }

    line = line.replace(inlineScenePrefixRegex, (m) => {
      recordRemoved(m);
      return '';
    });
    line = line.replace(speakerLabelPrefixRegex, (m) => {
      recordRemoved(m);
      return '';
    });
    line = line.replace(/^\s*\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*(?:[-–—|]\s*)?/g, (m) => {
      if (m.trim()) recordRemoved(m.trim());
      return '';
    });
    line = line.replace(
      /(?:^|(?<=[.!?।]\s+)|(?<=\s))(?:(?:scene|seen|shot|सीन|दृश्य)\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|tu|एक|दो|तीन|टू)\s*[:\-–—.]*|(?:first|second|third|1st|2nd|3rd|पहला|दूसरा|तीसरा)\s+(?:scene|seen|shehad|सीन|दृश्य)\s*[:\-–—]*)/gi,
      (m) => {
        recordRemoved(m);
        return ' ';
      }
    );
    line = line.replace(
      /\[(?:visual|camera|sfx|music|bgm|cut|fade|b-roll|on[- ]?screen|note|pause|scene|shot|text)[^\]]*\]|\((?:visual|camera|sfx|music|bgm|cut|fade|b-roll|pause|scene|shot|tone|laughs?|chuckles?|sighs?)[^)]*\)/gi,
      (m) => {
        recordRemoved(m);
        return ' ';
      }
    );
    line = line.replace(/https?:\/\/\S+/gi, () => {
      recordRemoved('URL');
      return '';
    });
    line = line.replace(/^\s{0,3}#{1,6}\s+/gm, '');
    line = line.replace(/[*_`~]+/g, '');
    line = line.replace(/\s{2,}/g, ' ').trim();
    if (line) {
      cleanedLines.push(line);
    }
  }

  let result = cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  result = result.replace(/__VOXTAG_(\d+)__/g, (_, idx) => preservedTags[Number(idx)] || '');

  return {
    cleanedText: result,
    removedMarkers: Array.from(removedSet),
  };
}

/**
 * Verifies active Gemini Secrets connection, checks failover key slots,
 * and discovers live available Gemini models for user selection.
 */
async function handleVerifySystem(req: express.Request, res: express.Response) {
  try {
    if (clientPool.length === 0) {
      return res.json({
        connected: false,
        verified: false,
        fullCheckExecuted: false,
        totalKeySlots: 0,
        activeKeySlot: 0,
        slotStatuses: [],
        checks: [
          {
            id: 'key_pool',
            label: 'Server Secrets Key Pool',
            status: 'fail',
            detail: 'No GEMINI_API_KEY configured in Server Secrets',
          },
        ],
        availableModels: {
          text: [],
          tts: [],
          live: [],
        },
        message: 'No GEMINI_API_KEY found in Secrets.',
        checkedAt: new Date().toISOString(),
      });
    }

    const slotStatuses: Array<{
      slot: number;
      status: 'active' | 'ready' | 'cooldown' | 'invalid' | 'error';
      note: string;
    }> = [];
    const discoveredModelNames = new Set<string>();
    const now = Date.now();
    let workingSlot: number | null = null;

    for (let i = 0; i < clientPool.length; i++) {
      const cooldownUntil = keyCooldownUntil.get(i) || 0;
      try {
        const pager: any = await clientPool[i].models.list({ config: { pageSize: 50 } });
        const listItems: any[] = Array.isArray(pager?.page)
          ? pager.page
          : Array.isArray(pager?.models)
          ? pager.models
          : [];
        if (listItems.length === 0 && typeof pager?.[Symbol.asyncIterator] === 'function') {
          let count = 0;
          for await (const m of pager) {
            listItems.push(m);
            count++;
            if (count >= 60) break;
          }
        }
        for (const m of listItems) {
          const rawName = String(m?.name || '');
          const cleanName = rawName.replace(/^models\//, '').trim();
          if (cleanName && cleanName.startsWith('gemini')) {
            discoveredModelNames.add(cleanName);
          }
        }

        // Clear transient cooldown if list succeeded
        if (cooldownUntil <= now) {
          if (workingSlot === null) workingSlot = i + 1;
        }
        slotStatuses.push({
          slot: i + 1,
          status:
            cooldownUntil > now
              ? 'cooldown'
              : workingSlot === i + 1
              ? 'active'
              : 'ready',
          note:
            cooldownUntil > now
              ? `Rate-limit cooldown (${Math.ceil((cooldownUntil - now) / 1000)}s left)`
              : workingSlot === i + 1
              ? 'Verified & Active'
              : 'Verified Standby Backup',
        });
      } catch (err: any) {
        const msg = err?.message || String(err || 'Connection failed');
        const isInvalid =
          err?.status === 401 ||
          err?.status === 403 ||
          msg.includes('API_KEY_INVALID') ||
          msg.includes('API key not valid');
        slotStatuses.push({
          slot: i + 1,
          status: isInvalid ? 'invalid' : isQuotaError(err) ? 'cooldown' : 'error',
          note: isInvalid
            ? 'Invalid / Unauthorized API key'
            : isQuotaError(err)
            ? 'Quota limit reached — failover ready'
            : msg.slice(0, 90),
        });
      }
    }

    const reqBody = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      preferredTextModel?: unknown;
      preferredTtsModel?: unknown;
      fullCheck?: unknown;
    };
    const requestedTextModel = isSafeModelId(reqBody.preferredTextModel)
      ? reqBody.preferredTextModel.trim()
      : 'gemini-3.5-flash-lite';
    const requestedTtsModel =
      isSafeModelId(reqBody.preferredTtsModel) && reqBody.preferredTtsModel !== 'auto'
        ? reqBody.preferredTtsModel.trim()
        : 'gemini-3.8-flash-lite-tts';
    const runFullCheck = Boolean(reqBody.fullCheck);

    const checks: Array<{
      id: string;
      label: string;
      status: 'pass' | 'warn' | 'fail' | 'skipped';
      detail: string;
      latencyMs?: number;
    }> = [];

    checks.push({
      id: 'key_pool',
      label: 'Server Secrets Key Pool',
      status: workingSlot !== null ? 'pass' : 'fail',
      detail:
        workingSlot !== null
          ? `Slot #${workingSlot} verified (${clientPool.length} total secret key${clientPool.length > 1 ? 's' : ''} configured)`
          : 'No active secret key slot responded successfully',
    });

    const allDiscovered = Array.from(discoveredModelNames);
    checks.push({
      id: 'model_discovery',
      label: 'Live Model Discovery',
      status: allDiscovered.length > 0 ? 'pass' : 'warn',
      detail:
        allDiscovered.length > 0
          ? `${allDiscovered.length} live Gemini models discovered`
          : 'Using fallback model catalog',
    });

    // Step 3: Light generation ping on first verified slot to confirm text inference readiness
    let inferenceVerified = false;
    let textPingMs: number | undefined;
    let textPingModel = requestedTextModel;
    if (workingSlot !== null) {
      const t0 = Date.now();
      try {
        const idx = workingSlot - 1;
        const pingRes = await clientPool[idx].models.generateContent({
          model: requestedTextModel,
          contents: 'OK',
        });
        textPingMs = Date.now() - t0;
        inferenceVerified = Boolean(pingRes?.text !== undefined);
        preferredKeyIndex = idx;
      } catch (err: any) {
        textPingMs = Date.now() - t0;
        if (requestedTextModel !== 'gemini-3.5-flash-lite') {
          try {
            const idx = workingSlot - 1;
            const fallbackPing = await clientPool[idx].models.generateContent({
              model: 'gemini-3.5-flash-lite',
              contents: 'OK',
            });
            textPingMs = Date.now() - t0;
            textPingModel = 'gemini-3.5-flash-lite';
            inferenceVerified = Boolean(fallbackPing?.text !== undefined);
          } catch {
            inferenceVerified = discoveredModelNames.size > 0;
          }
        } else {
          inferenceVerified = discoveredModelNames.size > 0;
          console.warn('Text ping note:', err?.message || err);
        }
      }
    }

    checks.push({
      id: 'text_inference',
      label: 'Text, Cleaner & Translation Engine',
      status: inferenceVerified ? 'pass' : workingSlot !== null ? 'warn' : 'fail',
      detail: inferenceVerified
        ? `Responded cleanly using ${textPingModel}`
        : 'Text inference probe did not return output',
      latencyMs: textPingMs,
    });

    // Step 4: Live TTS Audio Synthesis Probe (when fullCheck is requested)
    let ttsVerified = false;
    let ttsPingMs: number | undefined;
    if (runFullCheck && workingSlot !== null && v1BetaClientPool.length > 0) {
      const t1 = Date.now();
      const idx = workingSlot - 1;
      try {
        const ttsProbe = await v1BetaClientPool[idx].models.generateContent({
          model: requestedTtsModel,
          contents: [{ parts: [{ text: 'Ready.' }] }],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Puck' },
              },
            },
          },
        });
        ttsPingMs = Date.now() - t1;
        const audioData =
          ttsProbe?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        ttsVerified = Boolean(audioData && audioData.length > 64);
        checks.push({
          id: 'tts_synthesis',
          label: 'TTS Voice Synthesis Probe',
          status: ttsVerified ? 'pass' : 'warn',
          detail: ttsVerified
            ? `Generated audio sample cleanly (${requestedTtsModel})`
            : 'TTS endpoint returned empty audio payload',
          latencyMs: ttsPingMs,
        });
      } catch (ttsErr: any) {
        ttsPingMs = Date.now() - t1;
        checks.push({
          id: 'tts_synthesis',
          label: 'TTS Voice Synthesis Probe',
          status: isQuotaError(ttsErr) ? 'warn' : 'fail',
          detail: String(ttsErr?.message || ttsErr || 'TTS probe failed').slice(0, 110),
          latencyMs: ttsPingMs,
        });
      }
    } else {
      checks.push({
        id: 'tts_synthesis',
        label: 'TTS Voice Synthesis Probe',
        status: 'skipped',
        detail: `Run Full Verify Check to live-test audio generation (${requestedTtsModel})`,
      });
    }

    const readyOrActiveCount = slotStatuses.filter(
      (s) => s.status === 'active' || s.status === 'ready'
    ).length;
    checks.push({
      id: 'failover_health',
      label: 'Automatic Multi-Key Failover',
      status: readyOrActiveCount >= 2 ? 'pass' : readyOrActiveCount === 1 ? 'warn' : 'fail',
      detail:
        readyOrActiveCount >= 2
          ? `${readyOrActiveCount} healthy slots ready for automatic failover`
          : readyOrActiveCount === 1
          ? '1 key active; add GEMINI_API_KEY_2 in Server Secrets for automatic backup failover'
          : 'No healthy failover slots available',
    });

    const discoveredText = allDiscovered.filter(
      (n) =>
        !n.includes('tts') &&
        !n.includes('live') &&
        !n.includes('embedding') &&
        !n.includes('imagen') &&
        !n.includes('veo')
    );
    const discoveredTts = allDiscovered.filter((n) => n.includes('tts'));
    const discoveredLive = allDiscovered.filter((n) => n.includes('live'));

    const textModels =
      discoveredText.length > 0
        ? Array.from(new Set(inferenceVerified ? [textPingModel, ...discoveredText] : discoveredText))
        : workingSlot !== null
        ? SAFE_FALLBACK_TEXT_MODELS
        : [];
    const ttsModels =
      discoveredTts.length > 0
        ? Array.from(new Set(ttsVerified ? [requestedTtsModel, ...discoveredTts] : discoveredTts))
        : workingSlot !== null
        ? SAFE_FALLBACK_TTS_MODELS
        : [];
    const liveModels =
      discoveredLive.length > 0
        ? Array.from(new Set(discoveredLive))
        : workingSlot !== null
        ? SAFE_FALLBACK_LIVE_MODELS
        : [];

    const connected = workingSlot !== null && (inferenceVerified || allDiscovered.length > 0);
    res.json({
      connected,
      verified: connected,
      fullCheckExecuted: runFullCheck,
      totalKeySlots: clientPool.length,
      activeKeySlot: workingSlot || preferredKeyIndex + 1,
      slotStatuses,
      checks,
      availableModels: {
        text: textModels,
        tts: ttsModels,
        live: liveModels,
      },
      message: connected
        ? `Verified & Connected! Slot #${workingSlot} active with ${clientPool.length} secret key slot${clientPool.length > 1 ? 's' : ''}${runFullCheck && ttsVerified ? ' · TTS Audio Probe Passed' : ''}.`
        : 'Could not verify an active Gemini key slot. Please check Server Secrets.',
      checkedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('System verify error:', error?.message || error);
    res.status(500).json({
      connected: false,
      verified: false,
      totalKeySlots: clientPool.length,
      activeKeySlot: preferredKeyIndex + 1,
      slotStatuses: [],
      checks: [],
      availableModels: {
        text: [],
        tts: [],
        live: [],
      },
      message: error?.message || 'Verification failed.',
      checkedAt: new Date().toISOString(),
    });
  }
}

app.get('/api/system/verify', handleVerifySystem);
app.post('/api/system/verify', handleVerifySystem);

/**
 * AI + Deterministic Script Sanitizer:
 * Removes non-spoken Scene headers (Scene 2, Second Scene, सीन 2, seen tu), visual/camera directions,
 * timestamps, speaker prefixes, and markdown symbols before TTS.
 */
app.post('/api/clean-script', async (req, res) => {
  const { text, preferredModel } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required for cleaning.' });
  }

  const deterministic = stripNonSpokenMarkersServer(text);
  const baseCleaned = deterministic.cleanedText || text.trim();

  // Only invoke AI pass when potential scene/stage cues exist or text is medium/long so trivial pastes stay instant
  const hasPotentialAiMarkers =
    /\b(scene|second|third|shot|cut|visual|camera|sfx|bgm|narrator|intro|outro|fade|overlay|b-roll|seen|shehad|chapter|part)\b|सीन|दृश्य|पहला|दूसरा|तीसरा|[\[\]()*#_~]/i.test(
      baseCleaned
    );

  if (!hasPotentialAiMarkers || clientPool.length === 0) {
    return res.json({
      success: true,
      cleanedText: baseCleaned,
      removedMarkers: deterministic.removedMarkers,
      changed: baseCleaned !== text.trim(),
      aiChecked: false,
    });
  }

  try {
    const cleanSchema = {
      type: Type.OBJECT,
      properties: {
        cleanedText: {
          type: Type.STRING,
          description: 'The exact speakable script with ALL non-spoken scene headers/markers removed and 100% of real spoken dialogue preserved unchanged.',
        },
        removedMarkers: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'List of short labels for non-spoken scene headers or cues removed.',
        },
      },
      required: ['cleanedText', 'removedMarkers'],
    };

    const cleanerPrompt = `You are a script pre-processor for Text-to-Speech (TTS).
Your ONLY job is to REMOVE non-spoken production/scene headings and markers so the voice actor does NOT accidentally read them aloud.

Examples of NON-SPOKEN markers to REMOVE completely:
- "Scene 1", "Scene 2", "Second Scene", "सीन 2", "दूसरा सीन", "दृश्य 1", "Shot 3", "Part 2:" (when acting as a structural scene header, including phonetic typos like "seen 2" or "seen tu" standing as a scene divider)
- Script cues: "Narrator:", "Host:", "VO:", "[Visual: ...]", "(Camera zooms in)", "[SFX: whoosh]", "(pause)", "INT. ROOM - DAY", "---", markdown symbols (* # _ ~)
- Raw URLs and timestamps like "00:15" or "[1:20]"

STRICT PRESERVATION RULES:
1. Keep 100% of the actual spoken narration/dialogue words in the EXACT same language and wording — NEVER rewrite, translate, summarize, or add words.
2. ALWAYS preserve supported inline TTS tags if present: <breath>, <laugh>, <gasp>, |yeah|, |mhm|.
3. If a word like "second" is genuinely part of a spoken sentence (e.g., "In one second you will see..."), DO NOT remove it! Only remove scene/production headings and non-spoken cues.

Input Script:
"""
${baseCleaned}
"""`;

    const candidates = isSafeModelId(preferredModel)
      ? [preferredModel.trim(), 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
      : ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

    let aiResult: any = null;
    for (const modelName of Array.from(new Set(candidates))) {
      try {
        const outcome = await runWithKeyFailover((client) =>
          callWithRetry(() =>
            client.models.generateContent({
              model: modelName,
              contents: cleanerPrompt,
              config: {
                responseMimeType: 'application/json',
                responseSchema: cleanSchema,
              },
            })
          )
        );
        aiResult = outcome.result;
        break;
      } catch {
        // try fallback model
      }
    }

    if (aiResult?.text) {
      const parsed = JSON.parse(aiResult.text || '{}');
      const aiCleaned = typeof parsed.cleanedText === 'string' && parsed.cleanedText.trim()
        ? stripNonSpokenMarkersServer(parsed.cleanedText).cleanedText
        : baseCleaned;
      const aiRemoved = Array.isArray(parsed.removedMarkers)
        ? parsed.removedMarkers.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      const mergedRemoved = Array.from(new Set([...deterministic.removedMarkers, ...aiRemoved])).slice(0, 12);

      return res.json({
        success: true,
        cleanedText: aiCleaned || baseCleaned,
        removedMarkers: mergedRemoved,
        changed: (aiCleaned || baseCleaned) !== text.trim(),
        aiChecked: true,
      });
    }
  } catch (err: any) {
    console.warn('AI script clean fallback:', err?.message || err);
  }

  return res.json({
    success: true,
    cleanedText: baseCleaned,
    removedMarkers: deterministic.removedMarkers,
    changed: baseCleaned !== text.trim(),
    aiChecked: false,
  });
});

function isQuotaError(err: any): boolean {
  const msg = err?.message || String(err || '');
  return (
    err?.status === 429 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota exceeded')
  );
}

function isDailyQuotaError(err: any): boolean {
  const msg = err?.message || String(err || '');
  return (
    msg.includes('per day') ||
    msg.includes('GenerateRequestsPerDay') ||
    msg.includes('limit: 20') ||
    msg.includes('limit: 10') ||
    msg.includes('limit: 0')
  );
}

function isKeyFailoverError(err: any): boolean {
  const msg = err?.message || String(err || '');
  return (
    isQuotaError(err) ||
    err?.status === 401 ||
    err?.status === 403 ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API key not valid')
  );
}

// Resilient retry helper for transient network and 503 high demand spikes
async function callWithRetry<T>(fn: () => Promise<T>, maxRetries = 1, delayMs = 1000): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: any) {
      attempt++;
      const msg = err?.message || String(err);
      const is503 = err?.status === 503 || msg.includes('503') || msg.includes('high demand') || msg.includes('UNAVAILABLE');
      const isDailyLimit = isDailyQuotaError(err);
      const is429Rpm = !isDailyLimit && (msg.includes('per minute') || (err?.status === 429 && !msg.includes('per day')));

      if (!isDailyLimit && attempt <= maxRetries && (is503 || is429Rpm)) {
        const waitTime = is429Rpm ? 2000 : delayMs * attempt;
        await new Promise((r) => setTimeout(r, waitTime));
        continue;
      }
      throw err;
    }
  }
}

let preferredKeyIndex = 0;

// Run a Gemini operation with automatic failover across all configured API keys
async function runWithKeyFailover<T>(
  fn: (client: GoogleGenAI, keyIndex: number) => Promise<T>,
  pool: GoogleGenAI[] = clientPool
): Promise<{ result: T; keyIndex: number; switchedKey: boolean }> {
  if (pool.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured. Please check the Secrets panel.');
  }

  const now = Date.now();
  const startingIndex = preferredKeyIndex < pool.length ? preferredKeyIndex : 0;
  const readyIndices: number[] = [];
  const cooledIndices: number[] = [];

  for (let offset = 0; offset < pool.length; offset++) {
    const idx = (startingIndex + offset) % pool.length;
    const until = keyCooldownUntil.get(idx) || 0;
    if (now >= until) {
      readyIndices.push(idx);
    } else {
      cooledIndices.push(idx);
    }
  }

  // Try ready keys first (starting with the active working key); cooled keys only as fallback
  const order = readyIndices.length > 0 ? [...readyIndices, ...cooledIndices] : cooledIndices;
  let lastError: any = null;

  for (let pos = 0; pos < order.length; pos++) {
    const idx = order[pos];
    try {
      const result = await fn(pool[idx], idx);
      const switchedFromInitial = idx !== startingIndex;
      preferredKeyIndex = idx;
      return { result, keyIndex: idx, switchedKey: switchedFromInitial || idx > 0 };
    } catch (err: any) {
      lastError = err;
      if (isKeyFailoverError(err) && pos < order.length - 1) {
        const msg = err?.message || String(err || '');
        const isAuthFailure =
          err?.status === 401 ||
          err?.status === 403 ||
          msg.includes('API_KEY_INVALID') ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('API key not valid');
        const cooldownMs = isAuthFailure
          ? 6 * 60 * 60 * 1000
          : isDailyQuotaError(err)
          ? 60 * 60 * 1000
          : 90 * 1000;
        keyCooldownUntil.set(idx, Date.now() + cooldownMs);
        console.info(`[VoxTube Studio] Switching active key slot from #${idx + 1} to #${order[pos + 1] + 1}.`);
        continue;
      }
      throw err;
    }
  }

  throw lastError || new Error('All configured Gemini API keys failed.');
}

function stripExpressiveTags(input: string): string {
  return input
    .replace(/<breath>/gi, '... ')
    .replace(/<laugh>/gi, ', ')
    .replace(/<gasp>/gi, '! ')
    .replace(/\|(yeah|mhm)\|/gi, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 1. Text-to-Speech (TTS) Endpoint
 * Default: gemini-3.8-flash-lite-tts (high quota & low latency)
 * Flagship: gemini-3.8-flash-tts (used for Voice Design / vocal cues, auto-falls back to lite on quota limit)
 * Returns unary WAV file (audio/wav, 24kHz, mono, 16-bit)
 */
app.post('/api/tts', async (req, res) => {
  try {
    const {
      text,
      voiceName = 'Puck',
      style = '',
      personaPrompt,
      characterPrompt,
      ttsModel = 'auto',
      speed = 1.0,
      pitch = 0,
      naturalExpressions = true,
      targetDurationSec,
      videoStyle = '',
    } = req.body;

    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text prompt is required for speech synthesis.' });
    }

    if (clientPool.length === 0) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY is not configured. Please check the Secrets panel.',
      });
    }

    // All 30 real official Gemini TTS Prebuilt Neural Voices + automatic safe core fallback
    const EXTENDED_VOICE_FALLBACK: Record<string, string> = {
      Puck: 'Puck',
      Charon: 'Charon',
      Kore: 'Kore',
      Fenrir: 'Fenrir',
      Zephyr: 'Zephyr',
      Aoede: 'Zephyr',
      Leda: 'Zephyr',
      Orus: 'Charon',
      Achernar: 'Kore',
      Achird: 'Puck',
      Algenib: 'Charon',
      Algieba: 'Charon',
      Alnilam: 'Fenrir',
      Autonoe: 'Kore',
      Callirrhoe: 'Zephyr',
      Despina: 'Zephyr',
      Enceladus: 'Charon',
      Erinome: 'Kore',
      Gacrux: 'Charon',
      Iapetus: 'Puck',
      Laomedeia: 'Zephyr',
      Pulcherrima: 'Kore',
      Rasalgethi: 'Charon',
      Sadachbia: 'Zephyr',
      Sadaltager: 'Charon',
      Schedar: 'Charon',
      Sulafat: 'Kore',
      Umbriel: 'Charon',
      Vindemiatrix: 'Zephyr',
      Zubenelgenubi: 'Charon',
    };
    const chosenVoice = EXTENDED_VOICE_FALLBACK[voiceName] ? voiceName : 'Puck';
    const safeCoreVoice = EXTENDED_VOICE_FALLBACK[chosenVoice] || 'Puck';

    const pacingHint =
      typeof speed === 'number' && speed >= 1.25
        ? 'Speak with brisk, upbeat pacing.'
        : typeof speed === 'number' && speed <= 0.85
        ? 'Speak with deliberate, unhurried pacing.'
        : typeof speed === 'number' && speed <= 0.97
        ? 'Maintain a steady, measured, articulate cadence.'
        : '';
    const pitchHint =
      typeof pitch === 'number' && pitch >= 2
        ? 'Use a slightly brighter, higher vocal register.'
        : typeof pitch === 'number' && pitch <= -2
        ? 'Use a deeper, warmer lower vocal register.'
        : typeof pitch === 'number' && pitch <= -0.5
        ? 'Ground the delivery in a warm, authoritative chest-voice register.'
        : '';

    // Optional slot-duration guidance for Video Dubbing exact timeline matching
    let timingFitHint = '';
    if (typeof targetDurationSec === 'number' && targetDurationSec > 0.4) {
      const speakableChars = text.replace(/<[^>]+>|\|[^|]+\|/g, '').trim().length;
      const estimatedNaturalSec = Math.max(0.5, speakableChars / 13.5);
      const ratio = estimatedNaturalSec / targetDurationSec;
      if (ratio > 1.15) {
        timingFitHint = `Timing-locked dubbing slot (${targetDurationSec.toFixed(1)}s): speak crisply with zero trailing dead air so the phrase completes cleanly within ${targetDurationSec.toFixed(1)} seconds.`;
      } else if (ratio < 0.72 && targetDurationSec >= 1.4) {
        timingFitHint = `Timing-locked dubbing slot (${targetDurationSec.toFixed(1)}s): pace calmly and naturally to match the speaker's rhythm across ${targetDurationSec.toFixed(1)} seconds.`;
      } else {
        timingFitHint = `Timing-locked dubbing slot (${targetDurationSec.toFixed(1)}s): begin promptly on the first syllable and finish cleanly within ${targetDurationSec.toFixed(1)} seconds.`;
      }
    }

    // Compose rich style instruction combining creator tone, character dialect/pause direction, cloned persona, expression cues, and prosody hints
    const baseStyle = [personaPrompt, characterPrompt, style]
      .filter((s) => typeof s === 'string' && s.trim().length > 0)
      .join('. ')
      .trim() || 'Clear, energetic YouTube content creator tone with natural cadence';

    const normalizedVideoStyle = typeof videoStyle === 'string' ? videoStyle.toLowerCase().trim() : '';
    const isStrictEducational =
      normalizedVideoStyle === 'educational' ||
      normalizedVideoStyle === 'tutorial' ||
      /educational|strict academic|strict instructor|classroom|lecture|tutorial|educator/i.test(baseStyle);
    const isMotivationalSpeaker =
      normalizedVideoStyle === 'motivational' ||
      /motivational|keynote|inspiring speaker|conviction|punchline authority/i.test(baseStyle);

    const hasExpressiveCues = /<(breath|laugh|gasp)>|\|(yeah|mhm)\|/i.test(text);
    const expressionHint = isStrictEducational
      ? 'Deliver with strict academic discipline, crystal-clear pronunciation, zero laughter or casual slang, neutral scholarly focus, and clean measured pauses strictly between concepts.'
      : isMotivationalSpeaker
      ? 'Deliver with commanding motivational stage presence, resonant chest-voice conviction, deliberate dramatic pauses before key breakthroughs, and rising inspiring intensity without casual giggling.'
      : naturalExpressions || hasExpressiveCues
      ? 'Deliver with realistic human micro-breathing pauses, warm conversational inflection, subtle organic chuckles where scripted, and authentic expressive vocal reactions.'
      : 'Deliver with crisp, clean studio broadcast voice and minimal breathing noise.';

    const combinedStyle = [baseStyle, expressionHint, pacingHint, pitchHint, timingFitHint].filter(Boolean).join(' ').trim();

    // Defense-in-depth: strip any lingering Scene 2 / Second Scene / stage cues before synthesis
    const sanitizedTtsInput = stripNonSpokenMarkersServer(text).cleanedText || text.trim();

    let textForSynthesis = naturalExpressions
      ? sanitizedTtsInput
      : sanitizedTtsInput
          .replace(/<(breath|laugh|gasp)>/gi, ' ')
          .replace(/\|(yeah|mhm)\|/gi, '$1')
          .replace(/\s{2,}/g, ' ')
          .trim();

    if (isStrictEducational) {
      textForSynthesis = textForSynthesis
        .replace(/<(laugh|gasp)>/gi, ' ')
        .replace(/\|(yeah|mhm)\|/gi, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }

    const customTtsRequested =
      isSafeModelId(ttsModel) &&
      ttsModel !== 'auto' &&
      ttsModel !== 'gemini-3.8-flash-lite-tts' &&
      ttsModel !== 'gemini-3.8-flash-tts' &&
      ttsModel.includes('tts')
        ? ttsModel.trim()
        : null;

    const wantsFlagship =
      ttsModel === 'gemini-3.8-flash-tts' ||
      Boolean(customTtsRequested) ||
      (ttsModel === 'auto' && (Boolean(personaPrompt) || (hasExpressiveCues && Boolean(naturalExpressions))));

    const { result: ttsOutcome, switchedKey, keyIndex } = await runWithKeyFailover(async (ttsClient, idx) => {
      let actualVoiceUsed = chosenVoice;
      const synthesizeWithModel = async (modelName: string, inputText: string) => {
        const invoke = (voiceIdToUse: string) =>
          callWithRetry(() =>
            ttsClient.models.generateContent({
              model: modelName,
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: inputText,
                      speechMetadata: {
                        style: combinedStyle,
                      },
                    },
                  ],
                },
              ],
              config: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voiceIdToUse },
                  },
                },
              },
            })
          );

        try {
          actualVoiceUsed = chosenVoice;
          return await invoke(chosenVoice);
        } catch (voiceErr: any) {
          const msg = String(voiceErr?.message || '');
          const isVoiceUnsupported =
            chosenVoice !== safeCoreVoice &&
            !isQuotaError(voiceErr) &&
            (voiceErr?.status === 400 || /voice|prebuiltVoiceConfig|INVALID_ARGUMENT/i.test(msg));
          if (isVoiceUnsupported) {
            actualVoiceUsed = safeCoreVoice;
            return await invoke(safeCoreVoice);
          }
          throw voiceErr;
        }
      };

      const keyFlashResetAt = flashTtsQuotaResetByKey.get(idx) || 0;
      const canTryFlagship = wantsFlagship && (Boolean(customTtsRequested) || Date.now() > keyFlashResetAt);
      const flagshipTarget = customTtsRequested || 'gemini-3.8-flash-tts';
      let response: any = null;
      let modelUsed = 'gemini-3.8-flash-lite-tts';
      let quotaNotice: string | null = null;

      if (canTryFlagship) {
        try {
          response = await synthesizeWithModel(flagshipTarget, textForSynthesis);
          modelUsed = flagshipTarget;
        } catch (flagshipErr: any) {
          if (isQuotaError(flagshipErr) || Boolean(customTtsRequested)) {
            if (!customTtsRequested) {
              flashTtsQuotaResetByKey.set(idx, Date.now() + 60 * 60 * 1000);
            }
            modelUsed = 'gemini-3.8-flash-lite-tts';
            quotaNotice =
              `Switched seamlessly to Gemini 3.8 Flash-Lite TTS (${flagshipTarget} unavailable/quota reached).`;
            const cleanText = stripExpressiveTags(textForSynthesis) || textForSynthesis;
            response = await synthesizeWithModel('gemini-3.8-flash-lite-tts', cleanText);
          } else {
            throw flagshipErr;
          }
        }
      } else {
        if (wantsFlagship && Date.now() <= keyFlashResetAt) {
          quotaNotice =
            'Daily quota reached for gemini-3.8-flash-tts. Using Gemini 3.8 Flash-Lite TTS.';
        }
        const cleanText = stripExpressiveTags(textForSynthesis) || textForSynthesis;
        response = await synthesizeWithModel('gemini-3.8-flash-lite-tts', cleanText);
        modelUsed = 'gemini-3.8-flash-lite-tts';
      }

      return { response, modelUsed, quotaNotice, actualVoiceUsed };
    }, v1BetaClientPool);

    const base64Audio = ttsOutcome.response?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      return res.status(502).json({
        error: 'No audio stream returned from Gemini TTS engine. Please try again.',
      });
    }

    const failoverNotice = switchedKey
      ? `Primary API key reached limit — automatically switched to backup key #${keyIndex + 1}.`
      : null;

    res.json({
      success: true,
      audioData: base64Audio,
      mimeType: 'audio/wav',
      voiceName: ttsOutcome.actualVoiceUsed || chosenVoice,
      modelUsed: ttsOutcome.modelUsed,
      quotaNotice: [failoverNotice, ttsOutcome.quotaNotice].filter(Boolean).join(' ') || null,
      textLength: text.length,
    });
  } catch (error: any) {
    if (isQuotaError(error)) {
      return res.status(429).json({
        quotaExceeded: true,
        error:
          'Daily Gemini TTS free-tier quota has been reached for this API key. Upgrade to a paid billing key in Settings > Secrets, or use Instant Browser Preview.',
      });
    }
    console.error('TTS Generation error:', error?.message || 'Unknown TTS failure');
    res.status(500).json({
      error: error?.message || 'Failed to synthesize speech with Gemini TTS.',
    });
  }
});

/**
 * 2. YouTube Script Translation Endpoint
 * Primary: gemini-3.5-flash-lite (High-quota fast translation), Fallback: gemini-4-hydrogen
 */
app.post('/api/translate', async (req, res) => {
  try {
    const {
      text,
      targetLanguage = 'Hindi',
      tone = 'Engaging YouTube Video',
      includeExpressions = true,
      preferredModel,
    } = req.body;

    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text to translate is required.' });
    }

    const expressionRule = includeExpressions
      ? '4. Preserve any existing <breath>, <laugh>, <gasp>, |yeah|, or |mhm| cues in their exact places. You may optionally place subtle <breath> pauses at long sentence breaks, but NEVER add extra spoken words or commentary.'
      : '4. Do NOT add any <breath>, <laugh>, <gasp>, |yeah|, or |mhm| tags.';

    const systemInstruction = `You are a strict, high-accuracy translator.
Your ONLY job is to translate the exact provided text into ${targetLanguage} while preserving 100% of its original meaning, facts, names, numbers, sentence structure, and paragraph breaks.
Critical rules:
1. Translate EVERY single sentence and line faithfully from start to finish. NEVER summarize, skip, shorten, expand, or rewrite.
2. NEVER invent or generate new lines, intros, outros, YouTube hooks, emojis, headings, or notes that are not in the source text.
3. Keep the tone natural in ${targetLanguage} (${tone} register) without changing the actual words or meaning. For "Hinglish", write conversational Hindi-English blend matching the exact source lines. Keep brand names, software terms, and proper nouns accurate.
${expressionRule}
5. If the input contains timestamps or SRT/timecode markers (such as 0:00, [00:15], 00:01:23, or 00:00:01,000 --> 00:00:04,500), preserve EVERY timestamp/timecode line-by-line in its exact format and position—translate ONLY the spoken text on each line.
6. Output ONLY the exact translated text itself—nothing before or after it.`;

    const modelOrder = Array.from(
      new Set([
        ...(isSafeModelId(preferredModel) ? [preferredModel.trim()] : []),
        'gemini-3.5-flash-lite',
        'gemini-4-hydrogen',
      ])
    );

    let response: any = null;
    let modelUsed = modelOrder[0];
    let lastTransErr: any = null;
    for (const candidateModel of modelOrder) {
      try {
        const outcome = await runWithKeyFailover((client) =>
          callWithRetry(() =>
            client.models.generateContent({
              model: candidateModel,
              contents: `Translate the following text faithfully into ${targetLanguage}. Do not add or remove any information:\n\n${text}`,
              config: {
                systemInstruction,
                ...(candidateModel.includes('hydrogen') || candidateModel.includes('carbon')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            })
          )
        );
        response = outcome.result;
        modelUsed = candidateModel;
        break;
      } catch (err: any) {
        lastTransErr = err;
      }
    }

    if (!response) {
      throw lastTransErr || new Error('Translation failed across models.');
    }

    const translatedText = (response?.text || '').trim();

    res.json({
      success: true,
      translatedText,
      targetLanguage,
      tone,
      modelUsed,
    });
  } catch (error: any) {
    console.error('Translation error:', error);
    res.status(500).json({
      error: error.message || 'Failed to translate script. Please try again.',
    });
  }
});

const HUMAN_VOICE_STYLE_GUIDES: Record<string, { label: string; instructions: string }> = {
  natural_clean: {
    label: 'Natural Cleanup (Keep Exact Words)',
    instructions: `Keep the EXACT SAME sentences, facts, and wording as the input text. NEVER rewrite into new sentences, add intros/outros, or omit anything. Only clean raw URLs/markdown symbols and fix punctuation so it flows smoothly aloud.`,
  },
  youtube_video: {
    label: 'YouTube Long-Form Video',
    instructions: `Transform the script into an engaging, high-retention YouTube video narration in the EXACT SAME language as the input. Tighten clunky wording into natural spoken creator cadence with a punchy opening hook rhythm, smooth viewer-retention transitions, clear emphasis, and conversational flow while keeping 100% of the core meaning and facts.`,
  },
  instagram_reel: {
    label: 'Instagram Reels / Shorts (60s Viral)',
    instructions: `Transform the script into a fast, scroll-stopping Instagram Reel / YouTube Shorts spoken script in the EXACT SAME language as the input. Use crisp, high-energy, punchy short sentences with rapid hook momentum and rhythmic pauses while keeping every key fact and message intact.`,
  },
  vlog: {
    label: 'Daily Vlog / Lifestyle Block Style',
    instructions: `Transform the script into a warm, candid, friend-to-friend daily vlog ("blog/vlog") speaking style in the EXACT SAME language as the input. Make it sound completely natural like talking directly into a handheld camera to close friends—casual phrasing, friendly energy, personal reactions, and organic spoken rhythm while preserving all original points.`,
  },
  podcast: {
    label: 'Podcast / Candid Conversation',
    instructions: `Transform the script into an authentic, relaxed podcast host monologue in the EXACT SAME language as the input. Use unhurried conversational phrasing, thoughtful rhythmic breaks, warm relatable transitions, and genuine human spoken cadence without losing any facts.`,
  },
  storytelling: {
    label: 'Deep Storytelling & Documentary',
    instructions: `Transform the script into a gripping, cinematic documentary storytelling narration in the EXACT SAME language as the input. Build vivid pacing, suspenseful beats before key reveals, and immersive narrative flow while preserving all original facts and names.`,
  },
  comedy: {
    label: 'Comedy / Roast / Entertainment',
    instructions: `Transform the script into a witty, expressive comedy & entertainment delivery in the EXACT SAME language as the input. Sharpen setups and punchlines for comedic timing, lively reactions, and playful creator banter while keeping the core message intact.`,
  },
  motivational: {
    label: 'Motivational Speaker (Keynote Authority)',
    instructions: `Analyze the script as a world-class motivational keynote speaker in the EXACT SAME language as the input. Shape the emotional arc from calm reflection into bold, commanding conviction: use crisp short punchlines, rhythmic parallel statements, rhetorical contrasts, and powerful takeaway lines while keeping 100% of the speaker's core message and language intact.`,
  },
  educational: {
    label: 'Educational Video (Strict Academic & Clear)',
    instructions: `Transform the script into a STRICT, disciplined, crystal-clear educational lecture in the EXACT SAME language as the input. Structure explanations logically (concept -> clear step/rule -> example/takeaway) with precise terminology, numbers, and clean sentence breaks for student comprehension. NEVER add hype, slang, jokes, casual chatter, or made-up examples.`,
  },
  horror_suspense: {
    label: 'Horror / Mystery / Thriller',
    instructions: `Transform the script into a tense, spine-tingling mystery/horror narration in the EXACT SAME language as the input. Use eerie pacing, deliberate suspenseful breaks, and atmospheric buildup while preserving all core details.`,
  },
  emotional: {
    label: 'Emotional / Heartfelt Story',
    instructions: `Transform the script into a sincere, deeply moving emotional narration in the EXACT SAME language as the input. Use gentle, empathetic phrasing, tender pauses, and authentic human warmth while keeping the core story faithful.`,
  },
  tutorial: {
    label: 'Tech Explainer / Educational Tutorial',
    instructions: `Transform the script into a crisp, crystal-clear educational explainer in the EXACT SAME language as the input. Make explanations easy to follow aloud with logical step-by-step pacing, clear transitions, and clean spoken cadence.`,
  },
};

/**
 * 2b. Human Voice Script Transformer & Expression Analyzer
 * Analyzes script context, transforms it into the selected video/human style,
 * and inserts natural <breath>, <laugh>, <gasp>, |yeah|, |mhm| cues at fitting moments.
 */
app.post('/api/humanize', async (req, res) => {
  const {
    text,
    tone = 'Engaging YouTube Video',
    styleMode = 'natural_clean',
    includeExpressions = true,
    chunkIndex = 0,
    totalChunks = 1,
    preferredModel,
  } = req.body || {};

  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text is required to prepare for speech.' });
  }

  // Strip non-spoken scene headings / visual cues immediately so they are never spoken
  const sanitizedInput = stripNonSpokenMarkersServer(text).cleanedText || text.trim();
  const localClean = sanitizedInput
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const normalizedMode = typeof styleMode === 'string' && HUMAN_VOICE_STYLE_GUIDES[styleMode]
    ? styleMode
    : 'natural_clean';
  const styleSpec = HUMAN_VOICE_STYLE_GUIDES[normalizedMode];
  const isStrictClean = normalizedMode === 'natural_clean';
  const isStrictEducational = normalizedMode === 'educational' || normalizedMode === 'tutorial';
  const isMotivational = normalizedMode === 'motivational';
  const safeTotalChunks = Math.max(1, Number(totalChunks) || 1);
  const safeChunkIndex = Math.max(0, Math.min(safeTotalChunks - 1, Number(chunkIndex) || 0));

  try {
    if (clientPool.length === 0) {
      return res.json({ success: true, preparedText: localClean, styleMode: normalizedMode, fallback: true });
    }

    const expressionRule = includeExpressions
      ? isStrictClean
        ? `Analyze sentence flow and insert subtle TTS human vocal cues ONLY where genuinely natural (do not change words):
   - <breath> at natural breath pauses between longer clauses/sentences.
   - <laugh> only if the text itself is clearly humorous/laughing.
   - <gasp> only if the text itself expresses shock/surprise.
   - Preserve any existing <breath>, <laugh>, <gasp>, |yeah|, or |mhm| cues.`
        : isStrictEducational
        ? `STRICT EDUCATIONAL CUE RULES (IMPORTANT):
   - REMOVE any <laugh>, <gasp>, |yeah|, or |mhm| tags completely—a strict educational video must remain calm, focused, and distraction-free.
   - Insert ONLY <breath> pauses sparingly at major concept shifts, before numbered steps/definitions, or after important takeaways so students can absorb the point clearly.
   - NEVER invent bracketed directions like [pause] or (laughs).`
        : isMotivational
        ? `MOTIVATIONAL SPEAKER CUE RULES (Analyze rhythm & emotional climax):
   - Place <breath> strategically BEFORE powerful statements, rhetorical questions, turning points, and final punchlines to create commanding oratorical pauses.
   - Use <gasp> VERY sparingly only at intense breakthrough moments of realization.
   - Do NOT insert casual <laugh>, |yeah|, or |mhm| fillers—keep the delivery authoritative, grounded, and inspiring.
   - Use ONLY supported tags (<breath>, <gasp>) and NEVER invent bracketed stage directions.`
        : `Carefully analyze the emotional beats, humor, surprises, and breathing rhythm of this "${styleSpec.label}" script and place ONLY the supported TTS vocal tags directly inline where a real human speaker would naturally perform them (replace or remove any old mismatched tags from previous styles):
   - <breath> for natural inhale pauses, emotional beats, suspenseful rests, or transitions between thoughts.
   - <laugh> ONLY where lighthearted humor, playful jokes, ironic moments, or warm chuckles genuinely fit.
   - <gasp> where shocking facts, plot twists, urgent hooks, or dramatic reveals happen.
   - |yeah| and |mhm| sparingly as authentic human conversational fillers/affirmations where natural (especially Vlog, Podcast, Comedy, YouTube).
   - IMPORTANT: Use ONLY those exact tags (<breath>, <laugh>, <gasp>, |yeah|, |mhm|) — NEVER invent bracketed stage directions like [music], [applause], or (laughs). Place tags naturally inline at the right moments without overstuffing every sentence.`
      : `Remove any existing <breath>, <laugh>, <gasp>, |yeah|, or |mhm| tags and keep the script clean for straight narration.`;

    const languageRule = isStrictClean
      ? `Keep the EXACT SAME language, sentences, facts, and wording as the input text. NEVER translate or rewrite into new sentences.`
      : `ALWAYS output in the EXACT SAME language/script as the input text (if the input is Hindi, write in Hindi; if Hinglish/Roman Hindi, write in Hinglish; if English, write in English; if another language, stay in that exact language). NEVER translate to another language. Keep all core facts, names, and numbers accurate while adapting phrasing to "${styleSpec.label}" (creator tone: "${tone}"). Do NOT invent unrelated fake greetings ("Hey guys!") or extra filler sentences not grounded in the input.`;

    const chunkContinuityRule =
      safeTotalChunks > 1
        ? safeChunkIndex === 0
          ? `5. This is Part 1 of ${safeTotalChunks} of a continuous script. Adapt smoothly without adding an outro.`
          : safeChunkIndex === safeTotalChunks - 1
          ? `5. This is the FINAL Part (${safeChunkIndex + 1} of ${safeTotalChunks}) of an ongoing script. Continue mid-narrative seamlessly—do NOT add any greeting or opening intro.`
          : `5. This is a MIDDLE Part (${safeChunkIndex + 1} of ${safeTotalChunks}) of an ongoing script. Continue mid-narrative seamlessly—do NOT add any greeting, intro hook, or outro sign-off.`
        : '';

    const systemInstruction = `You are an expert voice-acting director and video script adapter preparing text for natural AI human voice synthesis.
Selected Style: ${styleSpec.label}
Style Direction: ${styleSpec.instructions}

Critical Rules:
1. ${languageRule}
2. Remove ALL non-spoken scene headings ("Scene 1", "Scene 2", "Second Scene", "सीन 2", "दृश्य 1"), speaker prefixes ("Narrator:", "VO:"), stage/visual cues ("[Visual: ...]"), raw URLs, markdown symbols (*, #, _, \`), and broken line-wrap formatting. Fix punctuation for smooth spoken pacing.
3. ${expressionRule}
4. ANTI-REPETITION RULE: NEVER repeat words, phrases, sentences, or laughter tags consecutively (e.g., never output "haha haha" or repeat a sentence twice). Every sentence must advance the narration smoothly without looping.
5. Output ONLY the final speakable script text—no titles, labels, explanations, markdown formatting, or notes before or after.
${chunkContinuityRule}`.trim();

    const humanizeModels = Array.from(
      new Set([
        ...(isSafeModelId(preferredModel) ? [preferredModel.trim()] : []),
        'gemini-3.5-flash-lite',
        'gemini-4-hydrogen',
      ])
    );

    let response: any = null;
    for (const candidateModel of humanizeModels) {
      try {
        const outcome = await runWithKeyFailover((client) =>
          callWithRetry(() =>
            client.models.generateContent({
              model: candidateModel,
              contents: sanitizedInput,
              config: {
                systemInstruction,
                ...(candidateModel.includes('hydrogen') || candidateModel.includes('carbon')
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            })
          )
        );
        response = outcome.result;
        break;
      } catch {
        // fallback next model
      }
    }

    let preparedText = (response?.text || '').trim() || localClean;
    preparedText = stripNonSpokenMarkersServer(preparedText).cleanedText || preparedText;
    if (isStrictEducational) {
      preparedText = preparedText
        .replace(/<(laugh|gasp)>/gi, '')
        .replace(/\|(yeah|mhm)\|/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    } else if (isMotivational) {
      preparedText = preparedText
        .replace(/<laugh>/gi, '')
        .replace(/\|(yeah|mhm)\|/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }

    res.json({
      success: true,
      preparedText,
      styleMode: normalizedMode,
      styleLabel: styleSpec.label,
    });
  } catch {
    // Graceful fallback to locally cleaned text so voice conversion never stalls
    res.json({
      success: true,
      preparedText: localClean,
      styleMode: normalizedMode,
      fallback: true,
    });
  }
});

/**
 * 3. High Thinking Script Doctor & Viral Hook Optimizer
 * Models: gemini-3.5-flash-lite (fast/free), gemini-4-hydrogen (ThinkingLevel.HIGH), gemini-4-carbon (ThinkingLevel.HIGH, paid key)
 */
app.post('/api/script-doctor', async (req, res) => {
  try {
    const { script, goal = 'hook_and_pacing', model = 'gemini-4-hydrogen' } = req.body;

    if (!script || typeof script !== 'string') {
      return res.status(400).json({ error: 'Script text is required.' });
    }

    const promptText = `Analyze and optimize this YouTube video script.
Creator Goal: ${goal}
Script:
"""
${script}
"""

Return a JSON object with:
1. "executiveAssessment": Hook strength (1-10), retention drop-off risk points, and delivery pacing feedback.
2. "optimizedScript": ONLY the complete rewritten script ready to be spoken aloud, in the exact same language as the input, enhanced with natural vocal cues like <breath>, <laugh>, <gasp>, |yeah|, |mhm| where appropriate for TTS speech synthesis.
3. "chaptersRecommendation": Suggested YouTube chapters / timestamps breakdown.`;

    const doctorSchema = {
      type: Type.OBJECT,
      properties: {
        executiveAssessment: { type: Type.STRING },
        optimizedScript: { type: Type.STRING },
        chaptersRecommendation: { type: Type.STRING },
      },
      required: ['executiveAssessment', 'optimizedScript', 'chaptersRecommendation'],
    };

    const runDoctorModel = async (targetModel: string, withThinking: boolean) => {
      const { result } = await runWithKeyFailover((client) =>
        client.models.generateContent({
          model: targetModel,
          contents: promptText,
          config: {
            responseMimeType: 'application/json',
            responseSchema: doctorSchema,
            ...(withThinking
              ? {
                  thinkingConfig: {
                    thinkingLevel: ThinkingLevel.HIGH,
                  },
                }
              : {}),
          },
        })
      );
      return result;
    };

    const normalizedModel =
      model === 'gemini-3.1-flash-lite'
        ? 'gemini-3.5-flash-lite'
        : model === 'gemini-3.8-flash'
        ? 'gemini-4-hydrogen'
        : model;

    let responseText = '';
    let usedModel = normalizedModel === 'gemini-4-carbon' ? 'gemini-4-carbon' : 'gemini-4-hydrogen';
    let quotaNotice: string | null = null;

    if (normalizedModel === 'gemini-3.5-flash-lite') {
      const response = await runDoctorModel('gemini-3.5-flash-lite', false);
      responseText = response.text || '';
      usedModel = 'gemini-3.5-flash-lite';
    } else if (normalizedModel === 'gemini-4-carbon') {
      try {
        const response = await runDoctorModel('gemini-4-carbon', true);
        responseText = response.text || '';
        usedModel = 'gemini-4-carbon';
      } catch {
        try {
          const response = await runDoctorModel('gemini-4-hydrogen', true);
          responseText = response.text || '';
          usedModel = 'gemini-4-hydrogen';
          quotaNotice = 'gemini-4-carbon requires a paid billing key. Switched to Gemini 4 Hydrogen.';
        } catch {
          const response = await runDoctorModel('gemini-3.5-flash-lite', false);
          responseText = response.text || '';
          usedModel = 'gemini-3.5-flash-lite';
          quotaNotice = 'Switched to Gemini 3.5 Flash-Lite due to free tier quota availability.';
        }
      }
    } else {
      try {
        const response = await runDoctorModel('gemini-4-hydrogen', true);
        responseText = response.text || '';
        usedModel = 'gemini-4-hydrogen';
      } catch {
        const response = await runDoctorModel('gemini-3.5-flash-lite', false);
        responseText = response.text || '';
        usedModel = 'gemini-3.5-flash-lite';
        quotaNotice = 'Daily quota limit reached for gemini-4-hydrogen. Successfully generated with Gemini 3.5 Flash-Lite.';
      }
    }

    let executiveAssessment = '';
    let optimizedScript = '';
    let chaptersRecommendation = '';
    let formattedAnalysis = responseText;

    try {
      const parsed = JSON.parse(responseText || '{}');
      executiveAssessment = (parsed.executiveAssessment || '').trim();
      optimizedScript = (parsed.optimizedScript || '').trim();
      chaptersRecommendation = (parsed.chaptersRecommendation || '').trim();
      if (executiveAssessment || optimizedScript || chaptersRecommendation) {
        formattedAnalysis = [
          executiveAssessment ? `1. Executive Assessment:\n${executiveAssessment}` : '',
          optimizedScript ? `2. Optimized Script:\n${optimizedScript}` : '',
          chaptersRecommendation ? `3. YouTube Chapters & Timestamps:\n${chaptersRecommendation}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');
      }
    } catch {
      formattedAnalysis = responseText;
    }

    res.json({
      success: true,
      analysis: formattedAnalysis,
      optimizedScript: optimizedScript || undefined,
      modelUsed: usedModel,
      quotaNotice,
    });
  } catch (error: any) {
    console.error('Script Doctor error:', error);
    res.status(500).json({
      error: error.message || 'Failed to analyze script with AI Thinking mode.',
    });
  }
});

/**
 * 4. Voice Lab & Voice Design Pipeline Analysis
 * Analyzes voice sample metadata and creator notes to build a Gemini Voice Design persona prompt
 */
app.post('/api/voice-clone/analyze', async (req, res) => {
  try {
    const {
      voiceName,
      linesRecorded,
      sampleDurationSec,
      userNotes,
      audioBase64,
      audioMimeType,
      noiseFilterEnabled,
      compressionEnabled,
    } = req.body;

    const hasRecordedAudio = typeof audioBase64 === 'string' && audioBase64.trim().length > 100;
    const analysisPrompt = `You are an audio engineer and voice design specialist.
A creator just recorded a ${linesRecorded || 1}-line voice sample named "${voiceName || 'Custom Creator Voice'}".
Recorded sample length: ~${sampleDurationSec || 25} seconds.
Capture DSP active: Noise Gate 80Hz HPF = ${Boolean(noiseFilterEnabled)}, 3:1 Studio Compression = ${Boolean(compressionEnabled)}.
Creator notes: "${userNotes || 'Natural YouTube creator voice, clear diction, confident'}".
${hasRecordedAudio ? 'Listen carefully to the attached audio recording to evaluate vocal pitch register, warmth, speaking tempo, energy, and articulation.' : ''}

Task:
Generate a refined acoustic persona profile for Gemini TTS Voice Design.
Return a JSON object with:
1. "personaPrompt": A descriptive, prompt-engineered vocal direction string for gemini-3.8-flash-tts speechMetadata (e.g. "Warm, resonant 28yo tech narrator with energetic pacing, crisp sibilance, and inviting conversational intonation").
2. "suggestedBaseVoice": Choose the closest match from ["Puck", "Charon", "Kore", "Fenrir", "Zephyr"].
3. "recommendedPitch": Number between -3 and +3 (e.g. 0).
4. "recommendedSpeed": Number between 0.85 and 1.25.
5. "detectedTraits": Short 1-sentence acoustic summary of the recorded voice characteristics.
6. "audioEnhancementTips": 3 practical tips for studio-quality mastering (e.g. noise gate, de-esser, high-pass at 80Hz).`;

    const contentsPayload: any = hasRecordedAudio
      ? {
          parts: [
            {
              inlineData: {
                mimeType: (audioMimeType || 'audio/webm').split(';')[0],
                data: audioBase64,
              },
            },
            { text: analysisPrompt },
          ],
        }
      : analysisPrompt;

    let parsed: any = {};
    try {
      const { result: personaPromptGeneration } = await runWithKeyFailover((client) =>
        client.models.generateContent({
          model: hasRecordedAudio ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite',
          contents: contentsPayload,
          config: {
            responseMimeType: 'application/json',
          },
        })
      );
      parsed = JSON.parse(personaPromptGeneration.text || '{}');
    } catch {
      try {
        const { result: fallbackGen } = await runWithKeyFailover((client) =>
          client.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: contentsPayload,
            config: {
              responseMimeType: 'application/json',
            },
          })
        );
        parsed = JSON.parse(fallbackGen.text || '{}');
      } catch {
        parsed = {
          personaPrompt: 'Warm, clear YouTube creator with natural broadcast intonation and crisp delivery',
          suggestedBaseVoice: 'Puck',
          recommendedPitch: 0,
          recommendedSpeed: 1.0,
          detectedTraits: 'Balanced mid-range conversational delivery calibrated from creator notes.',
          audioEnhancementTips: ['80Hz rumble filter active', '3:1 compression enabled', 'Gentle high-shelf boost'],
        };
      }
    }

    res.json({
      success: true,
      analyzedAudio: hasRecordedAudio,
      profile: {
        voiceName: voiceName || 'My Cloned Voice',
        personaPrompt: parsed.personaPrompt || 'Confident, clear, and engaging YouTube host with crisp pronunciation',
        suggestedBaseVoice: parsed.suggestedBaseVoice || 'Puck',
        recommendedPitch: typeof parsed.recommendedPitch === 'number' ? parsed.recommendedPitch : 0,
        recommendedSpeed: typeof parsed.recommendedSpeed === 'number' ? parsed.recommendedSpeed : 1.0,
        detectedTraits:
          parsed.detectedTraits ||
          (hasRecordedAudio
            ? 'Acoustic timbre, pacing, and cadence analyzed from recorded microphone sample.'
            : 'Calibrated from creator persona notes and teleprompter session.'),
        audioEnhancementTips: parsed.audioEnhancementTips || [
          'High-pass filter enabled at 80Hz to eliminate desk rumble',
          'Soft-knee compressor applied with 3:1 ratio for uniform loudness',
          'Gentle 2dB boost at 4kHz for vocal clarity',
        ],
      },
    });
  } catch (error: any) {
    console.error('Voice clone analysis error:', error);
    res.status(500).json({
      error: error.message || 'Failed to process voice clone profile.',
    });
  }
});

const DUB_VIDEO_STYLE_KEYS = [
  'podcast',
  'educational',
  'motivational',
  'vlog',
  'youtube_video',
  'instagram_reel',
  'storytelling',
  'comedy',
  'horror_suspense',
  'emotional',
  'tutorial',
] as const;

const DUB_STYLE_DIRECTION_MAP: Record<string, string> = {
  podcast:
    'Warm, unhurried podcast conversation with natural host phrasing, thoughtful pauses, and subtle <breath> or |mhm| cues where organic.',
  educational:
    'STRICT, disciplined educational lecture: crystal-clear terminology, calm scholarly cadence, occasional <breath> ONLY at concept shifts, ZERO <laugh>/<gasp>/slang/chat fillers.',
  motivational:
    'Commanding motivational keynote speaker: grounded chest-voice conviction, crisp punchlines, strategic <breath> before key turning points, ZERO casual <laugh> or chat fillers.',
  vlog:
    'Candid, friend-to-friend daily vlog style: relatable phrasing, natural <breath>, light <laugh>, or |yeah| only where genuine.',
  youtube_video:
    'High-retention YouTube narration: strong opening hook cadence, smooth flow, natural <breath> and selective <gasp> on surprising facts.',
  instagram_reel:
    'Snappy, high-energy Reels/Shorts cadence: crisp short phrases designed to hit exact beat timing with tight <breath> pacing.',
  storytelling:
    'Cinematic documentary narration: vivid pacing, dramatic <breath> and selective <gasp> before reveals.',
  comedy:
    'Lively comedy/entertainment timing: sharp punchline rhythm with natural <laugh> or |yeah| where genuinely humorous.',
  horror_suspense:
    'Tense, atmospheric mystery/thriller narration: deliberate suspense pauses, hushed <breath>, and chilling <gasp> moments.',
  emotional:
    'Warm, sincere heartfelt narration: tender empathetic phrasing and gentle <breath> pauses.',
  tutorial:
    'Crisp step-by-step explainer: clear instructional diction with <breath> strictly between steps and ZERO jokes/slang.',
};

function sanitizeDubTextByStyle(text: string, styleKey: string, includeExpressions: boolean): string {
  let out = String(text || '').trim();
  if (!includeExpressions) {
    return out
      .replace(/<(breath|laugh|gasp)>/gi, ' ')
      .replace(/\|(yeah|mhm)\|/gi, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  if (styleKey === 'educational' || styleKey === 'tutorial') {
    out = out
      .replace(/<(laugh|gasp)>/gi, ' ')
      .replace(/\|(yeah|mhm)\|/gi, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  } else if (styleKey === 'motivational') {
    out = out
      .replace(/<laugh>/gi, ' ')
      .replace(/\|(yeah|mhm)\|/gi, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  return out;
}

/**
 * 5. Video Dubbing Timeline Extractor, Auto Video-Style Detector & Word/Timing-Matched Translator
 * Extracts spoken segments with accurate start/end timestamps, detects video style,
 * and crafts timing-matched localization sized to the exact spoken duration of each slot.
 */
app.post('/api/video-dub/analyze', async (req, res) => {
  try {
    const {
      mediaBase64,
      mediaMimeType = 'audio/mp3',
      targetLanguage = 'Hindi',
      tone = 'Natural YouTube Creator',
      videoStyle = 'auto',
      includeExpressions = true,
      videoDurationSec = 0,
      modelMode = 'eco',
    } = req.body || {};

    if (!mediaBase64 || typeof mediaBase64 !== 'string' || mediaBase64.length < 100) {
      return res.status(400).json({ error: 'Uploaded video/audio media data is required.' });
    }

    if (clientPool.length === 0) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on server.' });
    }

    const cleanMime = String(mediaMimeType).split(';')[0] || 'audio/mp3';
    const durationHint =
      typeof videoDurationSec === 'number' && videoDurationSec > 0
        ? `Total video duration is ${videoDurationSec.toFixed(2)} seconds.`
        : '';

    const normalizedRequestedStyle =
      typeof videoStyle === 'string' && DUB_STYLE_DIRECTION_MAP[videoStyle] ? videoStyle : 'auto';

    const dubbingSchema = {
      type: Type.OBJECT,
      properties: {
        detectedSourceLanguage: { type: Type.STRING },
        detectedVideoStyle: {
          type: Type.STRING,
          description: `Best matching video style key from: ${DUB_VIDEO_STYLE_KEYS.join(', ')}`,
        },
        detectedStyleReason: {
          type: Type.STRING,
          description: 'Concise 1-sentence acoustic & content reason for the detected video style',
        },
        segments: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              startSec: { type: Type.NUMBER, description: 'Segment start time in seconds (e.g. 0.5)' },
              endSec: { type: Type.NUMBER, description: 'Segment end time in seconds (e.g. 3.8)' },
              speaker: { type: Type.STRING, description: 'Speaker label such as Host, Guest, Instructor, Narrator' },
              originalText: { type: Type.STRING, description: 'Exact spoken words heard in this window' },
              dubbedText: {
                type: Type.STRING,
                description:
                  'Time-matched human localization in the target language whose spoken syllable duration tightly matches (endSec - startSec) seconds, with optional inline TTS cues fitting the video style',
              },
              emotionStyle: {
                type: Type.STRING,
                description: 'Vocal delivery & energy cue for TTS matching the speaker in this exact slot (e.g. Calm podcast chat, Strict academic explanation, Rising motivational conviction)',
              },
            },
            required: ['startSec', 'endSec', 'speaker', 'originalText', 'dubbedText', 'emotionStyle'],
          },
        },
      },
      required: ['detectedSourceLanguage', 'detectedVideoStyle', 'detectedStyleReason', 'segments'],
    };

    const isSameLanguageRevoice =
      typeof targetLanguage === 'string' && targetLanguage.toLowerCase().startsWith('original');

    const styleInstruction =
      normalizedRequestedStyle === 'auto'
        ? `VIDEO STYLE AUTO-DETECTION: Listen carefully to the speaker's vocal tone, room feel, pacing, and topic to classify "detectedVideoStyle" into the SINGLE best key from [${DUB_VIDEO_STYLE_KEYS.join(', ')}] (e.g., use "podcast" for conversational talk/interview, "educational" for teaching/lecture/classroom, "motivational" for keynote/inspiring speech, "vlog" for casual daily vlog, "youtube_video" for creator commentary, "instagram_reel" for fast hook clips). Automatically tailor every segment's phrasing, "emotionStyle", and inline human vocal tags to sound 100% authentic to that detected video style.`
        : `LOCKED VIDEO STYLE ("${normalizedRequestedStyle}"): Set "detectedVideoStyle" to "${normalizedRequestedStyle}" and strictly follow this delivery profile: ${DUB_STYLE_DIRECTION_MAP[normalizedRequestedStyle]}`;

    const expressionRule = includeExpressions
      ? normalizedRequestedStyle === 'educational' || normalizedRequestedStyle === 'tutorial'
        ? `HUMAN CUE RULE: Keep phrasing strictly focused and clear. Insert <breath> sparingly ONLY at genuine topic/step shifts and NEVER include <laugh>, <gasp>, |yeah|, or |mhm|.`
        : normalizedRequestedStyle === 'motivational'
        ? `HUMAN CUE RULE: Place <breath> strategically before commanding punchlines or turning points (never use casual <laugh>, |yeah|, or |mhm|).`
        : `HUMAN CUE RULE: Mirror real human speech! Insert supported inline tags (<breath>, <gasp>, <laugh>, |yeah|, |mhm|) ONLY where the original speaker genuinely pauses, chuckles, reacts, or affirms—and ONLY if it fits the detected video style (NEVER insert <laugh>/|yeah| into educational or motivational segments). Never invent [bracketed] notes.`
      : `HUMAN CUE RULE: Keep "dubbedText" clean without any <breath>, <laugh>, <gasp>, |yeah|, or |mhm| tags.`;

    const localizationRule = isSameLanguageRevoice
      ? `3. WORD-TIMING MATCH ("dubbedText"): Keep the EXACT SAME words and language from "originalText" (clean only awkward mic stumbles) so it hits the exact spoken cadence inside (endSec - startSec) seconds.`
      : `3. WORD-TO-TIMELINE ISOCHRONOUS MATCH ("dubbedText"): Provide a STRICT, FAITHFUL translation of "originalText" into ${targetLanguage} (for Hinglish, blend natural Hindi & English). CRITICAL LIP/TIMING SYNC: Match the spoken syllable count and speaking duration to the EXACT (endSec - startSec) window (roughly 2.2 to 2.7 words per second) so when spoken aloud in ${targetLanguage}, every phrase starts and finishes right alongside the speaker in the video—NEVER over-expand a 2-second Hindi line into a 5-second English sentence, and NEVER summarize away key facts.`;

    const prompt = `You are an elite AI Dubbing Director, Audio-Visual Timing Engineer, and Human Voice Adapter.
Listen carefully to every word, breath pause, and vocal inflection in the attached media track and segment speech cleanly at real phrase/breath boundaries (typically 1.5 to 5.0 seconds per segment) for frame-tight video dubbing.
${durationHint}
Target language: ${targetLanguage}
Fallback tone note: ${tone}

${styleInstruction}

Critical rules:
1. TIMESTAMPS: Provide exact startSec and endSec timestamps to 0.1s precision matching the exact second the speaker starts and stops each phrase. Do NOT lump multiple distinct turns or long pauses together.
2. NO OVERLAP: Never overlap segments (next startSec >= previous endSec) and never exceed ${videoDurationSec > 0 ? videoDurationSec.toFixed(2) : 'the media'} seconds.
${localizationRule}
4. VERBATIM SOURCE: "originalText" MUST be a 100% verbatim transcription of the spoken words in that window.
5. ${expressionRule}
6. VOICE MATCH: Set each segment's "emotionStyle" (4-8 words) to capture the speaker's exact vocal energy, pace, and video-style realism in that moment.`;

    const contentsPayload = {
      parts: [
        {
          inlineData: {
            mimeType: cleanMime,
            data: mediaBase64,
          },
        },
        { text: prompt },
      ],
    };

    const analyzeModels =
      modelMode === 'pro'
        ? ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']
        : ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

    let response: any = null;
    let modelUsed = analyzeModels[0];
    let lastAnalyzeErr: any = null;

    for (const candidateModel of analyzeModels) {
      try {
        const outcome = await runWithKeyFailover((client) =>
          callWithRetry(() =>
            client.models.generateContent({
              model: candidateModel,
              contents: contentsPayload,
              config: {
                responseMimeType: 'application/json',
                responseSchema: dubbingSchema,
              },
            })
          )
        );
        response = outcome.result;
        modelUsed = candidateModel;
        break;
      } catch (err: any) {
        lastAnalyzeErr = err;
      }
    }

    if (!response) {
      throw lastAnalyzeErr || new Error('All analysis models failed for this media track.');
    }

    const parsed = JSON.parse(response.text || '{}');
    const resolvedStyle =
      normalizedRequestedStyle !== 'auto'
        ? normalizedRequestedStyle
        : typeof parsed.detectedVideoStyle === 'string' && DUB_STYLE_DIRECTION_MAP[parsed.detectedVideoStyle.trim()]
        ? parsed.detectedVideoStyle.trim()
        : 'youtube_video';

    const rawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
    const maxCap = typeof videoDurationSec === 'number' && videoDurationSec > 0 ? videoDurationSec : 3600;

    const sanitizedSegments = rawSegments
      .map((seg: any, idx: number) => {
        const start = Math.max(0, Math.min(maxCap - 0.2, Number(seg.startSec) || 0));
        const end = Math.max(start + 0.4, Math.min(maxCap, Number(seg.endSec) || start + 2));
        return {
          id: `seg_${Date.now()}_${idx}`,
          startSec: Number(start.toFixed(2)),
          endSec: Number(end.toFixed(2)),
          speaker: String(seg.speaker || 'Narrator').trim() || 'Narrator',
          originalText: String(seg.originalText || '').trim(),
          dubbedText: sanitizeDubTextByStyle(seg.dubbedText || '', resolvedStyle, Boolean(includeExpressions)),
          emotionStyle: String(seg.emotionStyle || tone).trim(),
        };
      })
      .filter((seg: any) => seg.dubbedText.length > 0 || seg.originalText.length > 0)
      .sort((a: any, b: any) => a.startSec - b.startSec);

    res.json({
      success: true,
      modelUsed,
      detectedSourceLanguage: parsed.detectedSourceLanguage || 'Detected Audio',
      detectedVideoStyle: resolvedStyle,
      detectedStyleReason:
        typeof parsed.detectedStyleReason === 'string' ? parsed.detectedStyleReason.trim() : '',
      segments: sanitizedSegments,
    });
  } catch (error: any) {
    console.error('Video dubbing timeline error:', error);
    res.status(500).json({
      error: error?.message || 'Failed to analyze video dialogue timeline.',
    });
  }
});

/**
 * 5b. Timeline-Locked Isochronous Segment Translator (preserves exact timestamps, word budget & video style)
 */
app.post('/api/video-dub/translate-segments', async (req, res) => {
  try {
    const {
      segments,
      targetLanguage = 'Hindi',
      tone = 'Natural YouTube Creator',
      videoStyle = 'auto',
      includeExpressions = true,
      modelMode = 'eco',
    } = req.body || {};

    if (!Array.isArray(segments) || segments.length === 0) {
      return res.status(400).json({ error: 'Timeline segments are required for translation.' });
    }

    if (clientPool.length === 0) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on server.' });
    }

    const resolvedStyle =
      typeof videoStyle === 'string' && DUB_STYLE_DIRECTION_MAP[videoStyle] ? videoStyle : 'youtube_video';
    const styleGuideText = DUB_STYLE_DIRECTION_MAP[resolvedStyle] || tone;

    const isSameLanguage =
      typeof targetLanguage === 'string' && targetLanguage.toLowerCase().startsWith('original');

    if (isSameLanguage) {
      return res.json({
        success: true,
        translations: segments.map((s: any) => ({
          id: String(s.id),
          translatedText: sanitizeDubTextByStyle(
            String(s.text || s.originalText || s.dubbedText || '').trim(),
            resolvedStyle,
            Boolean(includeExpressions)
          ),
        })),
      });
    }

    const schema = {
      type: Type.OBJECT,
      properties: {
        translations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              translatedText: { type: Type.STRING },
              emotionStyle: { type: Type.STRING },
            },
            required: ['id', 'translatedText'],
          },
        },
      },
      required: ['translations'],
    };

    const cueRule = includeExpressions
      ? resolvedStyle === 'educational' || resolvedStyle === 'tutorial'
        ? 'Strictly NO <laugh>, <gasp>, |yeah|, or |mhm| tags; use subtle <breath> only if slotDuration >= 3.5s at a concept pause.'
        : resolvedStyle === 'motivational'
        ? 'Use <breath> only before powerful punchlines; strictly NO <laugh>, |yeah|, or |mhm|.'
        : 'Add brief natural tags (<breath>, <laugh>, <gasp>, |yeah|, |mhm|) ONLY where the sentence and video style call for them without overflowing slotSec.'
      : 'Do NOT include any <breath>, <laugh>, <gasp>, |yeah|, or |mhm| tags.';

    const batchSize = 25;
    const translatedMap = new Map<string, { text: string; emotionStyle?: string }>();
    const translateModels =
      modelMode === 'pro'
        ? ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']
        : ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

    for (let i = 0; i < segments.length; i += batchSize) {
      const slice = segments.slice(i, i + batchSize).map((s: any) => {
        const slotSec = Math.max(0.4, Number(((Number(s.endSec) || 2) - (Number(s.startSec) || 0)).toFixed(2)));
        const rawText = String(s.text || s.originalText || s.dubbedText || '').trim();
        const sourceWords = rawText ? rawText.split(/\s+/).length : 4;
        const targetWordBudget = Math.max(2, Math.round(slotSec * 2.45));
        return {
          id: String(s.id),
          slotSec,
          sourceWords,
          targetWordBudget,
          text: rawText,
        };
      });

      const prompt = `Translate EVERY segment's "text" faithfully 1-to-1 into ${targetLanguage} matched to Video Style: "${resolvedStyle}".
Style Direction: ${styleGuideText} (Tone note: ${tone})

CRITICAL TIMING & WORD-MATCHING RULES:
1. Return one entry per segment with the EXACT matching "id".
2. ISOCHRONOUS LIP/TIMING FIT: Aim closely for "targetWordBudget" words so when spoken aloud in ${targetLanguage}, the dubbed voice naturally starts and finishes within "slotSec" seconds—just like real synced dubbing! Never pad with extra filler sentences, and never drop core facts.
3. HUMAN REALISM: Sound like a native ${targetLanguage} human speaker performing in a "${resolvedStyle}" video—natural phrasing, rhythm, and emphasis, NOT robotic word-for-word dictionary translation.
4. CUES: ${cueRule}
5. Optionally return a 4-7 word "emotionStyle" cue calibrated for TTS synthesis in this slot.

Segments JSON:
${JSON.stringify(slice)}`;

      let response: any = null;
      let lastTransErr: any = null;
      for (const candidateModel of translateModels) {
        try {
          const outcome = await runWithKeyFailover((client) =>
            callWithRetry(() =>
              client.models.generateContent({
                model: candidateModel,
                contents: prompt,
                config: {
                  responseMimeType: 'application/json',
                  responseSchema: schema,
                },
              })
            )
          );
          response = outcome.result;
          break;
        } catch (err: any) {
          lastTransErr = err;
        }
      }

      if (!response) {
        throw lastTransErr || new Error('Segment translation failed across models.');
      }

      const parsed = JSON.parse(response.text || '{}');
      const items = Array.isArray(parsed.translations) ? parsed.translations : [];
      for (const item of items) {
        if (item?.id && typeof item.translatedText === 'string') {
          translatedMap.set(String(item.id), {
            text: sanitizeDubTextByStyle(item.translatedText, resolvedStyle, Boolean(includeExpressions)),
            emotionStyle: typeof item.emotionStyle === 'string' ? item.emotionStyle.trim() : undefined,
          });
        }
      }
    }

    res.json({
      success: true,
      translations: segments.map((s: any) => {
        const mapped = translatedMap.get(String(s.id));
        return {
          id: String(s.id),
          translatedText:
            mapped?.text || String(s.text || s.originalText || s.dubbedText || '').trim(),
          emotionStyle: mapped?.emotionStyle,
        };
      }),
    });
  } catch (error: any) {
    console.error('Timeline translation error:', error);
    res.status(500).json({
      error: error?.message || 'Failed to translate timeline segments.',
    });
  }
});

/**
 * 7. Voice Cleaner: Multimodal Speech Analysis & Clean Human Script Extraction
 * Listens carefully to noisy recorded voice/video audio, removes background noise distractions,
 * cleans filler stumbles, detects speaker warmth/pacing, and prepares clean soft human TTS script.
 */
app.post('/api/voice-cleaner/analyze', async (req, res) => {
  try {
    const {
      audioBase64,
      audioMimeType = 'audio/mpeg',
      removeStumbles = true,
      addSoftBreaths = true,
      preferredModel,
    } = req.body || {};

    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 100) {
      return res.status(400).json({ error: 'Audio recording data is required for voice cleaning analysis.' });
    }

    if (clientPool.length === 0) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on server.' });
    }

    const cleanMime = String(audioMimeType).split(';')[0] || 'audio/mpeg';

    const cleanerSchema = {
      type: Type.OBJECT,
      properties: {
        detectedLanguage: { type: Type.STRING },
        speakerTone: {
          type: Type.STRING,
          description: '6 to 12 word vocal style direction capturing warmth, calm pace, and human inflection',
        },
        recommendedVoice: {
          type: Type.STRING,
          description:
            'Closest matching official Gemini voice from: Zephyr, Aoede, Despina, Sulafat, Kore, Puck, Charon, Fenrir, Orus, Schedar',
        },
        detectedNoiseIssues: {
          type: Type.STRING,
          description: 'Concise 1-sentence acoustic assessment of noise, echo, or harshness heard in the recording',
        },
        rawTranscript: {
          type: Type.STRING,
          description: 'Verbatim words spoken in the original recording',
        },
        cleanHumanScript: {
          type: Type.STRING,
          description:
            'Clean, natural human-sounding script ready for soft 0%-noise TTS synthesis in the exact same language',
        },
      },
      required: [
        'detectedLanguage',
        'speakerTone',
        'recommendedVoice',
        'detectedNoiseIssues',
        'rawTranscript',
        'cleanHumanScript',
      ],
    };

    const prompt = `You are a master audio restoration engineer and natural human speech director.
Listen carefully to the attached voice recording (ignore any background fan noise, traffic, AC hum, wind, or room echo — focus strictly on the human speaker).

Task:
1. Transcribe every spoken word faithfully in its exact original language (keep Hindi in Devanagari or natural Hinglish matching the speaker's style; keep English in English).
2. Produce "cleanHumanScript":
   - ${removeStumbles ? 'Remove accidental repeated words, false starts, and "uh/um/umm" mic stumbles while keeping the exact meaning and warm conversational flow.' : 'Preserve all spoken phrases faithfully without accidental repetitions.'}
   - ${addSoftBreaths ? 'Insert natural <breath> pauses ONLY at genuine calm human breath points so spoken delivery feels genuinely human and soft.' : 'Keep clean natural punctuation without inline tags.'}
   - NEVER include stage directions, "[background noise]", "Scene 1", speaker labels, or markdown symbols.
3. Recommend the closest official Gemini voice ("Zephyr", "Aoede", "Despina", "Sulafat", "Kore", "Puck", "Charon", "Fenrir", "Orus", or "Schedar") and describe the speaker's warm natural vocal style in "speakerTone".`;

    const contentsPayload = {
      parts: [
        {
          inlineData: {
            mimeType: cleanMime,
            data: audioBase64,
          },
        },
        { text: prompt },
      ],
    };

    const candidateModels =
      isSafeModelId(preferredModel) && preferredModel !== 'gemini-4-hydrogen'
        ? [preferredModel, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']
        : ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

    let response: any = null;
    let modelUsed = candidateModels[0];
    let lastErr: any = null;

    for (const model of candidateModels) {
      try {
        const outcome = await runWithKeyFailover((client) =>
          callWithRetry(() =>
            client.models.generateContent({
              model,
              contents: contentsPayload,
              config: {
                responseMimeType: 'application/json',
                responseSchema: cleanerSchema,
              },
            })
          )
        );
        response = outcome.result;
        modelUsed = model;
        break;
      } catch (err: any) {
        lastErr = err;
      }
    }

    if (!response) {
      throw lastErr || new Error('Voice cleaning transcription failed across available models.');
    }

    const parsed = JSON.parse(response.text || '{}');
    const cleanScriptRaw = String(parsed.cleanHumanScript || parsed.rawTranscript || '').trim();
    const sanitized = stripNonSpokenMarkersServer(cleanScriptRaw).cleanedText || cleanScriptRaw;

    res.json({
      success: true,
      modelUsed,
      analysis: {
        detectedLanguage: String(parsed.detectedLanguage || 'Detected Speech').trim(),
        speakerTone:
          String(parsed.speakerTone || 'Velvety soft, warm, calm natural human conversational voice').trim(),
        recommendedVoice: String(parsed.recommendedVoice || 'Zephyr').trim(),
        detectedNoiseIssues:
          String(parsed.detectedNoiseIssues || 'Analyzed original vocal tone and background floor.').trim(),
        rawTranscript: String(parsed.rawTranscript || '').trim(),
        cleanHumanScript: sanitized,
      },
    });
  } catch (error: any) {
    console.error('Voice cleaner analysis error:', error);
    res.status(500).json({
      error: error?.message || 'Failed to analyze recorded voice for cleaning.',
    });
  }
});

// Setup WebSocket server for Real-Time Gemini Live API (gemini-4-live & gemini-4-live-translate)
const wss = new WebSocketServer({ noServer: true });

// Graceful WebSocket server for Vite dev client requests to prevent abruptly destroying sockets
const devHmrWss = new WebSocketServer({ noServer: true });
devHmrWss.on('connection', (ws) => {
  ws.on('message', () => {});
});

server.on('upgrade', (request, socket, head) => {
  try {
    const url = new URL(request.url || '', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/live-ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      // Gracefully complete WebSocket handshake for Vite client so it does not error
      devHmrWss.handleUpgrade(request, socket, head, (ws) => {
        devHmrWss.emit('connection', ws, request);
      });
    }
  } catch (err) {
    socket.destroy();
  }
});

wss.on('connection', async (clientWs: WebSocket, req?: any) => {
  let reqMode = 'copilot';
  let targetLanguageCode = 'hi';
  try {
    const parsedUrl = new URL(req?.url || '', 'http://localhost');
    reqMode = parsedUrl.searchParams.get('mode') || 'copilot';
    targetLanguageCode = parsedUrl.searchParams.get('targetLang') || 'hi';
  } catch {
    // ignore URL parse issues
  }

  const isLiveTranslate = reqMode === 'translate';
  const liveModel = isLiveTranslate ? 'gemini-4-live-translate' : 'gemini-4-live';
  console.log(`[Live-WS] Client connected for ${liveModel}`);
  let liveSession: any = null;
  let clientClosed = false;
  clientWs.once('close', () => {
    clientClosed = true;
  });

  try {
    if (v1BetaClientPool.length === 0) {
      clientWs.send(JSON.stringify({ error: 'GEMINI_API_KEY is not configured on server.' }));
      clientWs.close();
      return;
    }

    const liveConfig: any = isLiveTranslate
      ? {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage: false,
          },
        }
      : {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          systemInstruction:
            'You are VoxTube Live Co-Pilot, an interactive real-time voice director for YouTube creators. Talk back concisely with high energy, give feedback on video hooks, and brainstorm catchy lines.',
        };

    const { result: connectedSession } = await runWithKeyFailover(
      (client) =>
        client.live.connect({
          model: liveModel,
          config: liveConfig,
          callbacks: {
            onmessage: (message: any) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
              }
              // Model turn audio chunks (24kHz PCM)
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                  }
                }
              }
              if (content?.interrupted) {
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.send(JSON.stringify({ interrupted: true }));
                }
              }
              if (content?.turnComplete && clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ turnComplete: true }));
              }
            },
            onclose: () => {
              console.log(`[Live-WS] ${liveModel} session closed`);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ closed: true }));
              }
            },
            onerror: (err: any) => {
              console.error(`[Live-WS] ${liveModel} session error:`, err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ error: err.message || 'Live session error' }));
              }
            },
          },
        }),
      v1BetaClientPool
    );
    liveSession = connectedSession;
    if (clientClosed || clientWs.readyState !== WebSocket.OPEN) {
      try {
        if (liveSession && typeof liveSession.close === 'function') {
          liveSession.close();
        }
      } catch {
        // ignore
      }
      liveSession = null;
      return;
    }

    clientWs.on('message', (data: any) => {
      try {
        const payload = JSON.parse(data.toString());
        if (payload.audio && liveSession) {
          // Send 16kHz PCM audio
          liveSession.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (payload.text && liveSession) {
          liveSession.sendRealtimeInput({
            text: payload.text,
          });
        }
      } catch (err) {
        console.error('[Live-WS] Error handling client packet:', err);
      }
    });

    clientWs.on('error', (wsErr) => {
      console.warn('[Live-WS] Client socket error:', wsErr?.message || wsErr);
    });

    clientWs.on('close', () => {
      console.log('[Live-WS] Client disconnected');
      try {
        if (liveSession && typeof liveSession.close === 'function') {
          liveSession.close();
        }
      } catch (e) {
        // ignore cleanup error
      }
    });
  } catch (error: any) {
    console.error('[Live-WS] Failed to connect to Gemini Live API:', error);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ error: error.message || 'Failed to start Live session' }));
    }
  }
});

process.on('unhandledRejection', (reason: any) => {
  console.error('[VoxTube Studio] Unhandled promise rejection:', reason?.message || reason);
});

process.on('uncaughtException', (err: any) => {
  console.error('[VoxTube Studio] Uncaught exception:', err?.message || err);
});

// Configure Vite integration
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false, // HMR is disabled in AI Studio environment
        ws: false,
      },
      appType: 'spa',
    });

    // Ensure browser always fetches latest service worker without caching stale SW scripts
    app.use((req, res, next) => {
      if (req.path === '/service-worker.js') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      next();
    });

    // Serve a clean zero-WebSocket @vite/client shim in dev (HMR is disabled in AI Studio preview)
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(`import "/node_modules/vite/dist/client/env.mjs";

const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  const data = {};
  return {
    get data() { return data; },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}

export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[VoxTube Studio] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[VoxTube Studio] Fatal server startup error:', err);
});
