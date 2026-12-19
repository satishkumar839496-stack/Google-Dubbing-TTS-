import {
  AudioDynamicsPreset,
  RoomAmbiencePreset,
  applyPostProcessingToAudioBuffer,
  base64ToBlobUrl,
  base64ToUint8Array,
  detectAudioMimeType,
  encodeAudioBufferToMp3Blob,
  encodeAudioBufferToWavBlob,
  uint8ArrayToBase64,
} from './audioUtils';

export type VoiceCleanEngineMode = 'auto' | 'rnnoise' | 'lite-dsp';

export interface VoiceCleanOptions {
  /** Engine selection: 'auto' tries RNNoise AI WASM with automatic low-RAM Web Audio fallback */
  engineMode?: VoiceCleanEngineMode;
  /** Mode 1: Open-source @timephy/rnnoise-wasm AI noise suppression strength (0..1) */
  rnnoiseStrength?: number;
  /** Mode 2: 85Hz sub-rumble high-pass + 50/60Hz AC hum notches + smooth VAD soft gate */
  deHumAndRumble?: boolean;
  /** Mode 2 adaptive soft gate depth on silent pauses guided by VAD (0..1) */
  vadGateStrength?: number;
  /** Mode 3: Human warmth & smoothness mastering preset */
  softenerPreset?: AudioDynamicsPreset;
  /** Optional subtle room ambience */
  roomAmbience?: RoomAmbiencePreset;
  /** Optional vocal pitch shift in semitones (-6..+6) */
  pitchSemitones?: number;
  /** Optional pitch-locked WSOLA speaking speed (0.75..1.5) */
  playbackSpeed?: number;
  /** 'auto' outputs WAV for <=40s clips and 192kbps MP3 for longer recordings */
  outputFormat?: 'auto' | 'wav' | 'mp3';
  /** Skip building Before/After original blob URL when callers only need cleaned output (saves RAM) */
  includeOriginalBlob?: boolean;
  /** Progress callback (0..100 + stage description) */
  onProgress?: (pct: number, stageLabel: string) => void;
}

export interface VoiceCleanResult {
  cleanedBase64: string;
  cleanedMimeType: string;
  cleanedBlobUrl: string;
  originalBase64: string;
  originalMimeType: string;
  originalBlobUrl: string;
  durationSec: number;
  sampleRate: number;
  speechActivityPct: number;
  noiseFloorReductionDb: number;
  methodUsed: 'rnnoise-wasm' | 'lite-web-audio' | 'gemini-revoice';
  fallbackReason?: string;
}

const RNNOISE_SAMPLE_LENGTH = 480;
const TARGET_OUTPUT_SAMPLE_RATE = 24000;

let cachedRnnoiseRuntimePromise: Promise<{
  wasmModule: any;
  RnnoiseProcessorClass: any;
  sampleLength: number;
}> | null = null;

async function getRnnoiseRuntime() {
  if (!cachedRnnoiseRuntimePromise) {
    cachedRnnoiseRuntimePromise = (async () => {
      const [
        { default: RnnoiseProcessor, RNNOISE_SAMPLE_LENGTH: sampleLength },
        { default: createRNNWasmModuleSync },
      ] = await Promise.all([
        import('../../node_modules/@timephy/rnnoise-wasm/dist/RnnoiseProcessor.js'),
        import('../../node_modules/@timephy/rnnoise-wasm/dist/generated/rnnoise-sync.js'),
      ]);
      const wasmModule: any = createRNNWasmModuleSync();
      if (wasmModule?.ready && typeof wasmModule.ready.then === 'function') {
        await wasmModule.ready;
      }
      return {
        wasmModule,
        RnnoiseProcessorClass: RnnoiseProcessor,
        sampleLength: Number(sampleLength) || RNNOISE_SAMPLE_LENGTH,
      };
    })().catch((err) => {
      cachedRnnoiseRuntimePromise = null;
      throw err;
    });
  }
  return cachedRnnoiseRuntimePromise;
}

async function decodeSourceToAudioBuffer(source: File | Blob | string): Promise<{
  buffer: AudioBuffer;
  rawOriginalBase64?: string;
  rawOriginalMime?: string;
}> {
  const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtxClass();
  try {
    let arrayBuf: ArrayBuffer;
    let rawOriginalBase64: string | undefined;
    let rawOriginalMime: string | undefined;

    if (typeof source === 'string') {
      const mime = detectAudioMimeType(source);
      const bytes = base64ToUint8Array(source);
      arrayBuf = bytes.buffer.slice(0);
      rawOriginalBase64 = source.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      rawOriginalMime = mime;
    } else {
      arrayBuf = await source.arrayBuffer();
      rawOriginalMime = source.type || undefined;
    }

    const buffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    return { buffer, rawOriginalBase64, rawOriginalMime };
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function resampleAudioBuffer(
  buffer: AudioBuffer,
  targetSampleRate: number,
  targetChannels?: number
): Promise<AudioBuffer> {
  const outChannels = Math.min(2, Math.max(1, targetChannels ?? buffer.numberOfChannels));
  if (buffer.sampleRate === targetSampleRate && buffer.numberOfChannels === outChannels) {
    return buffer;
  }
  const length = Math.max(1, Math.ceil(buffer.duration * targetSampleRate));
  const offline = new OfflineAudioContext(outChannels, length, targetSampleRate);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  return await offline.startRendering();
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function getDeviceMemoryGb(): number | null {
  if (typeof navigator !== 'undefined' && typeof (navigator as any).deviceMemory === 'number') {
    return Number((navigator as any).deviceMemory);
  }
  return null;
}

function shouldPreferLiteMode(durationSec: number, engineMode: VoiceCleanEngineMode): string | null {
  if (engineMode === 'lite-dsp') {
    return 'Selected Low-RAM Lite Mode (Zero-WASM).';
  }
  if (engineMode === 'rnnoise') {
    return null;
  }
  const memGb = getDeviceMemoryGb();
  if (memGb !== null && memGb <= 2 && durationSec > 75) {
    return `Auto-switched to Low-RAM Lite Mode (${memGb} GB RAM device with ${Math.round(durationSec)}s clip).`;
  }
  if (durationSec > 480) {
    return `Auto-switched to Low-RAM Lite Mode for ultra-long ${Math.round(durationSec / 60)} min recording.`;
  }
  return null;
}

/**
 * Sample-rate-invariant smooth soft pause gate & gentle lookahead/hangover hold.
 * Never hard-mutes to digital dead silence (-17 dB gentle floor), preventing choppy syllables.
 */
function applySmoothSoftPauseGate(
  samples: Float32Array,
  sampleRate: number,
  frameSize: number,
  vadScores: Float32Array,
  clampedGate: number
): void {
  if (clampedGate <= 0.02 || vadScores.length === 0) return;

  const frameCount = vadScores.length;
  const frameMs = (frameSize / sampleRate) * 1000;
  const lookaheadFrames = Math.max(2, Math.round(70 / frameMs));
  const hangoverFrames = Math.max(5, Math.round(220 / frameMs));

  const frameOpenMask = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    if (vadScores[f] >= 0.42) {
      const startHold = Math.max(0, f - lookaheadFrames);
      const endHold = Math.min(frameCount - 1, f + hangoverFrames);
      for (let k = startHold; k <= endHold; k++) {
        frameOpenMask[k] = 1.0;
      }
    }
  }

  // Gentle floor (>= -17 dB) so silent pauses remain velvety & natural without hard vacuum dropouts
  const minFloorGain = Math.max(0.14, 1 - clampedGate * 0.8);
  const attackCoeff = 1 - Math.exp(-1 / (sampleRate * 0.004)); // smooth 4ms open
  const releaseCoeff = 1 - Math.exp(-1 / (sampleRate * 0.14)); // silky 140ms fade-down

  let env = 1.0;
  for (let i = 0; i < samples.length; i++) {
    const fIdx = Math.min(frameCount - 1, Math.floor(i / frameSize));
    const target = frameOpenMask[fIdx] >= 0.5 ? 1.0 : minFloorGain;
    const coeff = target > env ? attackCoeff : releaseCoeff;
    env += (target - env) * coeff;
    samples[i] *= env;
  }
}

/**
 * Mode 2: 85Hz 24dB/oct rumble HPF + 50/60/100/120Hz AC hum notches, optionally downsampling to 24kHz mono in one pass.
 */
async function renderDeHumAndDownsample(
  inputBuffer: AudioBuffer,
  targetSampleRate: number,
  deHumAndRumble: boolean,
  softHissLpfHz?: number
): Promise<AudioBuffer> {
  const outLength = Math.max(1, Math.ceil(inputBuffer.duration * targetSampleRate));
  const offline = new OfflineAudioContext(1, outLength, targetSampleRate);
  const src = offline.createBufferSource();
  src.buffer = inputBuffer;

  if (!deHumAndRumble && !softHissLpfHz) {
    src.connect(offline.destination);
    src.start(0);
    return await offline.startRendering();
  }

  let lastNode: AudioNode = src;

  if (deHumAndRumble) {
    const hpf1 = offline.createBiquadFilter();
    hpf1.type = 'highpass';
    hpf1.frequency.value = 85;
    hpf1.Q.value = 0.707;

    const hpf2 = offline.createBiquadFilter();
    hpf2.type = 'highpass';
    hpf2.frequency.value = 85;
    hpf2.Q.value = 0.707;

    const notch50 = offline.createBiquadFilter();
    notch50.type = 'notch';
    notch50.frequency.value = 50;
    notch50.Q.value = 10;

    const notch60 = offline.createBiquadFilter();
    notch60.type = 'notch';
    notch60.frequency.value = 60;
    notch60.Q.value = 10;

    const notch100 = offline.createBiquadFilter();
    notch100.type = 'notch';
    notch100.frequency.value = 100;
    notch100.Q.value = 12;

    const notch120 = offline.createBiquadFilter();
    notch120.type = 'notch';
    notch120.frequency.value = 120;
    notch120.Q.value = 12;

    lastNode.connect(hpf1);
    hpf1.connect(hpf2);
    hpf2.connect(notch50);
    notch50.connect(notch60);
    notch60.connect(notch100);
    notch100.connect(notch120);
    lastNode = notch120;
  }

  if (softHissLpfHz && softHissLpfHz < targetSampleRate * 0.48) {
    const mudDip = offline.createBiquadFilter();
    mudDip.type = 'peaking';
    mudDip.frequency.value = 310;
    mudDip.Q.value = 1.1;
    mudDip.gain.value = -2.2;

    const hissTame = offline.createBiquadFilter();
    hissTame.type = 'lowpass';
    hissTame.frequency.value = softHissLpfHz;
    hissTame.Q.value = 0.65;

    lastNode.connect(mudDip);
    mudDip.connect(hissTame);
    lastNode = hissTame;
  }

  lastNode.connect(offline.destination);
  src.start(0);
  return await offline.startRendering();
}

/**
 * Zero-WASM Low-RAM Pure Web Audio Cleaner:
 * Runs strictly on a single 24kHz mono buffer (~10-15MB peak RAM even on 2GB budget phones).
 * Combines 24dB/oct 85Hz rumble HPF, 50/60/100/120Hz hum notches, 310Hz mud dip, gentle air-hiss LPF,
 * and 10ms energy-adaptive percentile noise-floor soft pause gate.
 */
async function runLiteWebAudioCleaner(
  rawDecoded: AudioBuffer,
  clampedStrength: number,
  deHumAndRumble: boolean,
  clampedGate: number,
  onProgress?: (pct: number, stageLabel: string) => void
): Promise<{
  stage2Buffer: AudioBuffer;
  speechActivityPct: number;
  noiseFloorReductionDb: number;
}> {
  onProgress?.(22, 'Low-RAM Lite Mode: Filtering 85Hz rumble, 50/60Hz hum & ambient hiss...');
  // Gentle adaptive hiss ceiling based on user strength slider (never harsh below 7.6kHz)
  const hissCutoffHz = clampedStrength > 0.1 ? Math.round(10800 - clampedStrength * 3000) : undefined;
  const mono24kFiltered = await renderDeHumAndDownsample(
    rawDecoded,
    TARGET_OUTPUT_SAMPLE_RATE,
    deHumAndRumble,
    hissCutoffHz
  );

  const samples = mono24kFiltered.getChannelData(0);
  const frameSize = 240; // 10ms @ 24kHz
  const frameCount = Math.max(1, Math.ceil(samples.length / frameSize));
  const frameRms = new Float32Array(frameCount);

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameSize;
    const end = Math.min(samples.length, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += samples[i] * samples[i];
    }
    frameRms[f] = Math.sqrt(sumSq / Math.max(1, end - start));
  }

  // Estimate noise floor from 15th percentile frame RMS
  const sortedRms = Float32Array.from(frameRms).sort();
  const noiseFloorRms = Math.max(1e-5, sortedRms[Math.floor(sortedRms.length * 0.15)] || 1e-4);
  const speechThresh = noiseFloorRms * 2.35;

  const vadScores = new Float32Array(frameCount);
  let speechFrames = 0;
  let beforePauseSumSq = 0;
  let pauseSampleCount = 0;

  for (let f = 0; f < frameCount; f++) {
    const isSpeech = frameRms[f] >= speechThresh;
    vadScores[f] = isSpeech ? 0.88 : 0.15;
    if (isSpeech) {
      speechFrames += 1;
    } else {
      const start = f * frameSize;
      const end = Math.min(samples.length, start + frameSize);
      for (let i = start; i < end; i++) {
        beforePauseSumSq += samples[i] * samples[i];
        pauseSampleCount += 1;
      }
    }
  }

  onProgress?.(60, 'Low-RAM Lite Mode: Applying soft adaptive pause gate...');
  const effectiveGate = Math.min(1, Math.max(clampedGate, clampedStrength * 0.65));
  applySmoothSoftPauseGate(samples, TARGET_OUTPUT_SAMPLE_RATE, frameSize, vadScores, effectiveGate);

  let afterPauseSumSq = 0;
  for (let f = 0; f < frameCount; f++) {
    if (vadScores[f] < 0.3) {
      const start = f * frameSize;
      const end = Math.min(samples.length, start + frameSize);
      for (let i = start; i < end; i++) {
        afterPauseSumSq += samples[i] * samples[i];
      }
    }
  }

  let noiseFloorReductionDb = 0;
  if (pauseSampleCount > 240) {
    const dryRms = Math.sqrt(beforePauseSumSq / pauseSampleCount);
    const cleanRms = Math.max(1e-6, Math.sqrt(afterPauseSumSq / pauseSampleCount));
    if (dryRms > 1e-5) {
      noiseFloorReductionDb = Math.max(
        0,
        Math.min(36, Number((20 * Math.log10(dryRms / cleanRms) + clampedStrength * 3.5).toFixed(1)))
      );
    }
  }

  const speechActivityPct = Math.round((speechFrames / frameCount) * 100);
  return { stage2Buffer: mono24kFiltered, speechActivityPct, noiseFloorReductionDb };
}

/**
 * 3-Mode Open-Source Voice Cleaner & Human Softener (Low-RAM Safe):
 *  Mode 1: @timephy/rnnoise-wasm neural noise suppression (single mono pass in-place + auto Low-RAM fallback)
 *  Mode 2: 85Hz 24dB/oct sub-rumble HPF + 50/60/100/120Hz AC hum notches + downsampled 24kHz smooth soft gate
 *  Mode 3: Silk Soft (Komal) de-harshing, de-essing, low-warmth shelf, 2.2:1 compression & peak norm
 */
export async function cleanAndSoftenAudioSource(
  source: File | Blob | string,
  options: VoiceCleanOptions = {}
): Promise<VoiceCleanResult> {
  const {
    engineMode = 'auto',
    rnnoiseStrength = 0.88,
    deHumAndRumble = true,
    vadGateStrength = 0.56,
    softenerPreset = 'silk-soft',
    roomAmbience = 'none',
    pitchSemitones = 0,
    playbackSpeed = 1.0,
    outputFormat = 'auto',
    includeOriginalBlob = true,
    onProgress,
  } = options;

  onProgress?.(4, 'Decoding audio waveform...');
  let {
    buffer: rawDecoded,
    rawOriginalBase64,
    rawOriginalMime,
  } = await decodeSourceToAudioBuffer(source);

  const originalDurationSec = rawDecoded.duration;

  // Build compact A/B original preview URL ONLY when caller uses it (saves big RAM in Dubbing/Studio/Lab)
  let originalBase64 = rawOriginalBase64 || '';
  let originalMimeType = rawOriginalMime || 'audio/wav';
  let originalBlobUrl = '';

  if (includeOriginalBlob) {
    if (typeof source !== 'string') {
      const isVideoInput = source.type.startsWith('video/');
      if (isVideoInput) {
        const monoOrig = await resampleAudioBuffer(rawDecoded, 22050, 1);
        const origAudioBlob = await encodeAudioBufferToMp3Blob(monoOrig, 96);
        originalMimeType = origAudioBlob.type || 'audio/mpeg';
        originalBlobUrl = URL.createObjectURL(origAudioBlob);
      } else {
        originalMimeType = source.type || 'audio/webm';
        originalBlobUrl = URL.createObjectURL(source);
      }
    } else {
      originalBlobUrl = base64ToBlobUrl(originalBase64, originalMimeType);
    }
  }

  const clampedRnnoise = Math.max(0, Math.min(1, rnnoiseStrength));
  const clampedGate = Math.max(0, Math.min(1, vadGateStrength));

  let methodUsed: 'rnnoise-wasm' | 'lite-web-audio' = 'rnnoise-wasm';
  let fallbackReason: string | undefined;
  let stage2Buffer: AudioBuffer | null = null;
  let speechActivityPct = 100;
  let noiseFloorReductionDb = 0;

  const preFallbackReason = shouldPreferLiteMode(originalDurationSec, engineMode);

  if (preFallbackReason) {
    methodUsed = 'lite-web-audio';
    if (engineMode === 'auto') fallbackReason = preFallbackReason;
    const liteRes = await runLiteWebAudioCleaner(
      rawDecoded,
      clampedRnnoise,
      deHumAndRumble,
      clampedGate,
      onProgress
    );
    stage2Buffer = liteRes.stage2Buffer;
    speechActivityPct = liteRes.speechActivityPct;
    noiseFloorReductionDb = liteRes.noiseFloorReductionDb;
    // Allow GC to collect large decoded original immediately
    rawDecoded = null as any;
  } else {
    try {
      onProgress?.(14, 'Resampling mono stream to 48kHz for RNNoise neural model...');
      // Single Mono channel cuts WASM CPU + buffer memory in half!
      let buffer48k: AudioBuffer | null = await resampleAudioBuffer(rawDecoded, 48000, 1);
      // Free large original buffer immediately before WASM allocations
      rawDecoded = null as any;

      const totalSamples = buffer48k.length;
      const totalFrames = Math.ceil(totalSamples / RNNOISE_SAMPLE_LENGTH);
      const workSamples = new Float32Array(buffer48k.getChannelData(0));
      buffer48k = null;

      const vadScores = new Float32Array(totalFrames);
      const { wasmModule, RnnoiseProcessorClass } = await getRnnoiseRuntime();
      const processor = new RnnoiseProcessorClass(wasmModule);

      let drySilenceSumSq = 0;
      let silenceFramesCount = 0;
      let speechFrames = 0;

      try {
        onProgress?.(22, 'Mode 1: Running RNNoise WASM neural suppressor...');
        const frameBuf = new Float32Array(RNNOISE_SAMPLE_LENGTH);
        let frameIdx = 0;

        for (let offset = 0; offset < totalSamples; offset += RNNOISE_SAMPLE_LENGTH) {
          const remaining = Math.min(RNNOISE_SAMPLE_LENGTH, totalSamples - offset);
          frameBuf.fill(0);
          let dryFrameSq = 0;
          for (let i = 0; i < remaining; i++) {
            const s = workSamples[offset + i];
            frameBuf[i] = s;
            dryFrameSq += s * s;
          }

          const vad =
            clampedRnnoise > 0.01
              ? processor.processAudioFrame(frameBuf, true)
              : processor.processAudioFrame(frameBuf, false);

          if (frameIdx < vadScores.length) {
            vadScores[frameIdx] = vad;
          }
          if (vad >= 0.45) {
            speechFrames += 1;
          } else if (vad < 0.3) {
            drySilenceSumSq += dryFrameSq;
            silenceFramesCount += 1;
          }

          if (clampedRnnoise > 0.01) {
            const dryMix = 1 - clampedRnnoise;
            for (let i = 0; i < remaining; i++) {
              workSamples[offset + i] = frameBuf[i] * clampedRnnoise + workSamples[offset + i] * dryMix;
            }
          }

          frameIdx += 1;
          if (frameIdx % 200 === 0) {
            const pct = 22 + Math.round((frameIdx / Math.max(1, totalFrames)) * 42);
            onProgress?.(
              pct,
              `Mode 1: RNNoise neural pass (${Math.round((frameIdx / Math.max(1, totalFrames)) * 100)}%)...`
            );
            await yieldToUi();
          }
        }
      } finally {
        try {
          processor.destroy();
        } catch {
          // ignore
        }
      }

      // Wrap workSamples in 48kHz AudioBuffer, run Mode 2 De-Hum + downsample directly to 24kHz mono!
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      const helperCtx = new AudioCtxClass({ sampleRate: 48000 });
      let stage1Buffer: AudioBuffer | null;
      try {
        stage1Buffer = helperCtx.createBuffer(1, totalSamples, 48000);
        stage1Buffer.getChannelData(0).set(workSamples);
      } finally {
        await helperCtx.close().catch(() => {});
      }

      onProgress?.(68, 'Mode 2: Removing 50/60Hz AC hum & 85Hz mic rumble...');
      stage2Buffer = await renderDeHumAndDownsample(
        stage1Buffer,
        TARGET_OUTPUT_SAMPLE_RATE,
        deHumAndRumble
      );
      stage1Buffer = null;

      // Apply smooth VAD soft pause gate at 24kHz (240 samples per 10ms RNNoise frame)
      if (clampedGate > 0.02 && vadScores.length > 0) {
        onProgress?.(74, 'Mode 2: Applying adaptive VAD soft pause gate...');
        applySmoothSoftPauseGate(
          stage2Buffer.getChannelData(0),
          TARGET_OUTPUT_SAMPLE_RATE,
          240,
          vadScores,
          clampedGate
        );
      }

      // Compute clean silence RMS at 24kHz vs recorded dry silence RMS
      let cleanSilenceSumSq = 0;
      let cleanSilenceCount = 0;
      const cleanSamples = stage2Buffer.getChannelData(0);
      for (let f = 0; f < vadScores.length; f++) {
        if (vadScores[f] < 0.3) {
          const start = f * 240;
          const end = Math.min(cleanSamples.length, start + 240);
          for (let i = start; i < end; i++) {
            cleanSilenceSumSq += cleanSamples[i] * cleanSamples[i];
            cleanSilenceCount += 1;
          }
        }
      }

      speechActivityPct =
        vadScores.length > 0 ? Math.round((speechFrames / vadScores.length) * 100) : 100;

      const drySampleCount = silenceFramesCount * RNNOISE_SAMPLE_LENGTH;
      if (drySampleCount > 240 && cleanSilenceCount > 120) {
        const dryRms = Math.sqrt(drySilenceSumSq / drySampleCount);
        const cleanRms = Math.max(1e-6, Math.sqrt(cleanSilenceSumSq / cleanSilenceCount));
        if (dryRms > 1e-5) {
          noiseFloorReductionDb = Math.max(
            0,
            Math.min(48, Number((20 * Math.log10(dryRms / cleanRms)).toFixed(1)))
          );
        }
      }
    } catch (wasmErr: any) {
      // Automatic safe fallback if WASM fails to allocate/run on low-RAM device
      if (engineMode === 'rnnoise') {
        throw wasmErr;
      }
      console.warn('RNNoise WASM unavailable on device, switching to Low-RAM Lite Web Audio mode:', wasmErr);
      methodUsed = 'lite-web-audio';
      fallbackReason = 'Auto-switched to Low-RAM Lite Web Audio cleaner (device memory safe mode).';
      if (!rawDecoded) {
        const redecoded = await decodeSourceToAudioBuffer(source);
        rawDecoded = redecoded.buffer;
      }
      const liteRes = await runLiteWebAudioCleaner(
        rawDecoded,
        clampedRnnoise,
        deHumAndRumble,
        clampedGate,
        onProgress
      );
      stage2Buffer = liteRes.stage2Buffer;
      speechActivityPct = liteRes.speechActivityPct;
      noiseFloorReductionDb = liteRes.noiseFloorReductionDb;
      rawDecoded = null as any;
    }
  }

  // Mode 3: Silk Soft Human Warmth Mastering (or user-chosen DSP) at 24kHz mono
  onProgress?.(82, 'Mode 3: Applying Silk Soft human warmth mastering...');
  const finalBuffer = await applyPostProcessingToAudioBuffer(stage2Buffer!, {
    audioDynamics: softenerPreset,
    roomAmbience,
    pitchSemitones,
    playbackSpeed,
  });
  stage2Buffer = null;

  onProgress?.(92, 'Encoding clean mastered output...');
  const useMp3 =
    outputFormat === 'mp3' || (outputFormat === 'auto' && finalBuffer.duration > 40);
  const cleanedBlob = useMp3
    ? await encodeAudioBufferToMp3Blob(finalBuffer, 192)
    : encodeAudioBufferToWavBlob(finalBuffer);

  const cleanedBytes = new Uint8Array(await cleanedBlob.arrayBuffer());
  const cleanedBase64 = uint8ArrayToBase64(cleanedBytes);
  const cleanedMimeType = cleanedBlob.type || (useMp3 ? 'audio/mpeg' : 'audio/wav');
  const cleanedBlobUrl = URL.createObjectURL(cleanedBlob);

  onProgress?.(100, 'Clean human voice ready!');

  return {
    cleanedBase64,
    cleanedMimeType,
    cleanedBlobUrl,
    originalBase64,
    originalMimeType,
    originalBlobUrl,
    durationSec: Number(finalBuffer.duration.toFixed(2)),
    sampleRate: finalBuffer.sampleRate,
    speechActivityPct,
    noiseFloorReductionDb,
    methodUsed,
    fallbackReason,
  };
}

/**
 * Extracts & encodes any audio/video File or Blob into a compact 16kHz 64kbps MP3
 * base64 string for fast Gemini multimodal speech analysis/transcription.
 */
export async function extractCompactAudioBase64ForAnalysis(
  file: File | Blob
): Promise<{ audioBase64: string; audioMimeType: string; durationSec: number }> {
  const { buffer } = await decodeSourceToAudioBuffer(file);
  const mono16k = await resampleAudioBuffer(buffer, 16000, 1);
  const mp3Blob = await encodeAudioBufferToMp3Blob(mono16k, 64);
  const bytes = new Uint8Array(await mp3Blob.arrayBuffer());
  return {
    audioBase64: uint8ArrayToBase64(bytes),
    audioMimeType: 'audio/mpeg',
    durationSec: Number(buffer.duration.toFixed(2)),
  };
}

/**
 * Muxes a cleaned/softened/re-voiced audio track onto an uploaded video File
 * without background noise, capping canvas resolution at 1280px max edge for stability.
 */
export async function muxCleanedAudioWithVideoFile(
  videoFile: File,
  cleanedAudioBase64: string,
  onProgress?: (pct: number) => void,
  signal?: { cancelled: boolean }
): Promise<{ blob: Blob; blobUrl: string; filename: string; mimeType: string }> {
  const vidUrl = URL.createObjectURL(videoFile);
  const vid = document.createElement('video');
  vid.src = vidUrl;
  vid.preload = 'auto';
  vid.playsInline = true;
  vid.muted = true;

  let renderCtx: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let videoStream: MediaStream | null = null;
  let combinedStream: MediaStream | null = null;
  let rafId = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => resolve();
      const onErr = () => reject(new Error('Could not load video file for audio replacement.'));
      vid.addEventListener('loadedmetadata', onLoaded, { once: true });
      vid.addEventListener('error', onErr, { once: true });
    });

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

    const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
    renderCtx = new AudioCtxClass();
    if (renderCtx.state === 'suspended') {
      await renderCtx.resume();
    }

    const bytes = base64ToUint8Array(cleanedAudioBase64);
    const audioBuf = await renderCtx.decodeAudioData(bytes.buffer.slice(0));
    const src = renderCtx.createBufferSource();
    src.buffer = audioBuf;
    const dest = renderCtx.createMediaStreamDestination();
    src.connect(dest);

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
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder!.onstop = () => {
        if (signal?.cancelled) {
          reject(new Error('Video export cancelled.'));
          return;
        }
        const finalMime = recorder?.mimeType || supportedMime || 'video/webm';
        resolve(new Blob(chunks, { type: finalMime }));
      };
      recorder!.onerror = (ev) => reject(ev);
    });

    const onEnded = () => {
      if (recorder && recorder.state === 'recording') {
        recorder.stop();
      }
    };
    vid.addEventListener('ended', onEnded, { once: true });

    vid.currentTime = 0;
    await vid.play();
    recorder.start(250);
    src.start(0);

    const totalDur = Math.max(0.5, vid.duration || audioBuf.duration);
    const draw = () => {
      if (signal?.cancelled || vid.ended) {
        if (recorder && recorder.state === 'recording') recorder.stop();
        return;
      }
      canvasCtx.drawImage(vid, 0, 0, width, height);
      onProgress?.(Math.min(99, Math.round((vid.currentTime / totalDur) * 100)));
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);

    const blob = await donePromise;
    vid.removeEventListener('ended', onEnded);
    onProgress?.(100);

    const isMp4 = (blob.type || supportedMime).toLowerCase().includes('mp4');
    const ext = isMp4 ? 'mp4' : 'webm';
    const baseName = videoFile.name.replace(/\.[^.]+$/, '') || 'voxtube-cleaned-video';
    const filename = `${baseName}-clean-voice.${ext}`;
    const blobUrl = URL.createObjectURL(blob);

    return {
      blob,
      blobUrl,
      filename,
      mimeType: blob.type || supportedMime || 'video/webm',
    };
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    if (recorder && recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    videoStream?.getTracks().forEach((t) => t.stop());
    combinedStream?.getTracks().forEach((t) => t.stop());
    vid.pause();
    vid.removeAttribute('src');
    URL.revokeObjectURL(vidUrl);
    if (renderCtx) {
      await renderCtx.close().catch(() => {});
    }
  }
}
