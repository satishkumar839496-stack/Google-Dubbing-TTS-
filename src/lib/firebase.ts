import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  collection,
  query,
  where,
  getDocs,
  getCountFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  orderBy,
  limit,
  startAfter,
  documentId,
  writeBatch,
  QueryDocumentSnapshot,
  DocumentData,
  QueryConstraint,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleAuthProvider = new GoogleAuthProvider();

export type FirestoreCursor = QueryDocumentSnapshot<DocumentData>;

export interface PaginatedResult<T> {
  items: T[];
  lastDoc: FirestoreCursor | null;
  hasMore: boolean;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isNotFoundFirestoreError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (code === 'not-found') return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return msg.includes('No document to update') || msg.includes('NOT_FOUND');
}

function isMissingIndexError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  const msg = err instanceof Error ? err.message : String(err || '');
  return code === 'failed-precondition' || msg.toLowerCase().includes('requires an index');
}

const loggedIndexWarnings = new Set<string>();

async function runIndexedQueryWithFallback(
  collectionName: string,
  indexedConstraints: QueryConstraint[],
  fallbackConstraints: QueryConstraint[]
) {
  try {
    const snap = await getDocs(query(collection(db, collectionName), ...indexedConstraints));
    return { snap, usedFallback: false };
  } catch (err) {
    if (isMissingIndexError(err)) {
      if (!loggedIndexWarnings.has(collectionName)) {
        loggedIndexWarnings.add(collectionName);
        console.warn(
          `Firestore composite index for "${collectionName}" is missing or still building; using bounded fallback query.`,
          err instanceof Error ? err.message : err
        );
      }
      const snap = await getDocs(query(collection(db, collectionName), ...fallbackConstraints));
      return { snap, usedFallback: true };
    }
    throw err;
  }
}

// Test Connection on application boot
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase client appears offline or permissions restricted for test/connection.');
    }
    return false;
  }
}

// Sign in with Google Popup (updates existing profile without overwriting createdAt)
export async function loginWithGoogle(): Promise<User | null> {
  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    if (result.user) {
      const userRef = doc(db, 'users', result.user.uid);
      const nowIso = new Date().toISOString().slice(0, 64);
      const email = (result.user.email || '').slice(0, 256);
      const displayName = (result.user.displayName || 'Creator').slice(0, 128);

      const existingSnap = await getDoc(userRef);
      if (existingSnap.exists()) {
        await updateDoc(userRef, {
          email,
          displayName,
          updatedAt: nowIso,
        });
      } else {
        await setDoc(userRef, {
          uid: result.user.uid,
          email,
          displayName,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
    return result.user;
  } catch (error) {
    console.error('Google Sign-in failed:', error);
    throw error;
  }
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export const AUTO_BACKUP_TTL_MS = 24 * 60 * 60 * 1000;

export function isFirestoreRecordExpired24h(
  expiresAtMs?: number,
  updatedOrCreatedAt?: string
): boolean {
  const nowMs = Date.now();
  if (typeof expiresAtMs === 'number' && Number.isFinite(expiresAtMs) && expiresAtMs > 0) {
    return expiresAtMs <= nowMs;
  }
  if (updatedOrCreatedAt) {
    const parsed = Date.parse(updatedOrCreatedAt);
    if (!Number.isNaN(parsed) && parsed + AUTO_BACKUP_TTL_MS <= nowMs) {
      return true;
    }
  }
  return false;
}

// Data models
export interface ScriptItem {
  id: string;
  userId: string;
  title: string;
  content: string;
  language: string;
  tone: string;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  expiresAtMs?: number;
}

export interface AudioItem {
  id: string;
  userId: string;
  scriptTitle: string;
  text: string;
  fullScriptText?: string;
  voiceName: string;
  voiceStyle: string;
  audioData: string; // base64 (legacy inline only; new saves store empty string here and bytes in /chunks)
  audioMimeType?: string;
  chunkCount?: number;
  chunkMode?: 'inline' | 'bytes' | 'parts';
  chunkSize?: number;
  completedChunks?: number;
  totalChunks?: number;
  status?: 'in_progress' | 'paused' | 'completed';
  createdAt: string;
  updatedAt?: string;
  expiresAt?: string;
  expiresAtMs?: number;
}

export interface ClonedVoiceItem {
  id: string;
  userId: string;
  voiceName: string;
  description: string;
  targetPitch: string;
  baseVoice: string;
  personaPrompt: string;
  noiseGateEnabled: string;
  recommendedSpeed?: string;
  createdAt: string;
  updatedAt?: string;
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

function truncateUtf8Bytes(input: string, maxBytes: number): string {
  const str = input || '';
  if (str.length * 3 <= maxBytes) return str;
  const encoded = utf8Encoder.encode(str);
  if (encoded.byteLength <= maxBytes) return str;
  let end = maxBytes;
  while (end > 0 && (encoded[end] & 0xc0) === 0x80) {
    end--;
  }
  return utf8Decoder.decode(encoded.subarray(0, end));
}

const AUDIO_CHUNK_SIZE = 600_000;
const FIRESTORE_CHUNKS_PER_BATCH = 6;
const DELETE_BATCH_LIMIT = 450;

// --- Paginated & Bounded Reads ---

export async function fetchUserScriptsPage(
  userId: string,
  pageSize = 12,
  cursorDoc: FirestoreCursor | null = null
): Promise<PaginatedResult<ScriptItem>> {
  const path = 'scripts';
  try {
    const safePageSize = Math.max(1, Math.min(50, Math.round(pageSize)));
    const indexedConstraints: QueryConstraint[] = [
      where('userId', '==', userId),
      orderBy('updatedAt', 'desc'),
      orderBy(documentId(), 'desc'),
      ...(cursorDoc ? [startAfter(cursorDoc)] : []),
      limit(safePageSize + 1),
    ];
    const fallbackConstraints: QueryConstraint[] = [
      where('userId', '==', userId),
      limit(safePageSize + 1),
    ];

    const { snap, usedFallback } = await runIndexedQueryWithFallback(
      'scripts',
      indexedConstraints,
      fallbackConstraints
    );

    const docs = snap.docs;
    const hasMore = !usedFallback && docs.length > safePageSize;
    const pageDocs = hasMore ? docs.slice(0, safePageSize) : docs;
    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;

    const items: ScriptItem[] = [];
    const expiredIds: string[] = [];

    for (const d of pageDocs) {
      const item = { id: d.id, ...d.data() } as ScriptItem;
      if (isFirestoreRecordExpired24h(item.expiresAtMs, item.updatedAt || item.createdAt)) {
        expiredIds.push(d.id);
      } else {
        items.push(item);
      }
    }

    if (usedFallback) {
      items.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
    }

    if (expiredIds.length > 0) {
      void deleteScriptsBatch(expiredIds).catch(() => {});
    }

    return { items, lastDoc: hasMore ? lastDoc : null, hasMore };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchUserAudioCount(userId: string): Promise<number> {
  const path = 'audioGenerations';
  try {
    const q = query(collection(db, 'audioGenerations'), where('userId', '==', userId));
    const aggSnap = await getCountFromServer(q);
    return aggSnap.data().count;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchUserAudiosPage(
  userId: string,
  pageSize = 12,
  cursorDoc: FirestoreCursor | null = null
): Promise<PaginatedResult<AudioItem>> {
  const path = 'audioGenerations';
  try {
    const safePageSize = Math.max(1, Math.min(50, Math.round(pageSize)));
    const indexedConstraints: QueryConstraint[] = [
      where('userId', '==', userId),
      orderBy('updatedAt', 'desc'),
      orderBy(documentId(), 'desc'),
      ...(cursorDoc ? [startAfter(cursorDoc)] : []),
      limit(safePageSize + 1),
    ];
    const fallbackConstraints: QueryConstraint[] = [
      where('userId', '==', userId),
      limit(safePageSize + 1),
    ];

    const { snap, usedFallback } = await runIndexedQueryWithFallback(
      'audioGenerations',
      indexedConstraints,
      fallbackConstraints
    );

    const docs = snap.docs;
    const hasMore = !usedFallback && docs.length > safePageSize;
    const pageDocs = hasMore ? docs.slice(0, safePageSize) : docs;
    const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;

    const items: AudioItem[] = [];
    const expiredIds: string[] = [];

    for (const d of pageDocs) {
      const item = { id: d.id, ...d.data() } as AudioItem;
      if (isFirestoreRecordExpired24h(item.expiresAtMs, item.updatedAt || item.createdAt)) {
        expiredIds.push(d.id);
      } else {
        items.push(item);
      }
    }

    if (usedFallback) {
      items.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
    }

    if (expiredIds.length > 0) {
      void Promise.all(expiredIds.map((id) => deleteAudioFromFirestore(id))).catch(() => {});
    }

    return { items, lastDoc: hasMore ? lastDoc : null, hasMore };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchUserClonedVoices(
  userId: string,
  maxLimit = 25
): Promise<ClonedVoiceItem[]> {
  const path = 'clonedVoices';
  try {
    const safeLimit = Math.max(1, Math.min(50, Math.round(maxLimit)));
    const { snap, usedFallback } = await runIndexedQueryWithFallback(
      'clonedVoices',
      [
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(safeLimit),
      ],
      [where('userId', '==', userId), limit(safeLimit)]
    );

    const items: ClonedVoiceItem[] = [];
    snap.forEach((d) => {
      items.push({ id: d.id, ...d.data() } as ClonedVoiceItem);
    });

    if (usedFallback) {
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }

    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Scripts Writes & Batch Deletes ---

export async function saveScriptToFirestore(script: Omit<ScriptItem, 'userId'>, userId: string): Promise<void> {
  const path = `scripts/${script.id}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString().slice(0, 64);
  const expiresAtMs =
    typeof script.expiresAtMs === 'number' && script.expiresAtMs > 0
      ? Math.round(script.expiresAtMs)
      : nowMs + AUTO_BACKUP_TTL_MS;
  const expiresAt = (script.expiresAt || new Date(expiresAtMs).toISOString()).slice(0, 64);

  const mutableFields = {
    title: truncateUtf8Bytes(script.title || 'Untitled Script', 200),
    content: truncateUtf8Bytes(script.content || '', 50000),
    language: truncateUtf8Bytes(script.language || 'English', 50),
    tone: truncateUtf8Bytes(script.tone || 'auto', 50),
    updatedAt: nowIso,
    expiresAt,
    expiresAtMs,
  };

  try {
    const ref = doc(db, 'scripts', script.id);
    try {
      await updateDoc(ref, mutableFields);
    } catch (updateErr) {
      if (!isNotFoundFirestoreError(updateErr)) throw updateErr;
      await setDoc(ref, {
        id: script.id,
        userId,
        ...mutableFields,
        createdAt: (script.createdAt || nowIso).slice(0, 64),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveAutoScriptDraftToFirestore(
  userId: string,
  title: string,
  content: string,
  language = 'Auto-Synced Draft'
): Promise<void> {
  const draftId = `autosave_${userId}`;
  const path = `scripts/${draftId}`;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString().slice(0, 64);
  const expiresAtMs = nowMs + AUTO_BACKUP_TTL_MS;
  const expiresAt = new Date(expiresAtMs).toISOString().slice(0, 64);

  const mutableFields = {
    title: truncateUtf8Bytes(title || 'Studio Auto-Draft', 200),
    content: truncateUtf8Bytes(content || '', 50000),
    language: truncateUtf8Bytes(language, 50),
    tone: 'auto-sync',
    updatedAt: now,
    expiresAt,
    expiresAtMs,
  };

  try {
    const ref = doc(db, 'scripts', draftId);
    try {
      await updateDoc(ref, mutableFields);
    } catch (updateErr) {
      if (!isNotFoundFirestoreError(updateErr)) throw updateErr;
      await setDoc(ref, {
        id: draftId,
        userId,
        ...mutableFields,
        createdAt: now,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteScriptFromFirestore(scriptId: string): Promise<void> {
  const path = `scripts/${scriptId}`;
  try {
    await deleteDoc(doc(db, 'scripts', scriptId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteScriptsBatch(scriptIds: string[]): Promise<void> {
  if (scriptIds.length === 0) return;
  const path = 'scripts';
  try {
    for (let i = 0; i < scriptIds.length; i += DELETE_BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const id of scriptIds.slice(i, i + DELETE_BATCH_LIMIT)) {
        batch.delete(doc(db, 'scripts', id));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Audio Generations Writes, Chunking & Deletes ---

/**
 * Incrementally uploads only newly completed compressed audio parts to Firestore
 * and updates the parent AudioGeneration checkpoint document (used by 5s auto-sync & resume).
 */
export async function syncAudioPartsCheckpointToFirestore(params: {
  audioId: string;
  userId: string;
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
  createdAt?: string;
}): Promise<number> {
  const {
    audioId,
    userId,
    scriptTitle,
    fullScriptText,
    voiceName,
    voiceStyle,
    chunkSize,
    totalChunks,
    completedChunks,
    status,
    partClips,
    startUploadIndex,
    createdAt,
  } = params;

  const path = `audioGenerations/${audioId}`;
  const now = new Date().toISOString().slice(0, 64);
  const safeTitle = truncateUtf8Bytes(scriptTitle || 'YouTube Narration', 200);
  const safeText = truncateUtf8Bytes(fullScriptText || '', 1500);
  const safeFullScript = truncateUtf8Bytes(fullScriptText || '', 50000);
  const safeVoiceName = truncateUtf8Bytes(voiceName || 'Puck', 50);
  const safeVoiceStyle = truncateUtf8Bytes(voiceStyle || 'YouTube Creator Mastering', 100);
  const safeCreatedAt = (createdAt || now).slice(0, 64);

  // Flatten parts ensuring every chunk document stays <= 680,000 chars and within 120-chunk rule limit
  const maxAllowedChunks = Math.min(120, partClips.length);
  const newChunkPayloads: Array<{ index: number; data: string }> = [];
  for (let idx = Math.max(0, startUploadIndex); idx < maxAllowedChunks; idx++) {
    const clipData = partClips[idx];
    if (clipData && clipData.length <= 680_000) {
      newChunkPayloads.push({ index: idx, data: clipData });
    }
  }

  const nowMs = Date.now();
  const expiresAtMs = nowMs + AUTO_BACKUP_TTL_MS;
  const mutableParentFields = {
    scriptTitle: safeTitle,
    text: safeText,
    fullScriptText: safeFullScript,
    voiceName: safeVoiceName,
    voiceStyle: safeVoiceStyle,
    audioData: '',
    audioMimeType: 'audio/mpeg',
    chunkCount: maxAllowedChunks,
    chunkMode: 'parts' as const,
    chunkSize: Math.max(200, Math.min(5000, Math.round(chunkSize))),
    completedChunks: Math.max(0, Math.min(120, completedChunks)),
    totalChunks: Math.max(1, Math.min(120, totalChunks)),
    status,
    updatedAt: now,
    expiresAt: new Date(expiresAtMs).toISOString().slice(0, 64),
    expiresAtMs,
  };

  try {
    const parentRef = doc(db, 'audioGenerations', audioId);
    const firstSlice = newChunkPayloads.slice(0, FIRESTORE_CHUNKS_PER_BATCH);

    const commitFirstBatch = async (useUpdate: boolean) => {
      const batch = writeBatch(db);
      if (useUpdate) {
        batch.update(parentRef, mutableParentFields);
      } else {
        batch.set(parentRef, {
          id: audioId,
          userId,
          ...mutableParentFields,
          createdAt: safeCreatedAt,
        });
      }
      for (const chunk of firstSlice) {
        batch.set(doc(db, 'audioGenerations', audioId, 'chunks', `chunk_${chunk.index}`), {
          userId,
          index: chunk.index,
          data: chunk.data,
        });
      }
      await batch.commit();
    };

    if (startUploadIndex > 0) {
      try {
        await commitFirstBatch(true);
      } catch (updateErr) {
        if (!isNotFoundFirestoreError(updateErr)) throw updateErr;
        await commitFirstBatch(false);
      }
    } else {
      await commitFirstBatch(false);
    }

    // Commit any remaining new part docs in safe batches
    for (let i = FIRESTORE_CHUNKS_PER_BATCH; i < newChunkPayloads.length; i += FIRESTORE_CHUNKS_PER_BATCH) {
      const slice = newChunkPayloads.slice(i, i + FIRESTORE_CHUNKS_PER_BATCH);
      const batch = writeBatch(db);
      for (const chunk of slice) {
        batch.set(doc(db, 'audioGenerations', audioId, 'chunks', `chunk_${chunk.index}`), {
          userId,
          index: chunk.index,
          data: chunk.data,
        });
      }
      await batch.commit();
    }

    return partClips.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveAudioToFirestore(audio: Omit<AudioItem, 'userId'>, userId: string): Promise<void> {
  const path = `audioGenerations/${audio.id}`;
  const now = new Date().toISOString().slice(0, 64);
  const createdAt = (audio.createdAt || now).slice(0, 64);
  const safeScriptTitle = truncateUtf8Bytes(audio.scriptTitle || 'YouTube Narration', 200);
  const safeText = truncateUtf8Bytes(audio.text || '', 1500);
  const safeFullScript = truncateUtf8Bytes(audio.fullScriptText || audio.text || '', 50000);
  const safeVoiceName = truncateUtf8Bytes(audio.voiceName || 'Puck', 50);
  const safeVoiceStyle = truncateUtf8Bytes(audio.voiceStyle || 'YouTube Creator Mastering', 100);
  const audioMimeType = truncateUtf8Bytes(audio.audioMimeType || 'audio/wav', 32);

  const nowMs = Date.now();
  const expiresAtMs =
    typeof audio.expiresAtMs === 'number' && audio.expiresAtMs > 0
      ? Math.round(audio.expiresAtMs)
      : nowMs + AUTO_BACKUP_TTL_MS;
  const expiresAt = (audio.expiresAt || new Date(expiresAtMs).toISOString()).slice(0, 64);

  try {
    // Store audio binary in /chunks subcollection so parent docs and list queries stay compact
    const chunks: string[] = [];
    if (audio.audioData) {
      for (let i = 0; i < audio.audioData.length && chunks.length < 120; i += AUDIO_CHUNK_SIZE) {
        chunks.push(audio.audioData.slice(i, i + AUDIO_CHUNK_SIZE));
      }
    }

    const firstSlice = chunks.slice(0, FIRESTORE_CHUNKS_PER_BATCH);
    const firstBatch = writeBatch(db);
    firstBatch.set(doc(db, 'audioGenerations', audio.id), {
      id: audio.id,
      userId,
      scriptTitle: safeScriptTitle,
      text: safeText,
      fullScriptText: safeFullScript,
      voiceName: safeVoiceName,
      voiceStyle: safeVoiceStyle,
      audioData: '',
      audioMimeType,
      chunkCount: chunks.length,
      chunkMode: chunks.length > 0 ? 'bytes' : 'inline',
      completedChunks: Math.max(0, Math.min(120, audio.completedChunks ?? 1)),
      totalChunks: Math.max(1, Math.min(120, audio.totalChunks ?? 1)),
      status: audio.status ?? 'completed',
      createdAt,
      updatedAt: now,
      expiresAt,
      expiresAtMs,
    });

    firstSlice.forEach((chunkData, index) => {
      firstBatch.set(doc(db, 'audioGenerations', audio.id, 'chunks', `chunk_${index}`), {
        userId,
        index,
        data: chunkData,
      });
    });

    await firstBatch.commit();

    for (let i = FIRESTORE_CHUNKS_PER_BATCH; i < chunks.length; i += FIRESTORE_CHUNKS_PER_BATCH) {
      const slice = chunks.slice(i, i + FIRESTORE_CHUNKS_PER_BATCH);
      const batch = writeBatch(db);
      slice.forEach((chunkData, offset) => {
        const index = i + offset;
        batch.set(doc(db, 'audioGenerations', audio.id, 'chunks', `chunk_${index}`), {
          userId,
          index,
          data: chunkData,
        });
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function resolveAudioPartsFromFirestore(audio: AudioItem): Promise<string[]> {
  if (audio.audioData && audio.chunkMode !== 'parts') {
    return [audio.audioData];
  }
  const path = `audioGenerations/${audio.id}/chunks`;
  const uid = audio.userId || auth.currentUser?.uid;
  try {
    const q = uid
      ? query(
          collection(db, 'audioGenerations', audio.id, 'chunks'),
          where('userId', '==', uid),
          limit(120)
        )
      : query(
          collection(db, 'audioGenerations', audio.id, 'chunks'),
          orderBy('index', 'asc'),
          limit(120)
        );
    const snap = await getDocs(q);
    const indexedParts: Array<{ index: number; data: string }> = [];
    snap.forEach((d) => {
      const data = d.data() as { index?: number; data?: string };
      if (typeof data.data === 'string' && data.data.length > 0) {
        indexedParts.push({
          index: Number.isFinite(Number(data.index)) ? Number(data.index) : 0,
          data: data.data,
        });
      }
    });
    indexedParts.sort((a, b) => a.index - b.index);
    return indexedParts.map((p) => p.data);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function resolveAudioDataFromFirestore(audio: AudioItem): Promise<string> {
  if (audio.audioData) return audio.audioData;

  const parts = await resolveAudioPartsFromFirestore(audio);
  if (parts.length === 0) return '';

  if (audio.chunkMode === 'parts' || (audio.totalChunks && audio.totalChunks > 1)) {
    if (parts.length === 1) return parts[0];
    const { mergeBase64AudioClips } = await import('./audioUtils');
    return mergeBase64AudioClips(parts, 0.22);
  }

  return parts.join('');
}

export async function deleteAudioFromFirestore(audioId: string): Promise<void> {
  const path = `audioGenerations/${audioId}`;
  const uid = auth.currentUser?.uid;
  try {
    const chunksQuery = uid
      ? query(collection(db, 'audioGenerations', audioId, 'chunks'), where('userId', '==', uid), limit(120))
      : query(collection(db, 'audioGenerations', audioId, 'chunks'), limit(120));
    const chunksSnap = await getDocs(chunksQuery);
    if (chunksSnap.empty) {
      await deleteDoc(doc(db, 'audioGenerations', audioId));
      return;
    }

    const refs = chunksSnap.docs.map((d) => d.ref);
    for (let i = 0; i < refs.length; i += DELETE_BATCH_LIMIT) {
      const batch = writeBatch(db);
      const slice = refs.slice(i, i + DELETE_BATCH_LIMIT);
      slice.forEach((ref) => batch.delete(ref));
      if (i + DELETE_BATCH_LIMIT >= refs.length) {
        batch.delete(doc(db, 'audioGenerations', audioId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Cloned Voices ---

export async function saveClonedVoiceToFirestore(voice: Omit<ClonedVoiceItem, 'userId'>, userId: string): Promise<void> {
  const path = `clonedVoices/${voice.id}`;
  const nowIso = new Date().toISOString().slice(0, 64);
  try {
    await setDoc(doc(db, 'clonedVoices', voice.id), {
      id: voice.id,
      userId,
      voiceName: truncateUtf8Bytes(voice.voiceName || 'Custom Voice', 100),
      description: truncateUtf8Bytes(voice.description || '', 300),
      targetPitch: truncateUtf8Bytes(voice.targetPitch || '0', 50),
      baseVoice: truncateUtf8Bytes(voice.baseVoice || 'Puck', 50),
      personaPrompt: truncateUtf8Bytes(voice.personaPrompt || '', 1000),
      noiseGateEnabled: truncateUtf8Bytes(voice.noiseGateEnabled || 'true', 10),
      recommendedSpeed: truncateUtf8Bytes(voice.recommendedSpeed || '1.0', 20),
      createdAt: (voice.createdAt || nowIso).slice(0, 64),
      updatedAt: nowIso,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateClonedVoiceInFirestore(
  voiceId: string,
  updates: Partial<Omit<ClonedVoiceItem, 'id' | 'userId' | 'createdAt'>>
): Promise<void> {
  const path = `clonedVoices/${voiceId}`;
  const payload: Record<string, string> = {
    updatedAt: new Date().toISOString().slice(0, 64),
  };
  if (updates.voiceName !== undefined) payload.voiceName = truncateUtf8Bytes(updates.voiceName, 100);
  if (updates.description !== undefined) payload.description = truncateUtf8Bytes(updates.description, 300);
  if (updates.targetPitch !== undefined) payload.targetPitch = truncateUtf8Bytes(updates.targetPitch, 50);
  if (updates.baseVoice !== undefined) payload.baseVoice = truncateUtf8Bytes(updates.baseVoice, 50);
  if (updates.personaPrompt !== undefined) payload.personaPrompt = truncateUtf8Bytes(updates.personaPrompt, 1000);
  if (updates.noiseGateEnabled !== undefined) payload.noiseGateEnabled = truncateUtf8Bytes(updates.noiseGateEnabled, 10);
  if (updates.recommendedSpeed !== undefined) payload.recommendedSpeed = truncateUtf8Bytes(updates.recommendedSpeed, 20);

  try {
    await updateDoc(doc(db, 'clonedVoices', voiceId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteClonedVoiceFromFirestore(voiceId: string): Promise<void> {
  const path = `clonedVoices/${voiceId}`;
  try {
    await deleteDoc(doc(db, 'clonedVoices', voiceId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Video Dubbing Background Crash-Recovery & 24-Hour Auto-Cleanup ---

export const VIDEO_DUB_BACKUP_TTL_MS = 24 * 60 * 60 * 1000;

export interface VideoDubSessionRecord {
  id: string;
  userId: string;
  videoTitle: string;
  videoSizeBytes: number;
  videoDurationSec: number;
  analyzedUntilSec?: number;
  targetLanguage: string;
  detectedSourceLanguage?: string;
  dubTone: string;
  selectedVoiceId: string;
  modelMode: 'eco' | 'pro';
  totalSegments: number;
  dubbedSegmentsCount: number;
  status: 'analyzing' | 'dubbing' | 'ready' | 'downloaded';
  expiresAt: string;
  expiresAtMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface VideoDubSegmentInput {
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
}

function sanitizeFirestoreId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

function safeFiniteNonNeg(val: unknown, fallback = 0): number {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

/**
 * Incrementally backs up video dubbing timeline + newly dubbed segments to Firestore
 * with a 24-hour auto-expiry window so mobile/browser crashes never lose work.
 */
export async function syncVideoDubSessionToFirestore(params: {
  sessionId: string;
  userId: string;
  videoTitle: string;
  videoSizeBytes: number;
  videoDurationSec: number;
  analyzedUntilSec?: number;
  targetLanguage: string;
  detectedSourceLanguage?: string;
  dubTone: string;
  selectedVoiceId: string;
  modelMode: 'eco' | 'pro';
  segments: VideoDubSegmentInput[];
  segmentIndicesToSync: number[];
  previousTotalSegments?: number;
  status: 'analyzing' | 'dubbing' | 'ready' | 'downloaded';
  createdAt?: string;
  expiresAt?: string;
  expiresAtMs?: number;
}): Promise<number[]> {
  const safeSessionId = sanitizeFirestoreId(params.sessionId, 'dub');
  const path = `videoDubSessions/${safeSessionId}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString().slice(0, 64);
  const expiresAtMs = Math.max(1, Math.round(safeFiniteNonNeg(params.expiresAtMs, nowMs + VIDEO_DUB_BACKUP_TTL_MS)));
  const expiresAtIso = (params.expiresAt || new Date(expiresAtMs).toISOString()).slice(0, 64);

  const boundedSegments = params.segments.slice(0, 500);
  const dubbedSegmentsCount = boundedSegments.filter((s) => Boolean(s.audioBase64)).length;

  const sessionPayload: Record<string, unknown> = {
    id: safeSessionId,
    userId: params.userId,
    videoTitle: truncateUtf8Bytes(params.videoTitle || 'YouTube Video', 200),
    videoSizeBytes: Math.round(safeFiniteNonNeg(params.videoSizeBytes, 0)),
    videoDurationSec: safeFiniteNonNeg(params.videoDurationSec, 0),
    targetLanguage: truncateUtf8Bytes(params.targetLanguage || 'Hindi', 80),
    dubTone: truncateUtf8Bytes(params.dubTone || 'Natural YouTube Creator', 100),
    selectedVoiceId: truncateUtf8Bytes(params.selectedVoiceId || 'Puck', 80),
    modelMode: params.modelMode === 'pro' ? 'pro' : 'eco',
    totalSegments: boundedSegments.length,
    dubbedSegmentsCount: Math.min(boundedSegments.length, dubbedSegmentsCount),
    status: params.status,
    expiresAt: expiresAtIso,
    expiresAtMs,
    createdAt: (params.createdAt || nowIso).slice(0, 64),
    updatedAt: nowIso,
  };

  if (typeof params.analyzedUntilSec === 'number' && Number.isFinite(params.analyzedUntilSec) && params.analyzedUntilSec >= 0) {
    sessionPayload.analyzedUntilSec = params.analyzedUntilSec;
  }

  if (params.detectedSourceLanguage) {
    sessionPayload.detectedSourceLanguage = truncateUtf8Bytes(params.detectedSourceLanguage, 80);
  }

  // Compress segment audio clips before batch upload so every doc stays well under 680 KB
  const { compressBase64AudioForFirestore } = await import('./audioUtils');
  const uniqueIndices = Array.from(new Set(params.segmentIndicesToSync)).filter(
    (idx) => idx >= 0 && idx < boundedSegments.length
  );

  const segmentPayloads: Array<{ docId: string; index: number; data: Record<string, unknown> }> = [];
  for (const idx of uniqueIndices) {
    const seg = boundedSegments[idx];
    const safeSegId = sanitizeFirestoreId(seg.id, `seg_${idx}`);
    let safeAudio = '';
    if (seg.audioBase64) {
      try {
        const compressed = await compressBase64AudioForFirestore(seg.audioBase64, 640_000);
        if (compressed.audioData.length <= 660_000) {
          safeAudio = compressed.audioData;
        }
      } catch {
        safeAudio = seg.audioBase64.length <= 660_000 ? seg.audioBase64 : '';
      }
    }

    const startSec = safeFiniteNonNeg(seg.startSec, 0);
    const endSec = Math.max(startSec, safeFiniteNonNeg(seg.endSec, startSec + 0.5));
    const payload: Record<string, unknown> = {
      userId: params.userId,
      index: idx,
      segId: safeSegId,
      startSec,
      endSec,
      speaker: truncateUtf8Bytes(seg.speaker || 'Narrator', 80),
      originalText: truncateUtf8Bytes(seg.originalText || '', 2000),
      dubbedText: truncateUtf8Bytes(seg.dubbedText || '', 2000),
      emotionStyle: truncateUtf8Bytes(seg.emotionStyle || '', 120),
      audioBase64: safeAudio,
    };
    if (seg.voiceId) payload.voiceId = truncateUtf8Bytes(seg.voiceId, 80);
    if (seg.effectPreset) payload.effectPreset = truncateUtf8Bytes(seg.effectPreset, 40);
    if (typeof seg.audioDurationSec === 'number' && Number.isFinite(seg.audioDurationSec) && seg.audioDurationSec >= 0) {
      payload.audioDurationSec = seg.audioDurationSec;
    }

    segmentPayloads.push({ docId: `seg_${idx}`, index: idx, data: payload });
  }

  const prevCount = Math.min(500, Math.max(0, Math.round(params.previousTotalSegments || 0)));
  const staleDocIds: string[] = [];
  for (let idx = boundedSegments.length; idx < prevCount; idx++) {
    staleDocIds.push(`seg_${idx}`);
  }

  try {
    const firstSlice = segmentPayloads.slice(0, FIRESTORE_CHUNKS_PER_BATCH);
    const firstBatch = writeBatch(db);
    firstBatch.set(doc(db, 'videoDubSessions', safeSessionId), sessionPayload);
    for (const item of firstSlice) {
      firstBatch.set(
        doc(db, 'videoDubSessions', safeSessionId, 'segments', item.docId),
        item.data
      );
    }
    const maxInlineDeletes = Math.max(0, DELETE_BATCH_LIMIT - 1 - firstSlice.length);
    if (staleDocIds.length > 0 && staleDocIds.length <= maxInlineDeletes) {
      for (const staleId of staleDocIds) {
        firstBatch.delete(doc(db, 'videoDubSessions', safeSessionId, 'segments', staleId));
      }
    }
    await firstBatch.commit();

    for (let i = FIRESTORE_CHUNKS_PER_BATCH; i < segmentPayloads.length; i += FIRESTORE_CHUNKS_PER_BATCH) {
      const slice = segmentPayloads.slice(i, i + FIRESTORE_CHUNKS_PER_BATCH);
      const batch = writeBatch(db);
      for (const item of slice) {
        batch.set(
          doc(db, 'videoDubSessions', safeSessionId, 'segments', item.docId),
          item.data
        );
      }
      await batch.commit();
    }

    if (staleDocIds.length > maxInlineDeletes) {
      for (let i = 0; i < staleDocIds.length; i += DELETE_BATCH_LIMIT) {
        const batch = writeBatch(db);
        for (const staleId of staleDocIds.slice(i, i + DELETE_BATCH_LIMIT)) {
          batch.delete(doc(db, 'videoDubSessions', safeSessionId, 'segments', staleId));
        }
        await batch.commit();
      }
    }

    return segmentPayloads.map((s) => s.index);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Loads active (< 24h) video dubbing backups ordered newest-first for recovery and
 * cleans up any expired (> 24h) or already-downloaded backups from Firestore.
 */
export async function loadActiveVideoDubSessionsFromFirestore(
  userId: string,
  maxLimit = 10
): Promise<VideoDubSessionRecord[]> {
  const path = 'videoDubSessions';
  try {
    const safeLimit = Math.max(1, Math.min(25, Math.round(maxLimit)));
    const { snap, usedFallback } = await runIndexedQueryWithFallback(
      'videoDubSessions',
      [
        where('userId', '==', userId),
        orderBy('updatedAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(safeLimit),
      ],
      [where('userId', '==', userId), limit(safeLimit)]
    );

    const nowMs = Date.now();
    const active: VideoDubSessionRecord[] = [];
    const expiredIds: string[] = [];

    for (const docSnap of snap.docs) {
      const data = docSnap.data() as VideoDubSessionRecord;
      if ((data.expiresAtMs && data.expiresAtMs <= nowMs) || data.status === 'downloaded') {
        expiredIds.push(docSnap.id);
      } else {
        active.push({ ...data, id: docSnap.id });
      }
    }

    if (usedFallback) {
      active.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    }

    if (expiredIds.length > 0) {
      void Promise.all(expiredIds.map((id) => deleteVideoDubSessionFromFirestore(id))).catch(() => {});
    }

    return active;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadVideoDubSegmentsFromFirestore(
  sessionId: string,
  expectedTotalSegments = 500
): Promise<VideoDubSegmentInput[]> {
  const safeId = sanitizeFirestoreId(sessionId, 'dub');
  const path = `videoDubSessions/${safeId}/segments`;
  const uid = auth.currentUser?.uid;
  try {
    const cap = Math.max(1, Math.min(500, Math.round(expectedTotalSegments || 500)));
    const q = uid
      ? query(
          collection(db, 'videoDubSessions', safeId, 'segments'),
          where('userId', '==', uid),
          limit(cap)
        )
      : query(
          collection(db, 'videoDubSessions', safeId, 'segments'),
          orderBy('index', 'asc'),
          limit(cap)
        );
    const snap = await getDocs(q);
    const indexedSegments: Array<{ index: number; item: VideoDubSegmentInput }> = [];

    snap.forEach((d) => {
      const raw = d.data() as Record<string, any>;
      const index = Number(raw.index ?? -1);
      if (!Number.isInteger(index) || index < 0 || index >= cap) return;
      indexedSegments.push({
        index,
        item: {
          id: String(raw.segId || d.id),
          startSec: Number(raw.startSec ?? 0),
          endSec: Number(raw.endSec ?? 0.5),
          speaker: String(raw.speaker || 'Narrator'),
          originalText: String(raw.originalText || ''),
          dubbedText: String(raw.dubbedText || ''),
          emotionStyle: String(raw.emotionStyle || 'Natural conversational delivery'),
          voiceId: raw.voiceId ? String(raw.voiceId) : undefined,
          effectPreset: raw.effectPreset ? String(raw.effectPreset) : undefined,
          audioBase64: raw.audioBase64 ? String(raw.audioBase64) : undefined,
          audioDurationSec:
            typeof raw.audioDurationSec === 'number' ? raw.audioDurationSec : undefined,
        },
      });
    });

    indexedSegments.sort((a, b) => a.index - b.index);
    return indexedSegments.map((entry) => entry.item);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteVideoDubSessionFromFirestore(sessionId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(sessionId, 'dub');
  const path = `videoDubSessions/${safeId}`;
  const uid = auth.currentUser?.uid;
  try {
    const segQuery = uid
      ? query(collection(db, 'videoDubSessions', safeId, 'segments'), where('userId', '==', uid), limit(500))
      : query(collection(db, 'videoDubSessions', safeId, 'segments'), limit(500));
    const segSnap = await getDocs(segQuery);
    if (segSnap.empty) {
      await deleteDoc(doc(db, 'videoDubSessions', safeId));
      return;
    }

    const refs = segSnap.docs.map((d) => d.ref);
    for (let i = 0; i < refs.length; i += DELETE_BATCH_LIMIT) {
      const batch = writeBatch(db);
      const slice = refs.slice(i, i + DELETE_BATCH_LIMIT);
      slice.forEach((ref) => batch.delete(ref));
      if (i + DELETE_BATCH_LIMIT >= refs.length) {
        batch.delete(doc(db, 'videoDubSessions', safeId));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
