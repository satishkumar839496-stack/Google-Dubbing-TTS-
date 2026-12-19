// IndexedDB local crash-recovery & 24-hour auto-expiring Library store for scripts, TTS sessions, and Video Dubbing sessions

const DB_NAME = 'voxtube_crash_recovery_v1';
const DB_VERSION = 4;
const SCRIPTS_STORE = 'draft_scripts';
const SAVED_SCRIPTS_STORE = 'saved_scripts';
const AUDIO_SESSIONS_STORE = 'audio_sessions';
const VIDEO_DUB_STORE = 'video_dub_sessions';
const VIDEO_BLOB_STORE = 'video_dub_blobs';
export const MAX_IDB_VIDEO_BLOB_BYTES = 200 * 1024 * 1024;
export const LOCAL_AUTO_BACKUP_TTL_MS = 24 * 60 * 60 * 1000;

export function isLocalRecordExpired24h(expiresAtMs?: number, updatedOrCreatedAt?: string): boolean {
  const nowMs = Date.now();
  if (typeof expiresAtMs === 'number' && Number.isFinite(expiresAtMs) && expiresAtMs > 0) {
    return expiresAtMs <= nowMs;
  }
  if (updatedOrCreatedAt) {
    const parsed = Date.parse(updatedOrCreatedAt);
    if (!Number.isNaN(parsed) && parsed + LOCAL_AUTO_BACKUP_TTL_MS <= nowMs) {
      return true;
    }
  }
  return false;
}

export interface LocalScriptDraft {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
  expiresAt?: string;
  expiresAtMs?: number;
}

export interface LocalSavedScript {
  id: string;
  title: string;
  content: string;
  language: string;
  tone: string;
  source?: 'pasted' | 'generated' | 'translated' | 'edited' | 'manual';
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  expiresAtMs: number;
}

export interface LocalAudioSession {
  id: string;
  scriptTitle: string;
  fullScriptText: string;
  voiceName: string;
  voiceStyle: string;
  chunkSize: number;
  totalChunks: number;
  completedChunks: number;
  partClips: string[];
  audioMimeType?: string;
  status: 'in_progress' | 'paused' | 'completed';
  syncedToFirebaseCount: number;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  expiresAtMs?: number;
}

export interface LocalVideoDubSegmentBackup {
  id: string;
  startSec: number;
  endSec: number;
  speaker: string;
  originalText: string;
  dubbedText: string;
  emotionStyle: string;
  voiceId?: string;
  effectPreset?: string;
  audioBase64?: string;
  audioDurationSec?: number;
  isTranslated?: boolean;
  translatedTargetLang?: string;
}

export interface LocalVideoDubSession {
  id: string;
  videoTitle: string;
  videoSizeBytes: number;
  videoMimeType: string;
  videoFileBlob?: Blob;
  videoDurationSec: number;
  targetLanguage: string;
  detectedSourceLanguage?: string;
  analyzedUntilSec?: number;
  dubTone: string;
  selectedVoiceId: string;
  modelMode: 'eco' | 'pro';
  segments: LocalVideoDubSegmentBackup[];
  status: 'analyzing' | 'dubbing' | 'ready' | 'downloaded';
  expiresAt: string;
  expiresAtMs: number;
  createdAt: string;
  updatedAt: string;
}

function openRecoveryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SCRIPTS_STORE)) {
        db.createObjectStore(SCRIPTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SAVED_SCRIPTS_STORE)) {
        db.createObjectStore(SAVED_SCRIPTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(AUDIO_SESSIONS_STORE)) {
        db.createObjectStore(AUDIO_SESSIONS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(VIDEO_DUB_STORE)) {
        db.createObjectStore(VIDEO_DUB_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(VIDEO_BLOB_STORE)) {
        db.createObjectStore(VIDEO_BLOB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveLocalScriptDraft(draft: LocalScriptDraft): Promise<void> {
  try {
    const expiresAtMs = draft.expiresAtMs || Date.now() + LOCAL_AUTO_BACKUP_TTL_MS;
    const payload: LocalScriptDraft = {
      ...draft,
      expiresAtMs,
      expiresAt: draft.expiresAt || new Date(expiresAtMs).toISOString(),
    };
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SCRIPTS_STORE, 'readwrite');
      tx.objectStore(SCRIPTS_STORE).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export async function loadLocalScriptDraft(id = 'active_draft'): Promise<LocalScriptDraft | null> {
  try {
    const db = await openRecoveryDb();
    const result = await new Promise<LocalScriptDraft | null>((resolve, reject) => {
      const tx = db.transaction(SCRIPTS_STORE, 'readonly');
      const req = tx.objectStore(SCRIPTS_STORE).get(id);
      req.onsuccess = () => resolve((req.result as LocalScriptDraft) || null);
      req.onerror = () => reject(req.error);
    });
    if (result && isLocalRecordExpired24h(result.expiresAtMs, result.updatedAt)) {
      const delTx = db.transaction(SCRIPTS_STORE, 'readwrite');
      delTx.objectStore(SCRIPTS_STORE).delete(id);
      db.close();
      return null;
    }
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function saveLocalSavedScript(
  script: Omit<LocalSavedScript, 'expiresAt' | 'expiresAtMs'> & {
    expiresAt?: string;
    expiresAtMs?: number;
  }
): Promise<LocalSavedScript | null> {
  try {
    const nowMs = Date.now();
    const expiresAtMs = script.expiresAtMs && script.expiresAtMs > 0
      ? script.expiresAtMs
      : nowMs + LOCAL_AUTO_BACKUP_TTL_MS;
    const record: LocalSavedScript = {
      ...script,
      expiresAtMs,
      expiresAt: script.expiresAt || new Date(expiresAtMs).toISOString(),
    };
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAVED_SCRIPTS_STORE, 'readwrite');
      tx.objectStore(SAVED_SCRIPTS_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function loadAllLocalSavedScripts(): Promise<LocalSavedScript[]> {
  try {
    const db = await openRecoveryDb();
    const items = await new Promise<LocalSavedScript[]>((resolve, reject) => {
      const tx = db.transaction(SAVED_SCRIPTS_STORE, 'readonly');
      const req = tx.objectStore(SAVED_SCRIPTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as LocalSavedScript[]) || []);
      req.onerror = () => reject(req.error);
    });

    const active: LocalSavedScript[] = [];
    const expiredIds: string[] = [];
    for (const s of items) {
      if (isLocalRecordExpired24h(s.expiresAtMs, s.updatedAt || s.createdAt)) {
        expiredIds.push(s.id);
      } else {
        active.push(s);
      }
    }
    if (expiredIds.length > 0) {
      const delTx = db.transaction(SAVED_SCRIPTS_STORE, 'readwrite');
      const store = delTx.objectStore(SAVED_SCRIPTS_STORE);
      for (const id of expiredIds) store.delete(id);
    }
    db.close();
    return active.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  } catch {
    return [];
  }
}

export async function deleteLocalSavedScript(scriptId: string): Promise<void> {
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAVED_SCRIPTS_STORE, 'readwrite');
      tx.objectStore(SAVED_SCRIPTS_STORE).delete(scriptId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function saveLocalAudioSession(session: LocalAudioSession): Promise<void> {
  try {
    const nowMs = Date.now();
    const expiresAtMs = session.expiresAtMs && session.expiresAtMs > 0
      ? session.expiresAtMs
      : nowMs + LOCAL_AUTO_BACKUP_TTL_MS;
    const payload: LocalAudioSession = {
      ...session,
      expiresAtMs,
      expiresAt: session.expiresAt || new Date(expiresAtMs).toISOString(),
    };
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_SESSIONS_STORE, 'readwrite');
      tx.objectStore(AUDIO_SESSIONS_STORE).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export async function loadAllLocalAudioSessions(): Promise<LocalAudioSession[]> {
  try {
    const db = await openRecoveryDb();
    const sessions = await new Promise<LocalAudioSession[]>((resolve, reject) => {
      const tx = db.transaction(AUDIO_SESSIONS_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_SESSIONS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as LocalAudioSession[]) || []);
      req.onerror = () => reject(req.error);
    });

    const active: LocalAudioSession[] = [];
    const expiredIds: string[] = [];
    for (const s of sessions) {
      if (isLocalRecordExpired24h(s.expiresAtMs, s.updatedAt || s.createdAt)) {
        expiredIds.push(s.id);
      } else {
        active.push(s);
      }
    }
    if (expiredIds.length > 0) {
      const delTx = db.transaction(AUDIO_SESSIONS_STORE, 'readwrite');
      const store = delTx.objectStore(AUDIO_SESSIONS_STORE);
      for (const id of expiredIds) store.delete(id);
    }

    db.close();
    return active.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } catch {
    return [];
  }
}

export async function loadLatestLocalAudioSession(): Promise<LocalAudioSession | null> {
  const sessions = await loadAllLocalAudioSessions();
  return sessions.length > 0 ? sessions[0] : null;
}

export async function deleteLocalAudioSession(sessionId: string): Promise<void> {
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIO_SESSIONS_STORE, 'readwrite');
      tx.objectStore(AUDIO_SESSIONS_STORE).delete(sessionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

export async function saveLocalVideoDubBlob(sessionId: string, blob: Blob, expiresAtMs: number): Promise<void> {
  if (!blob || blob.size === 0 || blob.size > MAX_IDB_VIDEO_BLOB_BYTES) {
    return;
  }
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_BLOB_STORE, 'readwrite');
      tx.objectStore(VIDEO_BLOB_STORE).put({ id: sessionId, blob, expiresAtMs });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore quota errors on tight devices
  }
}

export async function saveLocalVideoDubSession(session: LocalVideoDubSession): Promise<void> {
  try {
    // Never store or re-clone the raw video Blob inside the frequently-updated session record
    const { videoFileBlob: _droppedBlob, ...sessionWithoutBlob } = session;
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_DUB_STORE, 'readwrite');
      tx.objectStore(VIDEO_DUB_STORE).put(sessionWithoutBlob);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB quota errors on tight devices
  }
}

export async function loadLatestLocalVideoDubSession(): Promise<LocalVideoDubSession | null> {
  try {
    const db = await openRecoveryDb();
    const all = await new Promise<LocalVideoDubSession[]>((resolve, reject) => {
      const tx = db.transaction(VIDEO_DUB_STORE, 'readonly');
      const req = tx.objectStore(VIDEO_DUB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as LocalVideoDubSession[]) || []);
      req.onerror = () => reject(req.error);
    });

    const nowMs = Date.now();
    const active: LocalVideoDubSession[] = [];
    for (const s of all) {
      if ((s.expiresAtMs && s.expiresAtMs <= nowMs) || s.status === 'downloaded') {
        void deleteLocalVideoDubSession(s.id);
      } else {
        active.push(s);
      }
    }
    active.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    if (active.length === 0) {
      db.close();
      return null;
    }

    const latest = active[0];
    if (!latest.videoFileBlob && db.objectStoreNames.contains(VIDEO_BLOB_STORE)) {
      const blobRecord = await new Promise<{ id: string; blob?: Blob } | null>((resolve) => {
        try {
          const tx = db.transaction(VIDEO_BLOB_STORE, 'readonly');
          const req = tx.objectStore(VIDEO_BLOB_STORE).get(latest.id);
          req.onsuccess = () => resolve((req.result as { id: string; blob?: Blob }) || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (blobRecord?.blob) {
        latest.videoFileBlob = blobRecord.blob;
      }
    }

    db.close();
    return latest;
  } catch {
    return null;
  }
}

export async function deleteLocalVideoDubSession(sessionId: string): Promise<void> {
  try {
    const db = await openRecoveryDb();
    const stores = db.objectStoreNames.contains(VIDEO_BLOB_STORE)
      ? [VIDEO_DUB_STORE, VIDEO_BLOB_STORE]
      : [VIDEO_DUB_STORE];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      tx.objectStore(VIDEO_DUB_STORE).delete(sessionId);
      if (db.objectStoreNames.contains(VIDEO_BLOB_STORE)) {
        tx.objectStore(VIDEO_BLOB_STORE).delete(sessionId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}
