/**
 * VoxTube Studio Audio Utilities
 * Professional audio handling for YouTube speech synthesis and voice cloning
 */

import { createMp3Encoder, createOggEncoder } from 'wasm-media-encoders';

export type AudioExportFormat = 'wav' | 'mp3' | 'ogg';

export const AUDIO_EXPORT_FORMATS: Record<
  AudioExportFormat,
  { label: string; ext: AudioExportFormat; mimeType: string; description: string }
> = {
  wav: {
    label: 'WAV (Lossless)',
    ext: 'wav',
    mimeType: 'audio/wav',
    description: 'Uncompressed 16-bit PCM for Premiere Pro, CapCut & DaVinci',
  },
  mp3: {
    label: 'MP3 (192 kbps)',
    ext: 'mp3',
    mimeType: 'audio/mpeg',
    description: 'Universal lightweight MPEG-1/2 Layer III audio',
  },
  ogg: {
    label: 'OGG (Vorbis)',
    ext: 'ogg',
    mimeType: 'audio/ogg',
    description: 'High-efficiency open-source Vorbis audio stream',
  },
};

export type RoomAmbiencePreset = 'none' | 'studio' | 'small-room' | 'cathedral';
export type AudioDynamicsPreset =
  | 'none'
  | 'silk-soft'
  | 'compressor'
  | 'normalizer'
  | 'podcast-master';

export interface PostProcessingConfig {
  roomAmbience: RoomAmbiencePreset;
  audioDynamics: AudioDynamicsPreset;
  pitchSemitones?: number;
  playbackSpeed?: number;
}

export const ROOM_AMBIENCE_CONFIGS: Record<
  RoomAmbiencePreset,
  { label: string; description: string; duration: number; decay: number; wet: number; dry: number }
> = {
  none: {
    label: 'Dry / Bypass',
    description: 'Pure direct vocal signal with zero room reflection',
    duration: 0,
    decay: 1,
    wet: 0,
    dry: 1,
  },
  studio: {
    label: 'Studio',
    description: 'Tight acoustic vocal booth presence',
    duration: 0.35,
    decay: 3.8,
    wet: 0.14,
    dry: 0.94,
  },
  'small-room': {
    label: 'Small Room',
    description: 'Warm, intimate desk & podcast room reflection',
    duration: 0.7,
    decay: 2.8,
    wet: 0.24,
    dry: 0.88,
  },
  cathedral: {
    label: 'Cathedral',
    description: 'Expansive cinematic hall resonance & tail',
    duration: 2.6,
    decay: 2.0,
    wet: 0.38,
    dry: 0.78,
  },
};

export interface AudioDynamicsPresetConfig {
  label: string;
  description: string;
  threshold: number;
  knee: number;
  ratio: number;
  attack: number;
  release: number;
  makeupGain: number;
  hpfFreq: number;
  warmthDb: number;
  mudCutDb: number;
  deHarshDb: number;
  presenceDb: number;
  deEssDb: number;
  lpfFreq: number;
  normalizePeak: boolean;
}

export const AUDIO_DYNAMICS_CONFIGS: Record<AudioDynamicsPreset, AudioDynamicsPresetConfig> = {
  none: {
    label: 'Natural / Bypass',
    description: 'Uncompressed original dynamic range',
    threshold: 0,
    knee: 0,
    ratio: 1,
    attack: 0.003,
    release: 0.25,
    makeupGain: 1.0,
    hpfFreq: 20,
    warmthDb: 0,
    mudCutDb: 0,
    deHarshDb: 0,
    presenceDb: 0,
    deEssDb: 0,
    lpfFreq: 18000,
    normalizePeak: false,
  },
  'silk-soft': {
    label: 'Silk Soft (Komal / Claude Style)',
    description: 'Velvety soft human warmth, zero harshness/crackle & gentle de-esser',
    threshold: -19,
    knee: 24,
    ratio: 2.2,
    attack: 0.015,
    release: 0.26,
    makeupGain: 1.18,
    hpfFreq: 85,
    warmthDb: 2.2,
    mudCutDb: -1.8,
    deHarshDb: -2.8,
    presenceDb: 0.6,
    deEssDb: -3.2,
    lpfFreq: 8800,
    normalizePeak: true,
  },
  compressor: {
    label: 'Compressor',
    description: 'Punchy YouTube broadcast vocal leveling (4.5:1)',
    threshold: -22,
    knee: 18,
    ratio: 4.5,
    attack: 0.003,
    release: 0.2,
    makeupGain: 1.45,
    hpfFreq: 40,
    warmthDb: 1.0,
    mudCutDb: 0,
    deHarshDb: 0,
    presenceDb: 1.0,
    deEssDb: 0,
    lpfFreq: 16000,
    normalizePeak: false,
  },
  normalizer: {
    label: 'Normalizer',
    description: 'Consistent loudness ceiling (-0.8 dBFS peak)',
    threshold: -14,
    knee: 8,
    ratio: 8.0,
    attack: 0.001,
    release: 0.12,
    makeupGain: 1.3,
    hpfFreq: 20,
    warmthDb: 0.6,
    mudCutDb: 0,
    deHarshDb: 0,
    presenceDb: 0,
    deEssDb: 0,
    lpfFreq: 16000,
    normalizePeak: true,
  },
  'podcast-master': {
    label: 'Podcast Master',
    description: '80Hz rumble cut, clarity boost & broadcast limiting',
    threshold: -20,
    knee: 14,
    ratio: 5.0,
    attack: 0.002,
    release: 0.16,
    makeupGain: 1.5,
    hpfFreq: 80,
    warmthDb: 1.5,
    mudCutDb: -1.0,
    deHarshDb: -1.2,
    presenceDb: 2.2,
    deEssDb: -1.5,
    lpfFreq: 14000,
    normalizePeak: true,
  },
};

function createImpulseResponseBuffer(
  ctx: BaseAudioContext,
  duration: number,
  decay: number
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const impulse = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const white = Math.random() * 2 - 1;
      // Gentle high-frequency damping over the tail for natural warmth
      lp = lp * 0.45 + white * 0.55;
      channelData[i] = lp * Math.pow(1 - t, decay);
    }
  }
  return impulse;
}

const IS_LITTLE_ENDIAN =
  typeof Uint16Array !== 'undefined' &&
  typeof Uint8Array !== 'undefined' &&
  new Uint16Array(new Uint8Array([1, 0]).buffer)[0] === 1;

function buildWavHeaderBytes(dataSize: number, numChannels: number, sampleRate: number): Uint8Array<ArrayBuffer> {
  const headerBuffer = new ArrayBuffer(44);
  const view = new DataView(headerBuffer);
  const blockAlign = numChannels * 2;
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  return new Uint8Array(headerBuffer);
}

function encodeWavPcmChunk(
  channels: Float32Array[],
  numChannels: number,
  startFrame: number,
  frameCount: number
): Uint8Array<ArrayBuffer> {
  const sampleCount = frameCount * numChannels;
  if (IS_LITTLE_ENDIAN) {
    const pcm16 = new Int16Array(sampleCount);
    if (numChannels === 1) {
      const ch0 = channels[0];
      for (let i = 0; i < frameCount; i++) {
        const s = ch0[startFrame + i];
        pcm16[i] = s <= -1 ? -32768 : s >= 1 ? 32767 : s < 0 ? (s * 32768) | 0 : (s * 32767) | 0;
      }
    } else {
      let writeIdx = 0;
      for (let i = 0; i < frameCount; i++) {
        const srcIdx = startFrame + i;
        for (let ch = 0; ch < numChannels; ch++) {
          const s = channels[ch][srcIdx];
          pcm16[writeIdx++] =
            s <= -1 ? -32768 : s >= 1 ? 32767 : s < 0 ? (s * 32768) | 0 : (s * 32767) | 0;
        }
      }
    }
    return new Uint8Array(pcm16.buffer);
  }

  const chunkBuf = new ArrayBuffer(sampleCount * 2);
  const view = new DataView(chunkBuf);
  let byteOffset = 0;
  for (let i = 0; i < frameCount; i++) {
    const srcIdx = startFrame + i;
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][srcIdx]));
      view.setInt16(byteOffset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      byteOffset += 2;
    }
  }
  return new Uint8Array(chunkBuf);
}

const WAV_CHUNK_FRAMES = 65536;

export function encodeAudioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const dataSize = length * numChannels * 2;
  const parts: BlobPart[] = [buildWavHeaderBytes(dataSize, numChannels, sampleRate)];

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  for (let start = 0; start < length; start += WAV_CHUNK_FRAMES) {
    const frameCount = Math.min(WAV_CHUNK_FRAMES, length - start);
    parts.push(encodeWavPcmChunk(channels, numChannels, start, frameCount));
  }

  return new Blob(parts, { type: 'audio/wav' });
}

export async function encodeAudioBufferToWavBlobAsync(buffer: AudioBuffer): Promise<Blob> {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const dataSize = length * numChannels * 2;
  const parts: BlobPart[] = [buildWavHeaderBytes(dataSize, numChannels, sampleRate)];

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let chunkIdx = 0;
  for (let start = 0; start < length; start += WAV_CHUNK_FRAMES) {
    const frameCount = Math.min(WAV_CHUNK_FRAMES, length - start);
    parts.push(encodeWavPcmChunk(channels, numChannels, start, frameCount));
    chunkIdx++;
    if (chunkIdx % 8 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return new Blob(parts, { type: 'audio/wav' });
}

const MP3_SUPPORTED_RATES = [
  8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000,
] as const;

type Mp3OutputSampleRate = (typeof MP3_SUPPORTED_RATES)[number];

function getNearestMp3SampleRate(sampleRate: number): Mp3OutputSampleRate {
  let nearest: Mp3OutputSampleRate = 44100;
  let minDiff = Infinity;
  for (const rate of MP3_SUPPORTED_RATES) {
    const diff = Math.abs(rate - sampleRate);
    if (diff < minDiff) {
      minDiff = diff;
      nearest = rate;
    }
  }
  return nearest;
}

let cachedMp3EncoderPromise: ReturnType<typeof createMp3Encoder> | null = null;
let cachedOggEncoderPromise: ReturnType<typeof createOggEncoder> | null = null;
let wasmEncoderLock: Promise<void> = Promise.resolve();

function withWasmEncoderLock<T>(task: () => Promise<T>): Promise<T> {
  const next = wasmEncoderLock.then(task, task);
  wasmEncoderLock = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function revokeBlobUrlSafely(url?: string | null, delayMs = 15000): void {
  if (!url) return;
  if (delayMs <= 0 || typeof window === 'undefined') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
    return;
  }
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, delayMs);
}

async function encodeMonoFloat32ToMp3Blob(
  monoSamples: Float32Array,
  sampleRate: number,
  bitrate: 32 | 48 | 64 | 96 | 128 | 192 = 64
): Promise<Blob> {
  return withWasmEncoderLock(async () => {
    try {
      if (!cachedMp3EncoderPromise) {
        cachedMp3EncoderPromise = createMp3Encoder();
      }
      const encoder = await cachedMp3EncoderPromise;
      encoder.configure({
        channels: 1,
        sampleRate,
        outputSampleRate: getNearestMp3SampleRate(sampleRate),
        bitrate,
      });

      const chunks: Uint8Array<ArrayBuffer>[] = [];
      const chunkSize = 65536;
      const clampedChunk = new Float32Array(Math.min(chunkSize, Math.max(1, monoSamples.length)));

      let chunkIdx = 0;
      for (let offset = 0; offset < monoSamples.length; offset += chunkSize) {
        const len = Math.min(chunkSize, monoSamples.length - offset);
        for (let i = 0; i < len; i++) {
          clampedChunk[i] = Math.max(-1, Math.min(1, monoSamples[offset + i]));
        }
        const encoded = encoder.encode([
          len === clampedChunk.length ? clampedChunk : clampedChunk.subarray(0, len),
        ]);
        if (encoded.length > 0) {
          chunks.push(new Uint8Array(encoded));
        }
        chunkIdx++;
        if (chunkIdx % 4 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      const finalChunk = encoder.finalize();
      if (finalChunk.length > 0) {
        chunks.push(new Uint8Array(finalChunk));
      }

      return new Blob(chunks, { type: 'audio/mpeg' });
    } catch (err) {
      cachedMp3EncoderPromise = null;
      throw err;
    }
  });
}

export async function parseApiJsonResponse<T = any>(res: Response): Promise<T> {
  const rawText = await res.text();
  if (!rawText) {
    if (!res.ok) {
      throw new Error(`Server returned empty response (HTTP ${res.status}).`);
    }
    return {} as T;
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    if (res.status === 413) {
      throw new Error('Uploaded media chunk is too large for the server limit. Try a smaller video or shorter clip.');
    }
    if (res.status === 502 || res.status === 504) {
      throw new Error('Server timed out while processing media. Please try again with a shorter clip.');
    }
    throw new Error(`Unexpected server response (HTTP ${res.status}). Please try again.`);
  }
}

function getClampedChannelArrays(buffer: AudioBuffer): {
  channels: 1 | 2;
  pcmChannels: Float32Array[];
} {
  const channels: 1 | 2 = buffer.numberOfChannels >= 2 ? 2 : 1;
  const pcmChannels: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const raw = buffer.getChannelData(ch);
    const clamped = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      clamped[i] = Math.max(-1, Math.min(1, raw[i]));
    }
    pcmChannels.push(clamped);
  }
  return { channels, pcmChannels };
}

export async function encodeAudioBufferToMp3Blob(
  buffer: AudioBuffer,
  bitrate: 32 | 48 | 64 | 96 | 128 | 192 = 192
): Promise<Blob> {
  return withWasmEncoderLock(async () => {
    try {
      if (!cachedMp3EncoderPromise) {
        cachedMp3EncoderPromise = createMp3Encoder();
      }
      const encoder = await cachedMp3EncoderPromise;
      const { channels, pcmChannels } = getClampedChannelArrays(buffer);

      encoder.configure({
        channels,
        sampleRate: buffer.sampleRate,
        outputSampleRate: getNearestMp3SampleRate(buffer.sampleRate),
        bitrate,
      });

      const chunks: Uint8Array<ArrayBuffer>[] = [];
      const chunkSize = 65536;
      const totalSamples = pcmChannels[0].length;

      let chunkIdx = 0;
      for (let offset = 0; offset < totalSamples; offset += chunkSize) {
        const end = Math.min(offset + chunkSize, totalSamples);
        const slice = pcmChannels.map((ch) => ch.subarray(offset, end));
        const encoded = encoder.encode(slice);
        if (encoded.length > 0) {
          chunks.push(new Uint8Array(encoded));
        }
        chunkIdx++;
        if (chunkIdx % 4 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      const finalChunk = encoder.finalize();
      if (finalChunk.length > 0) {
        chunks.push(new Uint8Array(finalChunk));
      }

      return new Blob(chunks, { type: 'audio/mpeg' });
    } catch (err) {
      cachedMp3EncoderPromise = null;
      throw err;
    }
  });
}

export async function encodeAudioBufferToOggBlob(buffer: AudioBuffer): Promise<Blob> {
  return withWasmEncoderLock(async () => {
    try {
      if (!cachedOggEncoderPromise) {
        cachedOggEncoderPromise = createOggEncoder();
      }
      const encoder = await cachedOggEncoderPromise;
      const { channels, pcmChannels } = getClampedChannelArrays(buffer);

      encoder.configure({
        channels,
        sampleRate: buffer.sampleRate,
        vbrQuality: 6,
      });

      const chunks: Uint8Array<ArrayBuffer>[] = [];
      const chunkSize = 65536;
      const totalSamples = pcmChannels[0].length;

      let chunkIdx = 0;
      for (let offset = 0; offset < totalSamples; offset += chunkSize) {
        const end = Math.min(offset + chunkSize, totalSamples);
        const slice = pcmChannels.map((ch) => ch.subarray(offset, end));
        const encoded = encoder.encode(slice);
        if (encoded.length > 0) {
          chunks.push(new Uint8Array(encoded));
        }
        chunkIdx++;
        if (chunkIdx % 4 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      const finalChunk = encoder.finalize();
      if (finalChunk.length > 0) {
        chunks.push(new Uint8Array(finalChunk));
      }

      return new Blob(chunks, { type: 'audio/ogg' });
    } catch (err) {
      cachedOggEncoderPromise = null;
      throw err;
    }
  });
}

export function detectAudioMimeType(base64Data: string, explicitMimeType?: string): string {
  if (explicitMimeType) return explicitMimeType;
  if (base64Data.startsWith('UklGR')) return 'audio/wav';
  if (base64Data.startsWith('T2dn')) return 'audio/ogg';
  return 'audio/mpeg';
}

export function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const clean = (base64 || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!clean) {
    throw new Error('Empty audio payload.');
  }
  const binaryString = atob(clean);
  const buffer = new ArrayBuffer(binaryString.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x2000; // 8192 bytes: safe against JS argument-stack limits on all browsers
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

/**
 * Compresses large WAV base64 strings into compact MP3 base64 so Firestore
 * document payloads stay well under the 1 MiB limit without degrading speech clarity.
 */
export async function compressBase64AudioForFirestore(
  base64Data: string,
  maxBase64Chars = 650_000
): Promise<{ audioData: string; audioMimeType: string }> {
  const sourceMime = detectAudioMimeType(base64Data);
  // Short clips (< ~420 KB base64) already fit safely without re-encoding
  if (
    base64Data.length <= Math.min(420_000, maxBase64Chars) ||
    (sourceMime === 'audio/mpeg' && base64Data.length <= maxBase64Chars)
  ) {
    return { audioData: base64Data, audioMimeType: sourceMime };
  }

  const bytes = base64ToUint8Array(base64Data);
  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  const tempCtx = new AudioCtxClass();
  let decodedBuffer: AudioBuffer;
  try {
    decodedBuffer = await tempCtx.decodeAudioData(bytes.buffer.slice(0));
  } finally {
    await tempCtx.close().catch(() => {});
  }

  const candidateBitrates: Array<32 | 48 | 64 | 96> =
    decodedBuffer.duration > 55 ? [64, 48, 32] : [96, 64, 48, 32];

  let encodedBase64 = '';
  for (const bitrate of candidateBitrates) {
    const mp3Blob = await encodeAudioBufferToMp3Blob(decodedBuffer, bitrate);
    const mp3Bytes = new Uint8Array(await mp3Blob.arrayBuffer());
    encodedBase64 = uint8ArrayToBase64(mp3Bytes);
    if (encodedBase64.length <= maxBase64Chars) {
      break;
    }
  }

  return {
    audioData: encodedBase64,
    audioMimeType: 'audio/mpeg',
  };
}

// Convert base64 audio string to an HTML Audio Blob URL with automatic format detection
export function base64ToBlobUrl(base64: string, mimeType?: string): string {
  const resolvedMime = detectAudioMimeType(base64, mimeType);
  const bytes = base64ToUint8Array(base64);
  const blob = new Blob([bytes], { type: resolvedMime });
  return URL.createObjectURL(blob);
}

/**
 * High-quality pitch-preserving WSOLA (Waveform Similarity Overlap-Add) time-stretcher.
 * Allows slowing speech to 0.75x - 0.95x (or speeding up) WITHOUT dropping pitch, changing
 * vocal accent ("लेजा"), or introducing metallic browser crackling ("खरखराहट").
 */
export async function timeStretchAudioBufferWSOLA(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  speed: number
): Promise<AudioBuffer> {
  const safeSpeed = Math.max(0.6, Math.min(2.2, speed));
  if (Math.abs(safeSpeed - 1.0) <= 0.01) {
    return buffer;
  }

  const sampleRate = buffer.sampleRate;
  const numChannels = buffer.numberOfChannels;
  const inputLen = buffer.length;
  const outputLen = Math.max(1, Math.round(inputLen / safeSpeed));

  // ~44ms Hann window (even length -> exact COLA sum of 1.0 at 50% overlap)
  let winSize = Math.round(sampleRate * 0.044);
  if (winSize % 2 !== 0) winSize += 1;
  winSize = Math.max(256, winSize);
  const hopOut = winSize >> 1;
  const maxDelta = Math.max(32, Math.round(sampleRate * 0.011));

  if (inputLen < winSize * 2) {
    return buffer;
  }

  // Precompute Hann window
  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / winSize));
  }

  const outBuffer = ctx.createBuffer(numChannels, outputLen, sampleRate);
  const refInput = buffer.getChannelData(0);

  // Precompute alignment offsets from channel 0 so stereo channels stay phase-locked
  const numFrames = Math.ceil(outputLen / hopOut) + 1;
  const frameInputStarts = new Int32Array(numFrames);
  frameInputStarts[0] = 0;
  let prevInStart = 0;

  for (let f = 1; f < numFrames; f++) {
    const outPos = f * hopOut;
    const nominalIn = Math.round(outPos * safeSpeed);
    const idealContinuation = prevInStart + hopOut;

    if (nominalIn + winSize >= inputLen) {
      frameInputStarts[f] = Math.max(0, inputLen - winSize);
      prevInStart = frameInputStarts[f];
      continue;
    }

    let bestOffset = 0;
    let bestScore = -Infinity;
    const minDelta = Math.max(-maxDelta, -nominalIn);
    const upperDelta = Math.min(maxDelta, inputLen - winSize - nominalIn);

    if (idealContinuation + hopOut <= inputLen) {
      // Normalized cross-correlation on decimated overlap half (step=3) for speed + accuracy
      for (let delta = minDelta; delta <= upperDelta; delta += 2) {
        const candStart = nominalIn + delta;
        let dot = 0;
        let normA = 0;
        let normB = 0;
        for (let i = 0; i < hopOut; i += 3) {
          const a = refInput[idealContinuation + i];
          const b = refInput[candStart + i];
          dot += a * b;
          normA += a * a;
          normB += b * b;
        }
        const denom = Math.sqrt(normA * normB) + 1e-8;
        const corr = dot / denom;
        if (corr > bestScore) {
          bestScore = corr;
          bestOffset = delta;
        }
      }
    }

    const chosen = Math.max(0, Math.min(inputLen - winSize, nominalIn + bestOffset));
    frameInputStarts[f] = chosen;
    prevInStart = chosen;

    if (f % 450 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Overlap-add each channel using matched frame offsets + window norm
  const normWeight = new Float32Array(outputLen);
  for (let f = 0; f < numFrames; f++) {
    const outStart = f * hopOut;
    const usable = Math.min(winSize, outputLen - outStart);
    if (usable <= 0) break;
    for (let i = 0; i < usable; i++) {
      normWeight[outStart + i] += hann[i];
    }
  }

  for (let ch = 0; ch < numChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = outBuffer.getChannelData(ch);
    for (let f = 0; f < numFrames; f++) {
      const outStart = f * hopOut;
      const inStart = frameInputStarts[f];
      const usable = Math.min(winSize, outputLen - outStart, inputLen - inStart);
      if (usable <= 0) break;
      for (let i = 0; i < usable; i++) {
        dst[outStart + i] += src[inStart + i] * hann[i];
      }
      if (f % 600 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    for (let i = 0; i < outputLen; i++) {
      const w = normWeight[i];
      if (w > 0.001) {
        dst[i] = Math.max(-1, Math.min(1, dst[i] / w));
      }
    }
  }

  return outBuffer;
}

export async function applyPostProcessingToAudioBuffer(
  decodedBuffer: AudioBuffer,
  postProcessing: PostProcessingConfig
): Promise<AudioBuffer> {
  const pitchSemitones = postProcessing.pitchSemitones ?? 0;
  const playbackSpeed = postProcessing.playbackSpeed ?? 1.0;
  const hasDsp =
    postProcessing.roomAmbience !== 'none' ||
    postProcessing.audioDynamics !== 'none' ||
    pitchSemitones !== 0 ||
    Math.abs(playbackSpeed - 1.0) > 0.01;

  if (!hasDsp) return decodedBuffer;

  const ambienceCfg = ROOM_AMBIENCE_CONFIGS[postProcessing.roomAmbience];
  const dynamicsCfg = AUDIO_DYNAMICS_CONFIGS[postProcessing.audioDynamics];

  // First time-stretch via pitch-preserving WSOLA so slow speeds (0.75x - 0.95x) NEVER alter speaker accent/pitch!
  let workingBuffer = decodedBuffer;
  if (Math.abs(playbackSpeed - 1.0) > 0.01) {
    const helperCtx = new OfflineAudioContext(
      decodedBuffer.numberOfChannels,
      1,
      decodedBuffer.sampleRate
    );
    workingBuffer = await timeStretchAudioBufferWSOLA(helperCtx, decodedBuffer, playbackSpeed);
    // Yield so temporary WSOLA scratch buffers can be reclaimed before OfflineAudioContext allocation
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const needsAudioGraph =
    postProcessing.roomAmbience !== 'none' ||
    postProcessing.audioDynamics !== 'none' ||
    pitchSemitones !== 0;

  if (!needsAudioGraph) {
    return workingBuffer;
  }

  const pitchFactor = Math.pow(2, pitchSemitones / 12);
  const scaledLength = Math.ceil(workingBuffer.length / Math.max(0.25, pitchFactor));
  const tailSamples = Math.ceil(ambienceCfg.duration * workingBuffer.sampleRate);
  const offlineCtx = new OfflineAudioContext(
    workingBuffer.numberOfChannels,
    Math.max(1, scaledLength + tailSamples),
    workingBuffer.sampleRate
  );

  const source = offlineCtx.createBufferSource();
  source.buffer = workingBuffer;
  source.playbackRate.value = 1.0;
  source.detune.value = pitchSemitones * 100;

  const hpf = offlineCtx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = dynamicsCfg.hpfFreq;

  const warmth = offlineCtx.createBiquadFilter();
  warmth.type = 'lowshelf';
  warmth.frequency.value = 160;
  warmth.gain.value = dynamicsCfg.warmthDb;

  const mudCut = offlineCtx.createBiquadFilter();
  mudCut.type = 'peaking';
  mudCut.frequency.value = 420;
  mudCut.Q.value = 1.2;
  mudCut.gain.value = dynamicsCfg.mudCutDb;

  const deHarsh = offlineCtx.createBiquadFilter();
  deHarsh.type = 'peaking';
  deHarsh.frequency.value = 2800;
  deHarsh.Q.value = 1.5;
  deHarsh.gain.value = dynamicsCfg.deHarshDb;

  const presence = offlineCtx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3500;
  presence.Q.value = 1.0;
  presence.gain.value = dynamicsCfg.presenceDb;

  const deEss = offlineCtx.createBiquadFilter();
  deEss.type = 'peaking';
  deEss.frequency.value = 6100;
  deEss.Q.value = 1.8;
  deEss.gain.value = dynamicsCfg.deEssDb;

  const lpf = offlineCtx.createBiquadFilter();
  lpf.type = 'lowpass';
  const slowSafeCutoff = playbackSpeed < 1.0 ? Math.max(7400, 9600 * playbackSpeed) : 18000;
  lpf.frequency.value = Math.min(dynamicsCfg.lpfFreq, slowSafeCutoff);
  lpf.Q.value = 0.65;

  const compressor = offlineCtx.createDynamicsCompressor();
  compressor.threshold.value = dynamicsCfg.threshold;
  compressor.knee.value = dynamicsCfg.knee;
  compressor.ratio.value = dynamicsCfg.ratio;
  compressor.attack.value = dynamicsCfg.attack;
  compressor.release.value = dynamicsCfg.release;

  const makeupGain = offlineCtx.createGain();
  makeupGain.gain.value = dynamicsCfg.makeupGain;

  const dryGain = offlineCtx.createGain();
  dryGain.gain.value = ambienceCfg.dry;

  source.connect(hpf);
  hpf.connect(warmth);
  warmth.connect(mudCut);
  mudCut.connect(deHarsh);
  deHarsh.connect(presence);
  presence.connect(deEss);
  deEss.connect(lpf);
  lpf.connect(compressor);
  compressor.connect(makeupGain);

  makeupGain.connect(dryGain);
  dryGain.connect(offlineCtx.destination);

  if (ambienceCfg.duration > 0 && ambienceCfg.wet > 0) {
    const convolver = offlineCtx.createConvolver();
    convolver.buffer = createImpulseResponseBuffer(
      offlineCtx,
      ambienceCfg.duration,
      ambienceCfg.decay
    );
    const wetGain = offlineCtx.createGain();
    wetGain.gain.value = ambienceCfg.wet;
    makeupGain.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(offlineCtx.destination);
  }

  source.start(0);
  const outputBuffer = await offlineCtx.startRendering();

  if (dynamicsCfg.normalizePeak) {
    let maxPeak = 0;
    for (let ch = 0; ch < outputBuffer.numberOfChannels; ch++) {
      const data = outputBuffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        const abs = Math.abs(data[i]);
        if (abs > maxPeak) maxPeak = abs;
      }
    }
    if (maxPeak > 0.001) {
      const targetPeak = 0.912; // -0.8 dBFS
      const normFactor = targetPeak / maxPeak;
      for (let ch = 0; ch < outputBuffer.numberOfChannels; ch++) {
        const data = outputBuffer.getChannelData(ch);
        for (let i = 0; i < data.length; i++) {
          data[i] = Math.max(-1, Math.min(1, data[i] * normFactor));
        }
      }
    }
  }

  return outputBuffer;
}

async function decodeBase64ForExport(
  base64Data: string,
  targetSampleRate: number,
  monoOnly: boolean
): Promise<AudioBuffer> {
  const bytes = base64ToUint8Array(base64Data);
  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  let tempCtx: AudioContext;
  try {
    tempCtx = new AudioCtxClass({ sampleRate: targetSampleRate });
  } catch {
    tempCtx = new AudioCtxClass();
  }

  let decoded: AudioBuffer;
  try {
    const arrayBuf =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer
        : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    decoded = await tempCtx.decodeAudioData(arrayBuf as ArrayBuffer);
  } finally {
    await tempCtx.close().catch(() => {});
  }

  // Clamp high hardware rates (48kHz/96kHz) & unnecessary stereo down to crisp 24kHz
  // so long TTS WAV exports use 50%-75% less RAM and never trigger mobile/tab OOM crashes.
  const targetChannels = monoOnly ? 1 : Math.min(2, decoded.numberOfChannels);
  const needsResample = decoded.sampleRate > targetSampleRate;
  const needsDownmix = decoded.numberOfChannels > targetChannels;
  if (!needsResample && !needsDownmix) {
    return decoded;
  }

  const outRate = needsResample ? targetSampleRate : decoded.sampleRate;
  const outLength = Math.max(1, Math.ceil(decoded.duration * outRate));
  const offline = new OfflineAudioContext(targetChannels, outLength, outRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

// Download Audio as .wav, .mp3, or .ogg file, optionally applying Post-Processing DSP presets, pitch, and speed
export async function downloadAudioFile(
  base64Data: string,
  filename = 'voxtube-speech',
  postProcessing?: PostProcessingConfig,
  format: AudioExportFormat = 'wav',
  autoRevoke = true
): Promise<{ blobUrl: string; filename: string }> {
  const cleanBaseName = filename.replace(/\.(wav|mp3|ogg)$/i, '') || 'voxtube-speech';
  const finalFilename = `${cleanBaseName}.${format}`;

  const triggerDownload = (blobUrl: string) => {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = finalFilename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (autoRevoke) {
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }
    return { blobUrl, filename: finalFilename };
  };

  const pitchSemitones = postProcessing?.pitchSemitones ?? 0;
  const playbackSpeed = postProcessing?.playbackSpeed ?? 1.0;
  const hasDsp =
    postProcessing &&
    (postProcessing.roomAmbience !== 'none' ||
      postProcessing.audioDynamics !== 'none' ||
      pitchSemitones !== 0 ||
      Math.abs(playbackSpeed - 1.0) > 0.01);

  const sourceMime = detectAudioMimeType(base64Data);
  const targetMime = AUDIO_EXPORT_FORMATS[format].mimeType;

  // Fast direct bypass only when source container already matches target format and no DSP is active
  if ((!hasDsp || !postProcessing) && sourceMime === targetMime) {
    return triggerDownload(base64ToBlobUrl(base64Data, targetMime));
  }

  const monoOnly = !postProcessing || postProcessing.roomAmbience === 'none';
  let decodedBuffer: AudioBuffer | null = await decodeBase64ForExport(base64Data, 24000, monoOnly);

  let outputBuffer: AudioBuffer | null =
    hasDsp && postProcessing
      ? await applyPostProcessingToAudioBuffer(decodedBuffer, postProcessing)
      : decodedBuffer;
  decodedBuffer = null;

  let outputBlob: Blob;
  if (format === 'mp3') {
    outputBlob = await encodeAudioBufferToMp3Blob(outputBuffer);
  } else if (format === 'ogg') {
    outputBlob = await encodeAudioBufferToOggBlob(outputBuffer);
  } else {
    outputBlob = await encodeAudioBufferToWavBlobAsync(outputBuffer);
  }
  outputBuffer = null;

  const blobUrl = URL.createObjectURL(outputBlob);
  return triggerDownload(blobUrl);
}

// Dual-Buffer Streaming Audio Engine:
// Uses two HTMLAudioElement buffers (activeEl + preloadEl) backed by Blob URLs.
// While activeEl plays chunk N, preloadEl preloads chunk N+1 in the background and
// swaps instantaneously on 'ended' to eliminate crackling and stuttering during playback.
export class StudioAudioEngine {
  private activeEl: HTMLAudioElement | null = null;
  private preloadEl: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private activeSourceNode: MediaElementAudioSourceNode | null = null;
  private preloadSourceNode: MediaElementAudioSourceNode | null = null;
  private hpfNode: BiquadFilterNode | null = null;
  private warmthNode: BiquadFilterNode | null = null;
  private mudCutNode: BiquadFilterNode | null = null;
  private deHarshNode: BiquadFilterNode | null = null;
  private presenceNode: BiquadFilterNode | null = null;
  private deEssNode: BiquadFilterNode | null = null;
  private lpfNode: BiquadFilterNode | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private makeupGainNode: GainNode | null = null;
  private dryGainNode: GainNode | null = null;
  private wetGainNode: GainNode | null = null;
  private convolverNode: ConvolverNode | null = null;
  private gainNode: GainNode | null = null;
  private analyzerNode: AnalyserNode | null = null;
  private convolverConnected = false;

  // Dual-buffer chunk queue state
  private chunkQueue: string[] = [];
  private chunkMimeType: string | undefined = undefined;
  private chunkUrls: (string | null)[] = [];
  private chunkDurations: number[] = [];
  private currentChunkIndex = 0;
  private preloadedChunkIndex = -1;
  private isPlayingState = false;
  private wsolaUrlCache: Map<string, string> = new Map();
  private usingPrestretchedSlowUrl = false;
  private slowStretchGeneration = 0;

  private playbackRate = 1.0;
  private pitchSemitones = 0;
  private volumeValue = 1.0;
  private progressTimer: number | null = null;
  private timeUpdateCb: ((currentTime: number, duration: number) => void) | null = null;
  private endedCb: (() => void) | null = null;

  private postProcessing: PostProcessingConfig = {
    roomAmbience: 'none',
    audioDynamics: 'none',
  };

  private createBufferElement(): HTMLAudioElement {
    const el = new Audio();
    el.preload = 'auto';
    el.volume = this.volumeValue;
    return el;
  }

  private ensureBuffers(): { active: HTMLAudioElement; preload: HTMLAudioElement } {
    if (!this.activeEl) {
      this.activeEl = this.createBufferElement();
    }
    if (!this.preloadEl) {
      this.preloadEl = this.createBufferElement();
    }
    this.bindBufferEvents();
    return { active: this.activeEl, preload: this.preloadEl };
  }

  private bindBufferEvents() {
    if (this.activeEl) {
      this.activeEl.onloadedmetadata = () => {
        const d = this.activeEl?.duration;
        if (d && Number.isFinite(d) && this.currentChunkIndex < this.chunkDurations.length) {
          this.chunkDurations[this.currentChunkIndex] = d;
        }
        this.emitProgress();
      };
      this.activeEl.onended = () => {
        void this.handleActiveChunkEnded();
      };
    }
    if (this.preloadEl) {
      this.preloadEl.onloadedmetadata = () => {
        const d = this.preloadEl?.duration;
        if (d && Number.isFinite(d) && this.preloadedChunkIndex >= 0 && this.preloadedChunkIndex < this.chunkDurations.length) {
          this.chunkDurations[this.preloadedChunkIndex] = d;
        }
        this.emitProgress();
      };
      this.preloadEl.onended = null;
    }
  }

  private getOrCreateChunkUrl(index: number): string | null {
    if (index < 0 || index >= this.chunkQueue.length) return null;
    const existing = this.chunkUrls[index];
    if (existing) return existing;
    const base64 = this.chunkQueue[index];
    if (!base64) return null;
    try {
      const mime = detectAudioMimeType(base64, this.chunkMimeType);
      const url = base64ToBlobUrl(base64, mime);
      this.chunkUrls[index] = url;
      return url;
    } catch {
      return null;
    }
  }

  private preloadNextChunk(nextIndex: number) {
    if (!this.preloadEl) return;
    if (nextIndex < 0 || nextIndex >= this.chunkQueue.length) {
      this.preloadedChunkIndex = -1;
      this.preloadEl.removeAttribute('src');
      return;
    }
    if (this.preloadedChunkIndex === nextIndex && this.preloadEl.src) {
      return;
    }
    const nextUrl = this.getOrCreateChunkUrl(nextIndex);
    if (!nextUrl) return;
    this.preloadedChunkIndex = nextIndex;
    this.preloadEl.src = nextUrl;
    this.preloadEl.volume = this.volumeValue;
    this.applyPlaybackRateAndPitchTo(this.preloadEl);
    this.preloadEl.load();
  }

  private async handleActiveChunkEnded() {
    const nextIndex = this.currentChunkIndex + 1;
    if (nextIndex < this.chunkQueue.length && this.preloadEl && this.activeEl) {
      // Instantaneous dual-buffer swap: preloaded secondary buffer becomes active
      const prevActive = this.activeEl;
      const nextActive = this.preloadEl;

      if (this.preloadedChunkIndex !== nextIndex) {
        const url = this.getOrCreateChunkUrl(nextIndex);
        if (url) {
          nextActive.src = url;
          nextActive.load();
        }
      }

      this.activeEl = nextActive;
      this.preloadEl = prevActive;
      this.currentChunkIndex = nextIndex;
      this.preloadedChunkIndex = -1;
      this.usingPrestretchedSlowUrl = false;

      // Also swap DSP source references if DSP graph is initialized
      const prevSource = this.activeSourceNode;
      this.activeSourceNode = this.preloadSourceNode;
      this.preloadSourceNode = prevSource;

      this.bindBufferEvents();
      this.applyPlaybackRateAndPitchTo(this.activeEl);
      this.activeEl.volume = this.volumeValue;

      try {
        await this.activeEl.play();
      } catch (err) {
        console.warn('Dual-buffer chunk transition play warning:', err);
        const retryEl = this.activeEl;
        retryEl.addEventListener(
          'canplay',
          () => {
            if (this.isPlayingState && this.activeEl === retryEl) {
              void retryEl.play().catch(() => {});
            }
          },
          { once: true }
        );
      }

      if (this.playbackRate < 0.99 && this.playbackRate >= 0.65 && this.pitchSemitones === 0) {
        void this.maybePrepareSmoothSlowPlayback();
      }

      // Immediately preload chunk N+2 into the newly freed secondary buffer
      this.preloadNextChunk(nextIndex + 1);
      this.emitProgress();
      return;
    }

    // All chunks finished
    this.isPlayingState = false;
    this.stopProgressTimer();
    this.emitProgress();
    if (this.endedCb) this.endedCb();
  }

  private ensureDspGraph() {
    if (this.audioCtx || !this.activeEl || !this.preloadEl) return;
    const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
    try {
      this.audioCtx = new AudioCtxClass({ latencyHint: 'playback' });
    } catch {
      this.audioCtx = new AudioCtxClass();
    }

    this.activeSourceNode = this.audioCtx.createMediaElementSource(this.activeEl);
    this.preloadSourceNode = this.audioCtx.createMediaElementSource(this.preloadEl);
    this.hpfNode = this.audioCtx.createBiquadFilter();
    this.hpfNode.type = 'highpass';

    this.warmthNode = this.audioCtx.createBiquadFilter();
    this.warmthNode.type = 'lowshelf';
    this.warmthNode.frequency.value = 160;
    this.warmthNode.gain.value = 0;

    this.mudCutNode = this.audioCtx.createBiquadFilter();
    this.mudCutNode.type = 'peaking';
    this.mudCutNode.frequency.value = 420;
    this.mudCutNode.Q.value = 1.2;
    this.mudCutNode.gain.value = 0;

    this.deHarshNode = this.audioCtx.createBiquadFilter();
    this.deHarshNode.type = 'peaking';
    this.deHarshNode.frequency.value = 2800;
    this.deHarshNode.Q.value = 1.5;
    this.deHarshNode.gain.value = 0;

    this.presenceNode = this.audioCtx.createBiquadFilter();
    this.presenceNode.type = 'peaking';
    this.presenceNode.frequency.value = 3500;
    this.presenceNode.Q.value = 1.0;

    this.deEssNode = this.audioCtx.createBiquadFilter();
    this.deEssNode.type = 'peaking';
    this.deEssNode.frequency.value = 6100;
    this.deEssNode.Q.value = 1.8;
    this.deEssNode.gain.value = 0;

    this.lpfNode = this.audioCtx.createBiquadFilter();
    this.lpfNode.type = 'lowpass';
    this.lpfNode.frequency.value = this.playbackRate < 1.0 ? Math.max(7400, 9600 * this.playbackRate) : 18000;
    this.lpfNode.Q.value = 0.65;

    this.compressorNode = this.audioCtx.createDynamicsCompressor();
    this.makeupGainNode = this.audioCtx.createGain();
    this.dryGainNode = this.audioCtx.createGain();
    this.wetGainNode = this.audioCtx.createGain();
    this.convolverNode = this.audioCtx.createConvolver();

    this.gainNode = this.audioCtx.createGain();
    this.gainNode.gain.value = 1.0;
    this.analyzerNode = this.audioCtx.createAnalyser();
    this.analyzerNode.fftSize = 128;

    // Connect both primary and secondary buffers to the shared multi-band Silk DSP chain
    this.activeSourceNode.connect(this.hpfNode);
    this.preloadSourceNode.connect(this.hpfNode);
    this.hpfNode.connect(this.warmthNode);
    this.warmthNode.connect(this.mudCutNode);
    this.mudCutNode.connect(this.deHarshNode);
    this.deHarshNode.connect(this.presenceNode);
    this.presenceNode.connect(this.deEssNode);
    this.deEssNode.connect(this.lpfNode);
    this.lpfNode.connect(this.compressorNode);
    this.compressorNode.connect(this.makeupGainNode);

    this.makeupGainNode.connect(this.dryGainNode);
    this.dryGainNode.connect(this.gainNode);

    this.gainNode.connect(this.analyzerNode);
    this.analyzerNode.connect(this.audioCtx.destination);
  }

  public setPostProcessing(config: PostProcessingConfig) {
    this.postProcessing = config;
    const needsDsp =
      config.roomAmbience !== 'none' ||
      config.audioDynamics !== 'none' ||
      this.playbackRate < 1.0;
    if (needsDsp && this.activeEl && this.preloadEl && !this.audioCtx) {
      this.ensureDspGraph();
    }
    if (this.audioCtx) {
      this.applyPostProcessingNodes();
    }
  }

  private applyPostProcessingNodes() {
    if (!this.audioCtx) return;
    const ambienceCfg = ROOM_AMBIENCE_CONFIGS[this.postProcessing.roomAmbience];
    const dynamicsCfg = AUDIO_DYNAMICS_CONFIGS[this.postProcessing.audioDynamics];

    if (this.hpfNode) this.hpfNode.frequency.value = dynamicsCfg.hpfFreq;
    if (this.warmthNode) this.warmthNode.gain.value = dynamicsCfg.warmthDb;
    if (this.mudCutNode) this.mudCutNode.gain.value = dynamicsCfg.mudCutDb;
    if (this.deHarshNode) this.deHarshNode.gain.value = dynamicsCfg.deHarshDb;
    if (this.presenceNode) this.presenceNode.gain.value = dynamicsCfg.presenceDb;
    if (this.deEssNode) this.deEssNode.gain.value = dynamicsCfg.deEssDb;
    if (this.lpfNode) {
      const slowSafeCutoff = this.playbackRate < 1.0 ? Math.max(7400, 9600 * this.playbackRate) : 18000;
      this.lpfNode.frequency.value = Math.min(dynamicsCfg.lpfFreq, slowSafeCutoff);
    }
    if (this.compressorNode) {
      this.compressorNode.threshold.value = dynamicsCfg.threshold;
      this.compressorNode.knee.value = dynamicsCfg.knee;
      this.compressorNode.ratio.value = dynamicsCfg.ratio;
      this.compressorNode.attack.value = dynamicsCfg.attack;
      this.compressorNode.release.value = dynamicsCfg.release;
    }
    if (this.makeupGainNode) this.makeupGainNode.gain.value = dynamicsCfg.makeupGain;
    if (this.dryGainNode) this.dryGainNode.gain.value = ambienceCfg.dry;
    if (this.wetGainNode) this.wetGainNode.gain.value = ambienceCfg.wet;

    if (this.convolverNode && this.makeupGainNode && this.wetGainNode && this.gainNode) {
      if (ambienceCfg.duration > 0 && ambienceCfg.wet > 0) {
        this.convolverNode.buffer = createImpulseResponseBuffer(
          this.audioCtx,
          ambienceCfg.duration,
          ambienceCfg.decay
        );
        if (!this.convolverConnected) {
          this.makeupGainNode.connect(this.convolverNode);
          this.convolverNode.connect(this.wetGainNode);
          this.wetGainNode.connect(this.gainNode);
          this.convolverConnected = true;
        }
      } else if (this.convolverConnected) {
        try {
          this.makeupGainNode.disconnect(this.convolverNode);
          this.convolverNode.disconnect();
          this.wetGainNode.disconnect();
        } catch {
          // ignore
        }
        this.convolverConnected = false;
      }
    }
  }

  private applyPlaybackRateAndPitchTo(el: HTMLAudioElement | null, forceNativeUnityRate = false) {
    if (!el) return;
    if (forceNativeUnityRate && el === this.activeEl && this.usingPrestretchedSlowUrl) {
      el.playbackRate = 1.0;
      return;
    }
    const effectiveRate = Math.max(
      0.5,
      Math.min(2.5, this.playbackRate * Math.pow(2, this.pitchSemitones / 12))
    );
    el.playbackRate = effectiveRate;
    const elAny = el as any;
    const preserve = this.pitchSemitones === 0;
    if ('preservesPitch' in elAny) elAny.preservesPitch = preserve;
    if ('webkitPreservesPitch' in elAny) elAny.webkitPreservesPitch = preserve;

    if (this.lpfNode) {
      const dynamicsCfg = AUDIO_DYNAMICS_CONFIGS[this.postProcessing.audioDynamics];
      const slowSafeCutoff = this.playbackRate < 1.0 ? Math.max(7400, 9600 * this.playbackRate) : 18000;
      this.lpfNode.frequency.value = Math.min(dynamicsCfg.lpfFreq, slowSafeCutoff);
    }
  }

  private applyPlaybackRateAndPitch() {
    this.applyPlaybackRateAndPitchTo(this.activeEl, true);
    this.applyPlaybackRateAndPitchTo(this.preloadEl, false);
  }

  private startProgressTimer() {
    this.stopProgressTimer();
    this.progressTimer = window.setInterval(() => {
      this.emitProgress();
    }, 300);
  }

  private stopProgressTimer() {
    if (this.progressTimer !== null) {
      window.clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  private emitProgress() {
    if (this.timeUpdateCb) {
      this.timeUpdateCb(this.getCurrentTime(), this.getDuration());
    }
  }

  private revokeChunkUrls() {
    for (const url of this.chunkUrls) {
      if (url) URL.revokeObjectURL(url);
    }
    this.chunkUrls = [];
    for (const wUrl of this.wsolaUrlCache.values()) {
      URL.revokeObjectURL(wUrl);
    }
    this.wsolaUrlCache.clear();
    this.usingPrestretchedSlowUrl = false;
  }

  /**
   * Pre-stretches slow playback (0.65x - 0.98x) using pitch-preserving WSOLA so
   * playback at slow speeds NEVER suffers from Chrome's metallic preservesPitch crackling or lag.
   */
  private async maybePrepareSmoothSlowPlayback() {
    const gen = ++this.slowStretchGeneration;
    const chunkIdx = this.currentChunkIndex;
    if (!this.activeEl || this.chunkQueue.length === 0 || chunkIdx < 0 || chunkIdx >= this.chunkQueue.length) {
      this.usingPrestretchedSlowUrl = false;
      this.applyPlaybackRateAndPitch();
      return;
    }

    const base64 = this.chunkQueue[chunkIdx];
    const shouldPrestretch =
      Boolean(base64) &&
      base64.length < 9_000_000 &&
      this.playbackRate < 0.99 &&
      this.playbackRate >= 0.65 &&
      this.pitchSemitones === 0;

    if (!shouldPrestretch) {
      if (this.usingPrestretchedSlowUrl) {
        const wasPlaying = this.isPlayingState && !this.activeEl.paused;
        const oldDur = this.activeEl.duration || 1;
        const ratio = Math.max(0, Math.min(1, (this.activeEl.currentTime || 0) / oldDur));
        const nativeUrl = this.getOrCreateChunkUrl(chunkIdx);
        if (nativeUrl) {
          this.usingPrestretchedSlowUrl = false;
          this.activeEl.src = nativeUrl;
          this.activeEl.load();
          this.applyPlaybackRateAndPitch();
          this.activeEl.addEventListener(
            'loadedmetadata',
            () => {
              if (!this.activeEl || gen !== this.slowStretchGeneration || this.currentChunkIndex !== chunkIdx) return;
              const newDur = this.activeEl.duration || 0;
              if (newDur > 0 && ratio > 0) {
                try {
                  this.activeEl.currentTime = ratio * newDur;
                } catch {
                  // ignore
                }
              }
              if (wasPlaying) void this.activeEl.play().catch(() => {});
            },
            { once: true }
          );
        }
      } else {
        this.applyPlaybackRateAndPitch();
      }
      return;
    }

    const rateKey = `${chunkIdx}:${this.playbackRate.toFixed(2)}`;
    let stretchedUrl = this.wsolaUrlCache.get(rateKey);
    if (!stretchedUrl) {
      try {
        const bytes = base64ToUint8Array(base64);
        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
        let tempCtx: AudioContext;
        try {
          tempCtx = new AudioCtxClass({ sampleRate: 24000 });
        } catch {
          tempCtx = new AudioCtxClass();
        }
        let decoded: AudioBuffer;
        try {
          decoded = await tempCtx.decodeAudioData(bytes.buffer.slice(0));
        } finally {
          await tempCtx.close().catch(() => {});
        }
        if (gen !== this.slowStretchGeneration || this.currentChunkIndex !== chunkIdx || decoded.duration > 600) return;
        const helperCtx = new OfflineAudioContext(
          decoded.numberOfChannels,
          1,
          decoded.sampleRate
        );
        const stretched = await timeStretchAudioBufferWSOLA(helperCtx, decoded, this.playbackRate);
        if (gen !== this.slowStretchGeneration || this.currentChunkIndex !== chunkIdx) return;
        const wavBlob = await encodeAudioBufferToWavBlobAsync(stretched);
        stretchedUrl = URL.createObjectURL(wavBlob);
        // Keep at most 1 pre-stretched WAV Blob in RAM so changing speeds never leaks multi-MB blobs
        for (const [oldKey, oldUrl] of this.wsolaUrlCache.entries()) {
          if (oldKey !== rateKey && oldUrl !== this.activeEl?.src) {
            URL.revokeObjectURL(oldUrl);
            this.wsolaUrlCache.delete(oldKey);
          }
        }
        this.wsolaUrlCache.set(rateKey, stretchedUrl);
      } catch {
        this.usingPrestretchedSlowUrl = false;
        this.applyPlaybackRateAndPitch();
        return;
      }
    }

    if (
      gen !== this.slowStretchGeneration ||
      !this.activeEl ||
      !stretchedUrl ||
      this.currentChunkIndex !== chunkIdx
    ) {
      return;
    }
    if (this.activeEl.src === stretchedUrl) {
      this.usingPrestretchedSlowUrl = true;
      this.activeEl.playbackRate = 1.0;
      return;
    }

    const wasPlaying = this.isPlayingState && !this.activeEl.paused;
    const oldDur = this.activeEl.duration || 1;
    const ratio = Math.max(0, Math.min(1, (this.activeEl.currentTime || 0) / oldDur));

    this.usingPrestretchedSlowUrl = true;
    this.activeEl.src = stretchedUrl;
    this.activeEl.load();
    this.activeEl.playbackRate = 1.0;
    this.activeEl.volume = this.volumeValue;

    const targetEl = this.activeEl;
    targetEl.addEventListener(
      'loadedmetadata',
      () => {
        if (
          !this.activeEl ||
          this.activeEl !== targetEl ||
          gen !== this.slowStretchGeneration ||
          this.currentChunkIndex !== chunkIdx
        ) {
          return;
        }
        const newDur = targetEl.duration || 0;
        if (newDur > 0 && ratio > 0) {
          try {
            targetEl.currentTime = ratio * newDur;
          } catch {
            // ignore
          }
        }
        targetEl.playbackRate = 1.0;
        this.emitProgress();
        if (wasPlaying) {
          void targetEl.play().catch(() => {});
        }
      },
      { once: true }
    );
  }

  public loadAudioChunks(chunks: string[], mimeType?: string) {
    const validChunks = chunks.filter((c) => Boolean(c && c.trim().length > 0));
    const { active } = this.ensureBuffers();
    this.stop();
    this.revokeChunkUrls();
    this.slowStretchGeneration++;

    this.chunkQueue = validChunks;
    this.chunkMimeType = mimeType;
    this.chunkUrls = new Array(validChunks.length).fill(null);
    this.chunkDurations = new Array(validChunks.length).fill(0);
    this.currentChunkIndex = 0;
    this.preloadedChunkIndex = -1;

    if (validChunks.length === 0) {
      if (this.preloadEl) {
        this.preloadEl.removeAttribute('src');
        this.preloadEl.load();
      }
      return;
    }

    try {
      const firstUrl = this.getOrCreateChunkUrl(0);
      if (firstUrl) {
        active.src = firstUrl;
        active.load();
        this.applyPlaybackRateAndPitch();
        active.volume = this.volumeValue;
      }

      // Immediately preload chunk 1 into the secondary buffer, or clear stale src
      if (validChunks.length > 1) {
        this.preloadNextChunk(1);
      } else if (this.preloadEl) {
        this.preloadEl.removeAttribute('src');
        this.preloadEl.load();
      }

      if (
        this.postProcessing.roomAmbience !== 'none' ||
        this.postProcessing.audioDynamics !== 'none' ||
        this.playbackRate < 1.0
      ) {
        this.ensureDspGraph();
        this.applyPostProcessingNodes();
      }
      if (this.playbackRate < 0.99 && this.pitchSemitones === 0 && validChunks.length >= 1) {
        void this.maybePrepareSmoothSlowPlayback();
      }
      this.emitProgress();
    } catch (err) {
      console.error('Dual-buffer audio load error:', err);
    }
  }

  public loadAudio(base64Audio: string) {
    if (!base64Audio) return;
    this.loadAudioChunks([base64Audio]);
  }

  public async play(): Promise<void> {
    const { active } = this.ensureBuffers();
    if (!active.src) return;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
    this.applyPlaybackRateAndPitch();
    this.isPlayingState = true;
    await active.play();
    // Ensure secondary buffer is preloaded while active chunk plays
    this.preloadNextChunk(this.currentChunkIndex + 1);
    this.startProgressTimer();
    this.emitProgress();
  }

  public pause(): void {
    this.isPlayingState = false;
    if (this.activeEl) {
      this.activeEl.pause();
    }
    if (this.preloadEl) {
      this.preloadEl.pause();
    }
    this.stopProgressTimer();
    this.emitProgress();
  }

  public stop(): void {
    this.isPlayingState = false;
    if (this.activeEl) {
      this.activeEl.pause();
      try {
        this.activeEl.currentTime = 0;
      } catch {
        // ignore if media not loaded yet
      }
    }
    if (this.preloadEl) {
      this.preloadEl.pause();
    }
    this.stopProgressTimer();
    this.emitProgress();
  }

  public setVolume(volume0to100: number) {
    const val = Math.max(0, Math.min(100, volume0to100)) / 100;
    this.volumeValue = val;
    if (this.activeEl) this.activeEl.volume = val;
    if (this.preloadEl) this.preloadEl.volume = val;
  }

  public setPlaybackRate(rate: number) {
    this.playbackRate = Math.max(0.5, Math.min(2.5, rate));
    if (this.playbackRate < 1.0 && this.activeEl && this.preloadEl && !this.audioCtx) {
      this.ensureDspGraph();
      this.applyPostProcessingNodes();
    }
    if (this.chunkQueue.length >= 1 && this.pitchSemitones === 0) {
      void this.maybePrepareSmoothSlowPlayback();
    } else {
      this.applyPlaybackRateAndPitch();
    }
  }

  public setPitch(semitones: number) {
    this.pitchSemitones = Math.max(-6, Math.min(6, semitones));
    if (this.chunkQueue.length >= 1) {
      void this.maybePrepareSmoothSlowPlayback();
    } else {
      this.applyPlaybackRateAndPitch();
    }
  }

  public seek(seconds: number) {
    if (isNaN(seconds) || !this.activeEl) return;
    const totalDur = this.getDuration();
    const clamped = Math.max(0, totalDur > 0 ? Math.min(totalDur, seconds) : seconds);

    if (this.chunkQueue.length <= 1) {
      try {
        this.activeEl.currentTime = clamped;
      } catch {
        // ignore
      }
      this.emitProgress();
      return;
    }

    // Locate target chunk across multi-chunk timeline (using average duration for unloaded tail chunks)
    const knownDurations = this.chunkDurations.filter((d) => d > 0);
    const avgKnownDuration =
      knownDurations.length > 0
        ? knownDurations.reduce((sum, d) => sum + d, 0) / knownDurations.length
        : 12;

    let accumulated = 0;
    let targetChunk = 0;
    let offsetInChunk = clamped;
    for (let i = 0; i < this.chunkQueue.length; i++) {
      const d = this.chunkDurations[i] > 0 ? this.chunkDurations[i] : avgKnownDuration;
      if (accumulated + d >= clamped || i === this.chunkQueue.length - 1) {
        targetChunk = i;
        offsetInChunk = Math.max(0, clamped - accumulated);
        break;
      }
      accumulated += d;
    }

    if (targetChunk !== this.currentChunkIndex) {
      const wasPlaying = this.isPlayingState;
      this.activeEl.pause();
      this.usingPrestretchedSlowUrl = false;
      const targetUrl = this.getOrCreateChunkUrl(targetChunk);
      if (targetUrl) {
        this.currentChunkIndex = targetChunk;
        this.activeEl.src = targetUrl;
        this.activeEl.load();
        this.applyPlaybackRateAndPitchTo(this.activeEl);
        this.activeEl.volume = this.volumeValue;
        const activeRef = this.activeEl;
        activeRef.addEventListener(
          'loadedmetadata',
          () => {
            try {
              activeRef.currentTime = offsetInChunk;
            } catch {
              // ignore
            }
          },
          { once: true }
        );
        try {
          activeRef.currentTime = offsetInChunk;
        } catch {
          // ignore
        }
        this.preloadNextChunk(targetChunk + 1);
        if (wasPlaying) {
          void activeRef.play().catch(() => {});
        }
        if (this.playbackRate < 0.99 && this.playbackRate >= 0.65 && this.pitchSemitones === 0) {
          void this.maybePrepareSmoothSlowPlayback();
        }
      }
    } else {
      try {
        this.activeEl.currentTime = offsetInChunk;
      } catch {
        // ignore
      }
    }
    this.emitProgress();
  }

  public getDuration(): number {
    if (this.chunkQueue.length <= 1) {
      const d = this.activeEl?.duration;
      return d && Number.isFinite(d) ? d : 0;
    }
    let knownTotal = 0;
    let knownCount = 0;
    for (let i = 0; i < this.chunkDurations.length; i++) {
      if (this.chunkDurations[i] > 0) {
        knownTotal += this.chunkDurations[i];
        knownCount++;
      }
    }
    if (knownCount === 0) {
      const d = this.activeEl?.duration;
      return d && Number.isFinite(d) ? d : 0;
    }
    // Estimate remaining unloaded chunks using average known chunk duration
    const avgDur = knownTotal / knownCount;
    const remaining = this.chunkQueue.length - knownCount;
    return knownTotal + remaining * avgDur;
  }

  public getCurrentTime(): number {
    const activeTime = this.activeEl?.currentTime;
    const safeActive = activeTime && Number.isFinite(activeTime) ? activeTime : 0;
    if (this.chunkQueue.length <= 1) return safeActive;
    let prior = 0;
    for (let i = 0; i < this.currentChunkIndex; i++) {
      prior += this.chunkDurations[i] || 0;
    }
    return prior + safeActive;
  }

  public onTimeUpdate(cb: (currentTime: number, duration: number) => void) {
    this.timeUpdateCb = cb;
  }

  public onEnded(cb: () => void) {
    this.endedCb = cb;
  }

  public getWaveformData(): Uint8Array {
    if (this.analyzerNode) {
      const dataArray = new Uint8Array(this.analyzerNode.frequencyBinCount);
      this.analyzerNode.getByteFrequencyData(dataArray);
      return dataArray;
    }
    // Lightweight synthetic level bars when playing natively without Web Audio DSP
    if (this.activeEl && !this.activeEl.paused) {
      const data = new Uint8Array(48);
      const t = Date.now() * 0.006;
      for (let i = 0; i < data.length; i++) {
        const wave = 0.35 + Math.abs(Math.sin(i * 0.42 + t) * Math.cos(i * 0.19 - t * 0.8)) * 0.55;
        data[i] = Math.round(wave * 220);
      }
      return data;
    }
    return new Uint8Array(0);
  }

  public destroy() {
    this.stop();
    if (this.activeEl) {
      this.activeEl.src = '';
      this.activeEl = null;
    }
    if (this.preloadEl) {
      this.preloadEl.src = '';
      this.preloadEl = null;
    }
    this.revokeChunkUrls();
    this.chunkQueue = [];
    this.chunkDurations = [];
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}

// Convert Float32Array PCM from mic to 16-bit PCM little-endian Base64 (16kHz for Live API)
export function float32To16BitPcmBase64(inputData: Float32Array): string {
  const pcm16 = new Int16Array(inputData.length);
  for (let i = 0; i < inputData.length; i++) {
    const s = Math.max(-1, Math.min(1, inputData[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// Pre-packaged 10-line YouTube creator voice sample script for the Voice Lab
export const CREATOR_SAMPLE_SCRIPT = [
  "Hey creators, welcome back to another video!",
  "Make sure to smash that like button and subscribe for more content.",
  "Today, we are exploring the future of artificial intelligence in audio.",
  "You'll see how voice synthesis has completely evolved over the past few months.",
  "Notice how clear and expressive my vocal tones are right now.",
  "From high-energy hooks to deep storytelling, pacing is everything.",
  "Let me know in the comments section what you think about this quality.",
  "Every great YouTube video begins with crystal-clear audio narration.",
  "Stay tuned until the very end because I have something huge to show you.",
  "Thanks for watching, and I will see you in the next episode!"
];

export interface TimelineAudioClipInput {
  id: string;
  startSec: number;
  endSec: number;
  audioBase64: string;
  pitchSemitones?: number;
  roomAmbience?: RoomAmbiencePreset;
  audioDynamics?: AudioDynamicsPreset;
}

/**
 * Extracts and compresses audio from an uploaded video file into compact 16kHz mono MP3 base64
 * for fast Gemini multimodal timeline transcription & dubbing localization.
 */
export async function extractVideoAudioForAnalysis(file: File): Promise<{
  audioBase64: string;
  mimeType: string;
  durationSec: number;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtxClass();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }

  const durationSec = decoded.duration;
  if (durationSec > 1500) {
    throw new Error('Media exceeds 25 minutes. Please trim or split into shorter segments to prevent browser memory limits.');
  }

  const targetSampleRate = 16000;
  const targetLength = Math.max(1, Math.ceil(durationSec * targetSampleRate));

  const offline = new OfflineAudioContext(1, targetLength, targetSampleRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  const monoBuffer = await offline.startRendering();

  const mp3Blob = await encodeAudioBufferToMp3Blob(monoBuffer, 64);
  const mp3Bytes = new Uint8Array(await mp3Blob.arrayBuffer());
  return {
    audioBase64: uint8ArrayToBase64(mp3Bytes),
    mimeType: 'audio/mp3',
    durationSec,
  };
}

/**
 * Splits long uploaded videos/audio (up to 25 mins / 5,000+ words) into 4-minute 16kHz mono MP3 windows
 * so Gemini timeline analysis stays accurate and never hits JSON output truncation on long videos.
 */
export async function extractVideoAudioWindowsForAnalysis(
  file: File,
  windowSec = 240
): Promise<{
  totalDurationSec: number;
  windows: Array<{
    startOffsetSec: number;
    durationSec: number;
    audioBase64: string;
    mimeType: string;
  }>;
}> {
  if (file.size > 400 * 1024 * 1024) {
    throw new Error(
      'Video file exceeds 400 MB safe browser memory limit. Please compress or split the video below 400 MB before uploading.'
    );
  }

  let arrayBuffer: ArrayBuffer | null = null;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    throw new Error(
      'Browser memory was insufficient to load this video file. Please try a smaller or more compressed MP4.'
    );
  }

  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtxClass();
  let decoded: AudioBuffer | null = null;
  try {
    // Pass arrayBuffer directly without .slice(0) to avoid doubling peak RAM on large videos
    decoded = await ctx.decodeAudioData(arrayBuffer);
  } catch {
    throw new Error(
      'Could not decode audio from this video inside browser memory. Try converting to H.264/AAC MP4 or splitting under 200 MB.'
    );
  } finally {
    arrayBuffer = null;
    await ctx.close().catch(() => {});
  }

  const totalDurationSec = decoded.duration;
  if (totalDurationSec > 1500) {
    decoded = null;
    throw new Error('Media exceeds 25 minutes. Please trim or split into shorter segments to prevent browser memory limits.');
  }

  const targetSampleRate = 16000;
  let mono16kSamples: Float32Array;
  if (decoded.sampleRate === targetSampleRate && decoded.numberOfChannels === 1) {
    mono16kSamples = new Float32Array(decoded.getChannelData(0));
  } else {
    const fullTargetLen = Math.max(1, Math.ceil(totalDurationSec * targetSampleRate));
    const offline = new OfflineAudioContext(1, fullTargetLen, targetSampleRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const monoBuffer = await offline.startRendering();
    mono16kSamples = new Float32Array(monoBuffer.getChannelData(0));
  }
  // Release huge decoded stereo 48kHz AudioBuffer immediately before window MP3 encoding
  decoded = null;

  const stepSec = Math.max(60, windowSec);
  const stepSamples = stepSec * targetSampleRate;
  const windows: Array<{
    startOffsetSec: number;
    durationSec: number;
    audioBase64: string;
    mimeType: string;
  }> = [];

  for (let startSample = 0; startSample < mono16kSamples.length; startSample += stepSamples) {
    const endSample = Math.min(mono16kSamples.length, startSample + stepSamples);
    const winDur = (endSample - startSample) / targetSampleRate;
    if (winDur < 0.2) break;

    const slice = mono16kSamples.subarray(startSample, endSample);
    const mp3Blob = await encodeMonoFloat32ToMp3Blob(slice, targetSampleRate, 64);
    const mp3Bytes = new Uint8Array(await mp3Blob.arrayBuffer());
    windows.push({
      startOffsetSec: Number((startSample / targetSampleRate).toFixed(2)),
      durationSec: Number(winDur.toFixed(2)),
      audioBase64: uint8ArrayToBase64(mp3Bytes),
      mimeType: 'audio/mp3',
    });

    // Yield to browser UI thread so mobile devices stay responsive during big video extraction
    await new Promise((r) => setTimeout(r, 15));
  }

  return {
    totalDurationSec,
    windows,
  };
}

/**
 * Decodes a base64 audio payload into its duration in seconds.
 */
export async function getBase64AudioDuration(base64Data: string): Promise<number> {
  const bytes = base64ToUint8Array(base64Data);
  // Fast zero-AudioContext RIFF/WAVE header parse so 100+ dubbing segments never hit AudioContext limits
  if (
    bytes.byteLength >= 44 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const byteRate = view.getUint32(28, true);
    if (byteRate > 0) {
      let offset = 12;
      while (offset + 8 <= bytes.byteLength) {
        const chunkSize = view.getUint32(offset + 4, true);
        if (
          bytes[offset] === 0x64 &&
          bytes[offset + 1] === 0x61 &&
          bytes[offset + 2] === 0x74 &&
          bytes[offset + 3] === 0x61
        ) {
          const dataBytes = Math.min(chunkSize, bytes.byteLength - (offset + 8));
          if (dataBytes > 0) return dataBytes / byteRate;
          break;
        }
        offset += 8 + chunkSize + (chunkSize % 2);
      }
    }
  }

  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtxClass();
  try {
    const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
    return decoded.duration;
  } finally {
    await ctx.close().catch(() => {});
  }
}

export interface TimelineSegmentTimingResult {
  rawDurationSec: number;
  fittedDurationSec: number;
  appliedSpeed: number;
}

/**
 * Strips leading and trailing dead digital silence (below -42 dBFS) from synthesized TTS
 * audio so dubbed speech begins precisely on clip.startSec and reflects true spoken length.
 */
function trimAudioBufferSilenceEdges(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  threshold = 0.008
): AudioBuffer {
  const { numberOfChannels, length, sampleRate } = buffer;
  if (length < Math.floor(sampleRate * 0.25)) return buffer;

  let firstActive = -1;
  let lastActive = -1;

  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numberOfChannels; ch++) {
      if (Math.abs(buffer.getChannelData(ch)[i]) >= threshold) {
        firstActive = i;
        break;
      }
    }
    if (firstActive !== -1) break;
  }

  if (firstActive === -1) return buffer;

  for (let i = length - 1; i >= firstActive; i--) {
    for (let ch = 0; ch < numberOfChannels; ch++) {
      if (Math.abs(buffer.getChannelData(ch)[i]) >= threshold) {
        lastActive = i;
        break;
      }
    }
    if (lastActive !== -1) break;
  }

  const prePad = Math.floor(sampleRate * 0.015);
  const postPad = Math.floor(sampleRate * 0.035);
  const startSample = Math.max(0, firstActive - prePad);
  const endSample = Math.min(length, lastActive + postPad);
  const trimmedLen = endSample - startSample;

  // Skip copy if negligible silence was found (< 60ms)
  if (trimmedLen >= length - Math.floor(sampleRate * 0.06) || trimmedLen < Math.floor(sampleRate * 0.15)) {
    return buffer;
  }

  const trimmed = ctx.createBuffer(numberOfChannels, trimmedLen, sampleRate);
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.012), Math.floor(trimmedLen / 4));
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const srcData = buffer.getChannelData(ch);
    const dstData = trimmed.getChannelData(ch);
    dstData.set(srcData.subarray(startSample, endSample));
    for (let f = 0; f < fadeSamples; f++) {
      const ramp = f / Math.max(1, fadeSamples);
      dstData[f] *= ramp;
      dstData[trimmedLen - 1 - f] *= ramp;
    }
  }
  return trimmed;
}

/**
 * Places timeline-synced dubbed audio clips onto a single sample-accurate master track
 * matching the uploaded video duration, trimming dead silence, applying bidirectional
 * auto-speed alignment to fit each [startSec, endSec] slot, and applying per-clip & master DSP.
 */
export async function buildTimelineDubbedAudio(
  clips: TimelineAudioClipInput[],
  totalDurationSec: number,
  autoFitTiming = true,
  masterPostProcessing?: PostProcessingConfig
): Promise<{
  wavBase64: string;
  mimeType: string;
  blobUrl: string;
  durationSec: number;
  segmentTimings: Record<string, TimelineSegmentTimingResult>;
}> {
  const validClips = clips
    .filter((c) => Boolean(c.audioBase64))
    .sort((a, b) => a.startSec - b.startSec);

  const sampleRate = 24000;
  const maxClipEnd = validClips.reduce((acc, c) => Math.max(acc, c.endSec), 0);
  const finalDuration = Math.min(1800, Math.max(1, totalDurationSec || maxClipEnd));
  const totalSamples = Math.ceil(finalDuration * sampleRate);

  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  const tempCtx = new AudioCtxClass();
  const decodedClips: Array<{
    clip: TimelineAudioClipInput;
    buffer: AudioBuffer;
  }> = [];

  try {
    for (let idx = 0; idx < validClips.length; idx++) {
      const clip = validClips[idx];
      try {
        const bytes = base64ToUint8Array(clip.audioBase64);
        let buffer = await tempCtx.decodeAudioData(bytes.buffer.slice(0));
        buffer = trimAudioBufferSilenceEdges(tempCtx, buffer);

        const effectiveClipConfig: PostProcessingConfig = {
          roomAmbience: clip.roomAmbience ?? masterPostProcessing?.roomAmbience ?? 'none',
          audioDynamics: clip.audioDynamics ?? masterPostProcessing?.audioDynamics ?? 'none',
          pitchSemitones: clip.pitchSemitones ?? masterPostProcessing?.pitchSemitones ?? 0,
          playbackSpeed: 1.0,
        };
        if (
          effectiveClipConfig.roomAmbience !== 'none' ||
          effectiveClipConfig.audioDynamics !== 'none' ||
          (effectiveClipConfig.pitchSemitones ?? 0) !== 0
        ) {
          buffer = await applyPostProcessingToAudioBuffer(buffer, effectiveClipConfig);
          buffer = trimAudioBufferSilenceEdges(tempCtx, buffer);
        }

        decodedClips.push({ clip, buffer });
      } catch (clipErr) {
        console.warn(`Skipping corrupted timeline clip #${idx + 1}:`, clipErr);
      }
    }
  } finally {
    await tempCtx.close().catch(() => {});
  }

  if (decodedClips.length === 0) {
    throw new Error('No playable dubbed audio clips could be decoded for timeline export.');
  }

  const offline = new OfflineAudioContext(1, totalSamples, sampleRate);
  const segmentTimings: Record<string, TimelineSegmentTimingResult> = {};

  for (let i = 0; i < decodedClips.length; i++) {
    const { clip, buffer } = decodedClips[i];
    const startAt = Math.max(0, Math.min(finalDuration - 0.05, clip.startSec));
    const nextStart = i + 1 < decodedClips.length ? decodedClips[i + 1].clip.startSec : finalDuration;
    const hardWindow = Math.max(0.35, nextStart - startAt - 0.05);
    const slotWindow = Math.max(0.35, clip.endSec - clip.startSec);
    const targetWindow = Math.min(hardWindow, Math.max(slotWindow, Math.min(hardWindow, slotWindow * 1.12)));

    let rate = 1.0;
    if (autoFitTiming && targetWindow > 0.35) {
      if (buffer.duration > targetWindow) {
        rate = Math.min(1.45, Math.max(1.0, buffer.duration / targetWindow));
      } else if (slotWindow >= 1.3 && buffer.duration < slotWindow * 0.72) {
        rate = Math.max(0.88, Math.min(1.0, buffer.duration / (slotWindow * 0.86)));
      }
    }

    const fittedDurationSec = Math.min(hardWindow, buffer.duration / rate);
    segmentTimings[clip.id] = {
      rawDurationSec: Number(buffer.duration.toFixed(2)),
      fittedDurationSec: Number(fittedDurationSec.toFixed(2)),
      appliedSpeed: Number(rate.toFixed(2)),
    };

    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;

    const clipGain = offline.createGain();
    clipGain.gain.setValueAtTime(1.0, startAt);
    // Cleanly fade out at hardWindow boundary if stretched speech still approaches the next segment
    const naturalEnd = startAt + buffer.duration / rate;
    const hardCutoff = startAt + hardWindow;
    if (naturalEnd > hardCutoff + 0.04 && hardWindow > 0.15) {
      clipGain.gain.setValueAtTime(1.0, Math.max(startAt, hardCutoff - 0.04));
      clipGain.gain.linearRampToValueAtTime(0.0, hardCutoff);
    }

    src.connect(clipGain);
    clipGain.connect(offline.destination);
    src.start(startAt);
    if (naturalEnd > hardCutoff + 0.04) {
      src.stop(Math.min(finalDuration, hardCutoff + 0.01));
    }
  }

  // Release clip buffer references early to keep peak mobile RAM low
  decodedClips.length = 0;

  const masterBuffer = await offline.startRendering();
  // Use crisp 96 kbps MP3 for longer timelines (>40s) to slash RAM usage ~10x and avoid browser crashes
  const useCompactMp3 = finalDuration > 40;
  const outputBlob = useCompactMp3
    ? await encodeAudioBufferToMp3Blob(masterBuffer, 96)
    : encodeAudioBufferToWavBlob(masterBuffer);
  const outputMime = useCompactMp3 ? 'audio/mpeg' : 'audio/wav';
  const outBytes = new Uint8Array(await outputBlob.arrayBuffer());
  const outBase64 = uint8ArrayToBase64(outBytes);
  const blobUrl = URL.createObjectURL(outputBlob);

  return {
    wavBase64: outBase64,
    mimeType: outputMime,
    blobUrl,
    durationSec: finalDuration,
    segmentTimings,
  };
}

/**
 * Splits long scripts (even 5,000+ words) into sentence- and paragraph-aligned chunks
 * sized safely for high-reliability Gemini TTS calls without mid-sentence cuts.
 */
export function splitTextIntoSpeechChunks(text: string, maxChars = 1800): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  const paragraphs = normalized.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

  let current = '';

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const para of paragraphs) {
    if (current && current.length + para.length + 2 <= maxChars) {
      current += '\n\n' + para;
      continue;
    }

    if (para.length <= maxChars) {
      pushCurrent();
      current = para;
      continue;
    }

    // Split oversized paragraph into sentences (supports Hindi '।' as well as '.', '!', '?')
    const sentences = para
      .split(/(?<=[।.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sentence of sentences) {
      if (current && current.length + sentence.length + 1 <= maxChars) {
        current += (current.endsWith('\n') ? '' : ' ') + sentence;
        continue;
      }

      if (sentence.length <= maxChars) {
        pushCurrent();
        current = sentence;
        continue;
      }

      // Split any ultra-long run-on sentence at commas or whitespace
      pushCurrent();
      const words = sentence.split(/\s+/);
      let line = '';
      for (const w of words) {
        if (w.length > maxChars) {
          if (line) {
            chunks.push(line.trim());
            line = '';
          }
          for (let i = 0; i < w.length; i += maxChars) {
            chunks.push(w.slice(i, i + maxChars));
          }
          continue;
        }
        if (line && line.length + w.length + 1 > maxChars) {
          chunks.push(line.trim());
          line = w;
        } else {
          line = line ? `${line} ${w}` : w;
        }
      }
      if (line.trim()) {
        current = line.trim();
      }
    }
  }

  pushCurrent();
  return chunks;
}

/**
 * Seamlessly stitches multiple base64 audio clips into a single continuous audio base64 file
 * using minimal peak RAM (decodes and resamples clip-by-clip, and outputs crisp 128 kbps MP3
 * for longer multi-part sessions so browser tabs never hit out-of-memory limits).
 */
export async function mergeBase64AudioClips(
  base64Clips: string[],
  gapSeconds = 0.22
): Promise<string> {
  const validClips = base64Clips.filter((c) => Boolean(c && c.trim()));
  if (validClips.length === 0) {
    throw new Error('No audio clips to merge.');
  }
  if (validClips.length === 1) {
    return validClips[0];
  }

  // Fast, zero-RAM binary concatenation for MP3 parts (e.g. Firebase 5s auto-synced chunks):
  // MP3 is a frame-based stream, so concatenating MP3 byte buffers directly avoids decoding
  // into huge uncompressed PCM AudioBuffers and avoids WASM re-encoding (prevents mobile OOM crashes).
  const allMp3 = validClips.every((clip) => detectAudioMimeType(clip) === 'audio/mpeg');
  if (allMp3) {
    const byteArrays: Uint8Array<ArrayBuffer>[] = [];
    let totalBytes = 0;
    for (let i = 0; i < validClips.length; i++) {
      try {
        const bytes = base64ToUint8Array(validClips[i]);
        byteArrays.push(bytes);
        totalBytes += bytes.byteLength;
      } catch (clipErr) {
        console.warn(`Skipping unreadable MP3 chunk #${i + 1}:`, clipErr);
      }
    }
    if (byteArrays.length === 0 || totalBytes === 0) {
      throw new Error('Could not read any saved MP3 audio parts.');
    }
    const merged = new Uint8Array(new ArrayBuffer(totalBytes));
    let offset = 0;
    for (const arr of byteArrays) {
      merged.set(arr, offset);
      offset += arr.byteLength;
    }
    return uint8ArrayToBase64(merged);
  }

  const targetSampleRate = 24000;
  const gapSamples = Math.max(0, Math.round(gapSeconds * targetSampleRate));
  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  const decodeCtx = new AudioCtxClass({ sampleRate: targetSampleRate });
  const pcmChunks: Float32Array[] = [];
  let totalSamples = 0;

  try {
    for (let i = 0; i < validClips.length; i++) {
      try {
        const bytes = base64ToUint8Array(validClips[i]);
        const decoded = await decodeCtx.decodeAudioData(bytes.buffer.slice(0));

        let mono: Float32Array;
        if (decoded.sampleRate === targetSampleRate) {
          mono = new Float32Array(decoded.getChannelData(0));
        } else {
          const resampledLen = Math.max(1, Math.ceil(decoded.duration * targetSampleRate));
          const offline = new OfflineAudioContext(1, resampledLen, targetSampleRate);
          const src = offline.createBufferSource();
          src.buffer = decoded;
          src.connect(offline.destination);
          src.start(0);
          const resampled = await offline.startRendering();
          mono = new Float32Array(resampled.getChannelData(0));
        }

        pcmChunks.push(mono);
        totalSamples += mono.length + gapSamples;
      } catch (clipErr) {
        console.warn(`Skipping unreadable audio chunk #${i + 1} during merge:`, clipErr);
      }
    }

    if (pcmChunks.length === 0 || totalSamples <= 0) {
      throw new Error('Could not decode any saved audio parts.');
    }

    const mergedBuffer = decodeCtx.createBuffer(1, Math.max(1, totalSamples), targetSampleRate);
    const dest = mergedBuffer.getChannelData(0);
    let writeOffset = 0;
    for (let i = 0; i < pcmChunks.length; i++) {
      dest.set(pcmChunks[i], writeOffset);
      writeOffset += pcmChunks[i].length + (i < pcmChunks.length - 1 ? gapSamples : 0);
      // Release per-chunk Float32Array immediately for GC
      pcmChunks[i] = new Float32Array(0);
    }

    // For longer sessions (>90s or >4 parts), encode merged output as 128 kbps MP3 (~10x smaller than raw WAV)
    // to prevent massive Base64 strings from causing browser tab OOM crashes.
    const mergedDuration = mergedBuffer.duration;
    const outputBlob =
      mergedDuration > 90 || validClips.length > 4
        ? await encodeAudioBufferToMp3Blob(mergedBuffer, 128)
        : encodeAudioBufferToWavBlob(mergedBuffer);
    const outBytes = new Uint8Array(await outputBlob.arrayBuffer());
    return uint8ArrayToBase64(outBytes);
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}

/**
 * Strips non-spoken script markers so TTS never reads "Scene 2", "Second Scene",
 * camera directions, timestamps, speaker prefixes, or stray markdown symbols aloud,
 * while strictly preserving supported TTS vocal tags (<breath>, <laugh>, <gasp>, |yeah|, |mhm|).
 */
export function cleanNonSpokenScriptMarkers(rawText: string): {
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

  // Protect supported inline vocal cues temporarily so bracket/symbol cleaners never touch them
  const preservedTags: string[] = [];
  text = text.replace(/<(breath|laugh|gasp)>|\|(yeah|mhm)\|/gi, (match) => {
    const idx = preservedTags.push(match) - 1;
    return `__VOXTAG_${idx}__`;
  });

  // Remove SRT/VTT cue numbers and timecode lines
  text = text.replace(
    /^\s*\d+\s*\n\s*\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}[^\n]*$/gim,
    (m) => {
      recordRemoved('Timecode');
      return '\n';
    }
  );

  // Process line-by-line for standalone Scene headers, Second Scene, Shot/Act/Part markers, Visual cues, INT/EXT headings
  const lines = text.split('\n');
  const cleanedLines: string[] = [];

  const sceneHeaderFullLineRegex =
    /^\s*(?:[*_#>\-•]+\s*)?(?:(?:scene|seen|shot|act|chapter|part|slide|take|cut|सीन|दृश्य|भाग)\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|tu|to|ek|do|teen|char|paanch|वन|टू|थ्री|एक|दो|तीन|चार|पांच|[ivx]+)\b|(?:first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|next|opening|closing|final|अगला|पहला|दूसरा|तीसरा)\s+(?:scene|seen|shehad|shot|सीन|दृश्य)|(?:int\.|ext\.|int\/ext\.)\s+[a-z0-9\s\-–—]+|(?:visual|camera|sfx|bgm|music|on[- ]screen|text on screen|caption|overlay|b[- ]roll|cut to|fade in|fade out)\s*[:\-–—]?)\s*[:\-–—.]*\s*(?:[*_#]+)?$/i;

  const inlineScenePrefixRegex =
    /^\s*(?:[*_#>\-]+\s*)?(?:(?:scene|seen|shot|act|chapter|part|सीन|दृश्य)\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|tu|to|ek|do|teen|char|paanch|वन|टू|थ्री|एक|दो|तीन|चार|पांच|[ivx]+)|(?:first|second|third|fourth|1st|2nd|3rd|4th)\s+(?:scene|seen|shehad|shot|सीन|दृश्य))\s*[:\-–—.]+\s*/i;

  const speakerLabelPrefixRegex =
    /^\s*(?:[*_]+)?(?:narrator|host|speaker\s*\d*|voice\s*over|voiceover|vo|anchor|presenter|interviewer|guest)\s*(?:[*_]+)?\s*[:\-–—]\s+/i;

  for (let line of lines) {
    let trimmed = line.trim();
    if (!trimmed) {
      cleanedLines.push('');
      continue;
    }

    // Skip pure horizontal divider lines like --- or === or ***
    if (/^[-=*_~•#]{2,}$/.test(trimmed)) {
      recordRemoved(trimmed);
      continue;
    }

    // Skip standalone timestamp lines like [00:15] or 01:23
    if (/^\[?\d{1,2}:\d{2}(?::\d{2})?\]?$/.test(trimmed)) {
      recordRemoved(trimmed);
      continue;
    }

    // Remove entire line if it's purely a Scene header / INT-EXT / Visual / Camera header
    if (sceneHeaderFullLineRegex.test(trimmed)) {
      recordRemoved(trimmed);
      continue;
    }

    // Strip leading inline scene prefix like "Scene 2: Welcome back..." or "Second Scene - Let's start"
    line = line.replace(inlineScenePrefixRegex, (m) => {
      recordRemoved(m);
      return '';
    });

    // Strip leading inline speaker/VO labels like "Narrator: Today..." or "**Host:** Hey..."
    line = line.replace(speakerLabelPrefixRegex, (m) => {
      recordRemoved(m);
      return '';
    });

    // Strip leading timestamps like "[00:15] Hello" -> "Hello"
    line = line.replace(/^\s*\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*(?:[-–—|]\s*)?/g, (m) => {
      if (m.trim()) recordRemoved(m.trim());
      return '';
    });

    // Strip mid-sentence embedded scene labels like "... today. Scene 2: Now we..." or "... seen tu ..."
    line = line.replace(
      /(?:^|(?<=[.!?।]\s+)|(?<=\s))(?:(?:scene|seen|shot|सीन|दृश्य)\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|tu|एक|दो|तीन|टू)\s*[:\-–—.]*|(?:first|second|third|1st|2nd|3rd|पहला|दूसरा|तीसरा)\s+(?:scene|seen|shehad|सीन|दृश्य)\s*[:\-–—]*)/gi,
      (m) => {
        recordRemoved(m);
        return ' ';
      }
    );

    // Strip inline stage/visual/SFX bracketed or parenthesized cues like [Visual: ...], (SFX: ...), (Camera pans)
    line = line.replace(
      /\[(?:visual|camera|sfx|music|bgm|cut|fade|b-roll|on[- ]?screen|note|pause|scene|shot|text)[^\]]*\]|\((?:visual|camera|sfx|music|bgm|cut|fade|b-roll|pause|scene|shot|tone|laughs?|chuckles?|sighs?)[^)]*\)/gi,
      (m) => {
        recordRemoved(m);
        return ' ';
      }
    );

    // Strip raw URLs and markdown symbols (*, #, _, `, ~)
    line = line.replace(/https?:\/\/\S+/gi, (m) => {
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

  // Restore protected vocal cues
  result = result.replace(/__VOXTAG_(\d+)__/g, (_, idx) => preservedTags[Number(idx)] || '');

  return {
    cleanedText: result,
    removedMarkers: Array.from(removedSet),
  };
}

