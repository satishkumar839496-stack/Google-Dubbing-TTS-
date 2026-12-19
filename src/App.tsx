import React, { useState, useEffect } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  testConnection,
  ScriptItem,
  AudioItem,
  ClonedVoiceItem,
  FirestoreCursor,
  isFirestoreRecordExpired24h,
  AUTO_BACKUP_TTL_MS,
  fetchUserClonedVoices,
  fetchUserAudioCount,
  fetchUserScriptsPage,
  fetchUserAudiosPage,
  saveScriptToFirestore,
  saveAutoScriptDraftToFirestore,
  deleteScriptFromFirestore,
  saveAudioToFirestore,
  syncAudioPartsCheckpointToFirestore,
  deleteAudioFromFirestore,
  resolveAudioDataFromFirestore,
  resolveAudioPartsFromFirestore,
  saveClonedVoiceToFirestore,
  updateClonedVoiceInFirestore,
  deleteClonedVoiceFromFirestore,
} from './lib/firebase';
import { compressBase64AudioForFirestore, mergeBase64AudioClips, parseApiJsonResponse } from './lib/audioUtils';
import {
  LocalAudioSession,
  LocalSavedScript,
  LOCAL_AUTO_BACKUP_TTL_MS,
  isLocalRecordExpired24h,
  saveLocalScriptDraft,
  loadLocalScriptDraft,
  saveLocalSavedScript,
  loadAllLocalSavedScripts,
  deleteLocalSavedScript,
  saveLocalAudioSession,
  loadAllLocalAudioSessions,
  deleteLocalAudioSession,
} from './lib/localRecovery';
import { Header, SystemVerificationResult, AppTab } from './components/Header';
import { ScriptEditor } from './components/ScriptEditor';
import {
  VoiceSynthesisStudio,
  AutoSpeechRequest,
  CalibrationRequest,
  LoadedAudioRequest,
  ResumeAudioRequest,
  AudioCheckpointPayload,
  GeneratedAudioPayload,
  DEFAULT_SPEECH_CHUNK_SIZE,
} from './components/VoiceSynthesisStudio';
import { VoiceLab } from './components/VoiceLab';
import { LiveVoiceCopilot } from './components/LiveVoiceCopilot';
import { VideoDubbingStudio, BackgroundDubbingStatus } from './components/VideoDubbingStudio';
import { VoiceCleanerStudio } from './components/VoiceCleanerStudio';
import { AudioHistoryDrawer } from './components/AudioHistoryDrawer';
import { SettingsScreen } from './components/SettingsScreen';
import { DocumentationScreen } from './components/DocumentationScreen';
import { Video, CheckCircle, AlertCircle, X, RotateCcw, Cloud, RefreshCw } from 'lucide-react';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('studio');
  const [scriptTitle, setScriptTitle] = useState('');
  const [scriptText, setScriptText] = useState('');

  // Firestore & 24h Local IndexedDB Library State
  const [savedScripts, setSavedScripts] = useState<ScriptItem[]>([]);
  const [savedAudios, setSavedAudios] = useState<AudioItem[]>([]);
  const [localScripts, setLocalScripts] = useState<ScriptItem[]>([]);
  const [localAudios, setLocalAudios] = useState<AudioItem[]>([]);
  const [clonedVoices, setClonedVoices] = useState<ClonedVoiceItem[]>([]);

  // Drawer & UI
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<'audios' | 'scripts'>('audios');
  const [isSavingScript, setIsSavingScript] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [cloudAudioCount, setCloudAudioCount] = useState<number | null>(null);
  const [hasMoreAudios, setHasMoreAudios] = useState(false);
  const [hasMoreScripts, setHasMoreScripts] = useState(false);
  const [isLoadingInitialLibrary, setIsLoadingInitialLibrary] = useState(false);
  const [isRefreshingLibrary, setIsRefreshingLibrary] = useState(false);
  const [isLoadingMoreAudios, setIsLoadingMoreAudios] = useState(false);
  const [isLoadingMoreScripts, setIsLoadingMoreScripts] = useState(false);
  const [autoSpeechRequest, setAutoSpeechRequest] = useState<AutoSpeechRequest | null>(null);
  const [calibrationRequest, setCalibrationRequest] = useState<CalibrationRequest | null>(null);
  const [loadedAudioRequest, setLoadedAudioRequest] = useState<LoadedAudioRequest | null>(null);
  const [resumeAudioRequest, setResumeAudioRequest] = useState<ResumeAudioRequest | null>(null);
  const [recoveredSession, setRecoveredSession] = useState<LocalAudioSession | null>(null);
  const [naturalExpressions, setNaturalExpressions] = useState<boolean>(true);
  const [bgDubStatus, setBgDubStatus] = useState<BackgroundDubbingStatus | null>(null);
  const [externalDubMediaRequest, setExternalDubMediaRequest] = useState<{
    id: number;
    file: File;
  } | null>(null);
  const [systemVerify, setSystemVerify] = useState<SystemVerificationResult | null>(null);
  const [isVerifyingSystem, setIsVerifyingSystem] = useState<boolean>(false);
  const [preferredTextModel, setPreferredTextModel] = useState<string>(() => {
    try {
      return localStorage.getItem('voxtube_pref_text_model') || 'gemini-3.5-flash-lite';
    } catch {
      return 'gemini-3.5-flash-lite';
    }
  });
  const [preferredTtsModel, setPreferredTtsModel] = useState<string>(() => {
    try {
      return localStorage.getItem('voxtube_pref_tts_model') || 'auto';
    } catch {
      return 'auto';
    }
  });
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const scriptDirtyForFirebaseRef = React.useRef(false);
  const lastScriptSyncedRef = React.useRef<string>('');
  const draftLoadedRef = React.useRef(false);
  const activeAutoScriptIdRef = React.useRef<string>(`script_auto_${Date.now()}`);
  const activeAutoScriptCreatedAtRef = React.useRef<string>(new Date().toISOString());
  const lastAutoScriptSigRef = React.useRef<string>('');
  const scriptTitleRef = React.useRef(scriptTitle);
  const scriptTextRef = React.useRef(scriptText);
  scriptTitleRef.current = scriptTitle;
  scriptTextRef.current = scriptText;
  const audiosCursorRef = React.useRef<FirestoreCursor | null>(null);
  const scriptsCursorRef = React.useRef<FirestoreCursor | null>(null);
  const audiosLoadedFromCloudRef = React.useRef(false);
  const scriptsLoadedFromCloudRef = React.useRef(false);

  const mapLocalScriptToItem = (s: LocalSavedScript): ScriptItem => ({
    id: s.id,
    userId: user?.uid || 'local',
    title: s.title,
    content: s.content,
    language: s.language || 'Auto',
    tone: s.tone || 'auto',
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    expiresAt: s.expiresAt,
    expiresAtMs: s.expiresAtMs,
  });

  const mapLocalAudioToItem = (s: LocalAudioSession): AudioItem => ({
    id: s.id,
    userId: user?.uid || 'local',
    scriptTitle: s.scriptTitle,
    text: s.fullScriptText,
    fullScriptText: s.fullScriptText,
    voiceName: s.voiceName,
    voiceStyle: s.voiceStyle,
    audioData: s.partClips.length === 1 ? s.partClips[0] : '',
    audioMimeType: s.audioMimeType || (s.partClips.length === 1 ? 'audio/mpeg' : 'audio/wav'),
    chunkCount: s.partClips.length,
    chunkMode: s.partClips.length > 1 ? 'parts' : 'inline',
    chunkSize: s.chunkSize,
    completedChunks: s.completedChunks,
    totalChunks: s.totalChunks,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    expiresAt: s.expiresAt,
    expiresAtMs: s.expiresAtMs,
  });

  const refreshLocalLibrary = React.useCallback(async () => {
    try {
      const [lScripts, lAudios] = await Promise.all([
        loadAllLocalSavedScripts(),
        loadAllLocalAudioSessions(),
      ]);
      setLocalScripts(lScripts.map(mapLocalScriptToItem));
      setLocalAudios(lAudios.filter((a) => a.partClips.length > 0).map(mapLocalAudioToItem));
    } catch {
      // Ignore IDB read issues
    }
  }, [user?.uid]);

  const mergedAudios = React.useMemo(() => {
    const byId = new Map<string, AudioItem>();
    for (const item of localAudios) {
      if (!isLocalRecordExpired24h(item.expiresAtMs, item.updatedAt || item.createdAt)) {
        byId.set(item.id, item);
      }
    }
    for (const cloudItem of savedAudios) {
      if (isFirestoreRecordExpired24h(cloudItem.expiresAtMs, cloudItem.updatedAt || cloudItem.createdAt)) {
        continue;
      }
      const existing = byId.get(cloudItem.id);
      if (
        !existing ||
        (cloudItem.completedChunks || 0) >= (existing.completedChunks || 0) ||
        Boolean(cloudItem.audioData)
      ) {
        byId.set(cloudItem.id, {
          ...existing,
          ...cloudItem,
          audioData: cloudItem.audioData || existing?.audioData || '',
          expiresAtMs:
            cloudItem.expiresAtMs ||
            existing?.expiresAtMs ||
            (Date.parse(cloudItem.updatedAt || cloudItem.createdAt) || Date.now()) + AUTO_BACKUP_TTL_MS,
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
  }, [localAudios, savedAudios]);

  const mergedScripts = React.useMemo(() => {
    const byId = new Map<string, ScriptItem>();
    for (const item of localScripts) {
      if (!isLocalRecordExpired24h(item.expiresAtMs, item.updatedAt || item.createdAt)) {
        byId.set(item.id, item);
      }
    }
    for (const cloudItem of savedScripts) {
      if (isFirestoreRecordExpired24h(cloudItem.expiresAtMs, cloudItem.updatedAt || cloudItem.createdAt)) {
        continue;
      }
      const existing = byId.get(cloudItem.id);
      if (!existing || (cloudItem.updatedAt || '') >= (existing.updatedAt || '')) {
        byId.set(cloudItem.id, {
          ...existing,
          ...cloudItem,
          expiresAtMs:
            cloudItem.expiresAtMs ||
            existing?.expiresAtMs ||
            (Date.parse(cloudItem.updatedAt || cloudItem.createdAt) || Date.now()) + AUTO_BACKUP_TTL_MS,
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
  }, [localScripts, savedScripts]);

  const showToast = (type: 'success' | 'error' | 'info', text: string) => {
    setToastMessage({ type, text });
  };

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 4500);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  const verifySystemConnection = React.useCallback(
    async (showResultToast = false, fullCheck = false) => {
      setIsVerifyingSystem(true);
      try {
        const res = await fetch('/api/system/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            preferredTextModel,
            preferredTtsModel,
            fullCheck,
          }),
        });
        const data = await parseApiJsonResponse(res);
        if (data && typeof data === 'object' && 'connected' in data) {
          setSystemVerify(data as SystemVerificationResult);
          if (showResultToast) {
            showToast(
              data.connected ? 'success' : 'error',
              data.message || (data.connected ? 'Verified & Connected!' : 'Verification failed.')
            );
          }
        }
      } catch (err: any) {
        if (showResultToast) {
          showToast('error', err?.message || 'Failed to verify connection.');
        }
      } finally {
        setIsVerifyingSystem(false);
      }
    },
    [preferredTextModel, preferredTtsModel]
  );

  const handleResetLocalPreferences = () => {
    try {
      localStorage.removeItem('voxtube_pref_text_model');
      localStorage.removeItem('voxtube_pref_tts_model');
    } catch {
      // ignore storage errors
    }
    setPreferredTextModel('gemini-3.5-flash-lite');
    setPreferredTtsModel('auto');
    showToast('success', 'Removed local browser model preferences and restored defaults.');
  };

  useEffect(() => {
    try {
      localStorage.setItem('voxtube_pref_text_model', preferredTextModel);
    } catch {
      // ignore storage errors
    }
  }, [preferredTextModel]);

  useEffect(() => {
    try {
      localStorage.setItem('voxtube_pref_tts_model', preferredTtsModel);
    } catch {
      // ignore storage errors
    }
  }, [preferredTtsModel]);

  // Monitor Network Online/Offline status for PWA + Restore local script/audio recovery on boot
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void testConnection();
    void verifySystemConnection(false);

    void (async () => {
      const draft = await loadLocalScriptDraft();
      if (!draftLoadedRef.current && draft && draft.content && draft.content.trim()) {
        draftLoadedRef.current = true;
        setScriptTitle((prev) => (!prev && draft.title ? draft.title : prev));
        setScriptText((prev) => (!prev ? draft.content : prev));
        lastScriptSyncedRef.current = `${draft.title}::${draft.content}`;
      } else {
        draftLoadedRef.current = true;
      }

      const [allLocalAudios] = await Promise.all([
        loadAllLocalAudioSessions(),
        refreshLocalLibrary(),
      ]);

      // Only surface recovery banner for truly interrupted/incomplete audio sessions (completed tracks appear in Library!)
      const incompleteAudio = allLocalAudios.find(
        (s) => s.partClips.length > 0 && (s.status !== 'completed' || s.partClips.length < s.totalChunks)
      );
      if (incompleteAudio) {
        setRecoveredSession(incompleteAudio);
      }
    })();

    // Periodic 60s expiry sweep so >24h scripts and audio tracks disappear automatically
    const expirySweepTimer = window.setInterval(() => {
      void refreshLocalLibrary();
    }, 60_000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(expirySweepTimer);
    };
  }, [refreshLocalLibrary]);

  // Save script locally right away & mark dirty for 5-second Firebase sync
  useEffect(() => {
    if (!draftLoadedRef.current) return;
    if (!scriptText.trim() && !scriptTitle.trim()) return;
    const signature = `${scriptTitle}::${scriptText}`;
    if (signature === lastScriptSyncedRef.current) return;

    scriptDirtyForFirebaseRef.current = true;
    const localTimer = window.setTimeout(() => {
      void saveLocalScriptDraft({
        id: 'active_draft',
        title: scriptTitle,
        content: scriptText,
        updatedAt: new Date().toISOString(),
      });
    }, 600);

    return () => window.clearTimeout(localTimer);
  }, [scriptTitle, scriptText]);

  // 5-second periodic Firebase auto-sync for active script edits (reads refs so typing never resets timer)
  useEffect(() => {
    if (!user) return;
    const intervalId = window.setInterval(() => {
      const snapshotText = scriptTextRef.current;
      if (!scriptDirtyForFirebaseRef.current || !snapshotText.trim()) return;
      scriptDirtyForFirebaseRef.current = false;
      const snapshotTitle = scriptTitleRef.current;
      lastScriptSyncedRef.current = `${snapshotTitle}::${snapshotText}`;
      void saveAutoScriptDraftToFirestore(user.uid, snapshotTitle, snapshotText).catch(() => {
        scriptDirtyForFirebaseRef.current = true;
      });
    }, 5000);

    return () => window.clearInterval(intervalId);
  }, [user]);

  // When user signs in (or reloads signed in), automatically upload any unsynced local audio recovery parts to Firebase
  useEffect(() => {
    if (!user || !recoveredSession || recoveredSession.partClips.length === 0) return;
    if (recoveredSession.syncedToFirebaseCount >= recoveredSession.partClips.length) return;

    let cancelled = false;
    void (async () => {
      try {
        const uploaded = await syncAudioPartsCheckpointToFirestore({
          audioId: recoveredSession.id,
          userId: user.uid,
          scriptTitle: recoveredSession.scriptTitle,
          fullScriptText: recoveredSession.fullScriptText,
          voiceName: recoveredSession.voiceName,
          voiceStyle: recoveredSession.voiceStyle,
          chunkSize: recoveredSession.chunkSize || DEFAULT_SPEECH_CHUNK_SIZE,
          totalChunks: recoveredSession.totalChunks,
          completedChunks: recoveredSession.completedChunks,
          status:
            recoveredSession.completedChunks >= recoveredSession.totalChunks
              ? 'completed'
              : 'paused',
          partClips: recoveredSession.partClips,
          startUploadIndex: recoveredSession.syncedToFirebaseCount || 0,
          createdAt: recoveredSession.createdAt,
        });
        if (cancelled) return;
        const updatedSession: LocalAudioSession = {
          ...recoveredSession,
          syncedToFirebaseCount: uploaded,
          updatedAt: new Date().toISOString(),
        };
        await saveLocalAudioSession(updatedSession);
        if (updatedSession.status === 'completed') {
          setRecoveredSession(null);
        } else {
          setRecoveredSession(updatedSession);
        }
        void refreshLocalLibrary();
        showToast('success', `Auto-synced recovered audio (${uploaded}/${recoveredSession.totalChunks} parts) to Firebase Library!`);
      } catch {
        // Keep local copy safe for retry
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, recoveredSession?.id, refreshLocalLibrary]);

  // Firebase Auth State Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribe();
  }, []);

  // Fetch bounded user voices & lightweight audio count on login (avoid eager collection listeners)
  useEffect(() => {
    audiosCursorRef.current = null;
    scriptsCursorRef.current = null;
    audiosLoadedFromCloudRef.current = false;
    scriptsLoadedFromCloudRef.current = false;
    setHasMoreAudios(false);
    setHasMoreScripts(false);

    if (!user) {
      setSavedScripts([]);
      setSavedAudios([]);
      setCloudAudioCount(null);
      setClonedVoices([]);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const [voices, audioCount] = await Promise.all([
          fetchUserClonedVoices(user.uid, 25),
          fetchUserAudioCount(user.uid).catch(() => null),
        ]);
        if (cancelled) return;
        setClonedVoices(voices);
        setCloudAudioCount(audioCount);
      } catch (error: any) {
        console.warn('Firestore initial metadata load note:', error?.message || error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const LIBRARY_PAGE_SIZE = 12;

  const mergeByIdNewest = <T extends { id: string }>(prev: T[], next: T[]): T[] => {
    const map = new Map<string, T>();
    for (const item of prev) map.set(item.id, item);
    for (const item of next) map.set(item.id, item);
    return Array.from(map.values());
  };

  const loadInitialLibraryPages = React.useCallback(
    async (forceRefresh = false) => {
      if (!user) return;
      if (!forceRefresh && audiosLoadedFromCloudRef.current && scriptsLoadedFromCloudRef.current) {
        return;
      }
      if (forceRefresh) {
        setIsRefreshingLibrary(true);
      } else {
        setIsLoadingInitialLibrary(true);
      }
      try {
        const [audPage, scrPage, count] = await Promise.all([
          fetchUserAudiosPage(user.uid, LIBRARY_PAGE_SIZE, null),
          fetchUserScriptsPage(user.uid, LIBRARY_PAGE_SIZE, null),
          fetchUserAudioCount(user.uid).catch(() => null),
        ]);
        audiosCursorRef.current = audPage.lastDoc;
        scriptsCursorRef.current = scrPage.lastDoc;
        audiosLoadedFromCloudRef.current = true;
        scriptsLoadedFromCloudRef.current = true;
        setHasMoreAudios(audPage.hasMore);
        setHasMoreScripts(scrPage.hasMore);
        setSavedAudios(audPage.items);
        setSavedScripts(scrPage.items);
        if (count !== null) {
          setCloudAudioCount(count);
        }
      } catch (err: any) {
        console.warn('Library cloud load note:', err?.message || err);
      } finally {
        setIsLoadingInitialLibrary(false);
        setIsRefreshingLibrary(false);
      }
    },
    [user]
  );

  // Lazy-load page 1 of scripts & audio tracks only when Library drawer is opened
  useEffect(() => {
    if (isHistoryOpen && user) {
      void loadInitialLibraryPages(false);
    }
  }, [isHistoryOpen, user, loadInitialLibraryPages]);

  const handleLoadMoreAudios = async () => {
    if (!user || isLoadingMoreAudios || !hasMoreAudios || !audiosCursorRef.current) return;
    setIsLoadingMoreAudios(true);
    try {
      const page = await fetchUserAudiosPage(user.uid, LIBRARY_PAGE_SIZE, audiosCursorRef.current);
      audiosCursorRef.current = page.lastDoc;
      setHasMoreAudios(page.hasMore);
      setSavedAudios((prev) => mergeByIdNewest(prev, page.items));
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load older audio tracks.');
    } finally {
      setIsLoadingMoreAudios(false);
    }
  };

  const handleLoadMoreScripts = async () => {
    if (!user || isLoadingMoreScripts || !hasMoreScripts || !scriptsCursorRef.current) return;
    setIsLoadingMoreScripts(true);
    try {
      const page = await fetchUserScriptsPage(user.uid, LIBRARY_PAGE_SIZE, scriptsCursorRef.current);
      scriptsCursorRef.current = page.lastDoc;
      setHasMoreScripts(page.hasMore);
      setSavedScripts((prev) => mergeByIdNewest(prev, page.items));
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load older saved scripts.');
    } finally {
      setIsLoadingMoreScripts(false);
    }
  };

  // Handler: Auto-save every pasted / translated / generated script for 24h locally + Firebase (when signed in)
  const handleAutoSaveScriptSnapshot = React.useCallback(
    async (
      title: string,
      content: string,
      language: string,
      tone: string,
      source: 'pasted' | 'generated' | 'translated' | 'edited' | 'manual'
    ) => {
      const trimmed = (content || '').trim();
      if (!trimmed) return;

      const cleanTitle = (title || '').trim() || trimmed.slice(0, 40) + (trimmed.length > 40 ? '...' : '');
      const sig = `${cleanTitle}::${trimmed}::${language}::${source}`;
      if (sig === lastAutoScriptSigRef.current) return;
      lastAutoScriptSigRef.current = sig;

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (source === 'pasted' || source === 'translated' || source === 'generated') {
        activeAutoScriptIdRef.current = `script_${nowMs}`;
        activeAutoScriptCreatedAtRef.current = nowIso;
      }
      const scriptId = activeAutoScriptIdRef.current;
      const createdIso = activeAutoScriptCreatedAtRef.current || nowIso;
      const expiresAtMs = nowMs + LOCAL_AUTO_BACKUP_TTL_MS;
      const expiresAt = new Date(expiresAtMs).toISOString();

      await saveLocalSavedScript({
        id: scriptId,
        title: cleanTitle,
        content: trimmed,
        language: language || 'Auto',
        tone: tone || 'auto',
        source,
        createdAt: createdIso,
        updatedAt: nowIso,
        expiresAt,
        expiresAtMs,
      });
      void refreshLocalLibrary();

      if (user) {
        const cloudRecord: ScriptItem = {
          id: scriptId,
          userId: user.uid,
          title: cleanTitle,
          content: trimmed,
          language: language || 'Auto',
          tone: tone || 'auto',
          createdAt: createdIso,
          updatedAt: nowIso,
          expiresAt,
          expiresAtMs,
        };
        setSavedScripts((prev) => [cloudRecord, ...prev.filter((s) => s.id !== scriptId)]);
        void saveScriptToFirestore(cloudRecord, user.uid).catch(() => {});
      }
    },
    [user, refreshLocalLibrary]
  );

  // Handler: Save script manually (always saves locally for 24h + Firebase when signed in)
  const handleSaveScript = async (title: string, content: string, language: string, tone: string) => {
    try {
      setIsSavingScript(true);
      const cleanTitle = title.trim() || 'Untitled Script';
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresAtMs = nowMs + LOCAL_AUTO_BACKUP_TTL_MS;
      const expiresAt = new Date(expiresAtMs).toISOString();
      const scriptId = `script_${nowMs}`;

      await saveLocalSavedScript({
        id: scriptId,
        title: cleanTitle,
        content,
        language,
        tone,
        source: 'manual',
        createdAt: nowIso,
        updatedAt: nowIso,
        expiresAt,
        expiresAtMs,
      });
      await refreshLocalLibrary();

      if (user) {
        const newScript: ScriptItem = {
          id: scriptId,
          userId: user.uid,
          title: cleanTitle,
          content,
          language,
          tone,
          createdAt: nowIso,
          updatedAt: nowIso,
          expiresAt,
          expiresAtMs,
        };
        await saveScriptToFirestore(newScript, user.uid);
        setSavedScripts((prev) => [newScript, ...prev.filter((s) => s.id !== scriptId)]);
        showToast('success', `Saved "${cleanTitle}" to Cloud & 24h Local Library!`);
      } else {
        showToast('success', `Saved "${cleanTitle}" locally (auto-deletes in 24h)!`);
      }
    } catch (err: any) {
      console.error('Save script error:', err);
      showToast('error', err?.message || 'Failed to save script.');
    } finally {
      setIsSavingScript(false);
    }
  };

  // Handler: Delete script from both Local & Cloud Library
  const handleDeleteScript = async (id: string) => {
    try {
      await deleteLocalSavedScript(id);
      setSavedScripts((prev) => prev.filter((s) => s.id !== id));
      if (user) {
        await deleteScriptFromFirestore(id).catch(() => {});
      }
      await refreshLocalLibrary();
      showToast('success', 'Script deleted from Library.');
    } catch (err: any) {
      console.error('Delete script error:', err);
      showToast('error', err?.message || 'Failed to delete script.');
    }
  };

  // Handler: Generated audio saved (local IDB is already updated inside VoiceSynthesisStudio; sync to Firestore if signed in)
  const handleAudioGenerated = async (payload: GeneratedAudioPayload) => {
    void refreshLocalLibrary();
    if (!user) return;
    try {
      const { audioData: compressedAudio, audioMimeType } =
        await compressBase64AudioForFirestore(payload.audioData);
      const titleToSave =
        payload.scriptTitle?.trim() ||
        scriptTitle.trim() ||
        payload.text.slice(0, 35) + '...';
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const expiresAtMs = nowMs + AUTO_BACKUP_TTL_MS;
      const audioId = payload.id || `audio_${nowMs}`;
      const newAudio: AudioItem = {
        id: audioId,
        userId: user.uid,
        scriptTitle: titleToSave,
        text: payload.text,
        fullScriptText: payload.text,
        voiceName: payload.voiceName,
        voiceStyle: payload.voiceStyle || 'YouTube Creator Mastering',
        audioData: compressedAudio,
        audioMimeType: audioMimeType || payload.audioMimeType,
        chunkMode: compressedAudio ? 'bytes' : 'inline',
        chunkSize: payload.chunkSize || DEFAULT_SPEECH_CHUNK_SIZE,
        completedChunks: payload.completedChunks ?? 1,
        totalChunks: payload.totalChunks ?? 1,
        status: 'completed',
        createdAt: nowIso,
        updatedAt: nowIso,
        expiresAt: new Date(expiresAtMs).toISOString(),
        expiresAtMs,
      };
      await saveAudioToFirestore(newAudio, user.uid);
      const isNewToState = !savedAudios.some((a) => a.id === audioId);
      setSavedAudios((prev) => [{ ...newAudio, audioData: '' }, ...prev.filter((a) => a.id !== audioId)]);
      if (isNewToState) {
        setCloudAudioCount((c) => (c !== null ? c + 1 : 1));
      }
    } catch (e: any) {
      console.error('Save audio generation note:', e);
      showToast('info', 'Audio saved in local 24h Library (cloud backup skipped).');
    }
  };

  // Handler: 5-second incremental checkpoint upload to Firestore
  const handleSyncAudioCheckpoint = async (payload: AudioCheckpointPayload): Promise<number> => {
    if (!user) return 0;
    const count = await syncAudioPartsCheckpointToFirestore({
      ...payload,
      userId: user.uid,
    });
    const nowIso = new Date().toISOString();
    const expiresAtMs = Date.now() + AUTO_BACKUP_TTL_MS;
    const isNewToState = !savedAudios.some((a) => a.id === payload.audioId);
    setSavedAudios((prev) => {
      const existing = prev.find((a) => a.id === payload.audioId);
      const updatedItem: AudioItem = {
        id: payload.audioId,
        userId: user.uid,
        scriptTitle: payload.scriptTitle || 'YouTube Narration',
        text: payload.fullScriptText,
        fullScriptText: payload.fullScriptText,
        voiceName: payload.voiceName,
        voiceStyle: payload.voiceStyle,
        audioData: '',
        audioMimeType: 'audio/mpeg',
        chunkCount: payload.partClips.length,
        chunkMode: 'parts',
        chunkSize: payload.chunkSize,
        completedChunks: payload.completedChunks,
        totalChunks: payload.totalChunks,
        status: payload.status,
        createdAt: existing?.createdAt || payload.createdAt || nowIso,
        updatedAt: nowIso,
        expiresAt: new Date(expiresAtMs).toISOString(),
        expiresAtMs,
      };
      return [updatedItem, ...prev.filter((a) => a.id !== payload.audioId)];
    });
    if (isNewToState) {
      setCloudAudioCount((c) => (c !== null ? c + 1 : 1));
    }
    return count;
  };

  // Handler: Delete audio from both Local 24h Library & Firestore
  const handleDeleteAudio = async (id: string) => {
    try {
      await deleteLocalAudioSession(id);
      if (recoveredSession?.id === id) {
        setRecoveredSession(null);
      }
      const existedInCloud = savedAudios.some((a) => a.id === id);
      setSavedAudios((prev) => prev.filter((a) => a.id !== id));
      if (user) {
        await deleteAudioFromFirestore(id).catch(() => {});
        if (existedInCloud) {
          setCloudAudioCount((c) => (c !== null ? Math.max(0, c - 1) : null));
        }
      }
      await refreshLocalLibrary();
      showToast('success', 'Audio track deleted from Library.');
    } catch (err: any) {
      console.error('Delete audio error:', err);
      showToast('error', err?.message || 'Failed to delete audio track.');
    }
  };

  // Handler: Load saved audio into Studio Monitor (prefers Local IDB parts, falls back to Firestore)
  const handleLoadAudioInStudio = async (audio: AudioItem) => {
    try {
      let audioChunks: string[] | undefined;
      let resolvedData = audio.audioData || '';

      const localSessions = await loadAllLocalAudioSessions();
      const localMatch = localSessions.find((s) => s.id === audio.id);
      if (localMatch && localMatch.partClips.length > 0) {
        if (localMatch.partClips.length > 1) {
          audioChunks = localMatch.partClips;
          resolvedData = await mergeBase64AudioClips(localMatch.partClips, 0.22);
        } else {
          resolvedData = localMatch.partClips[0];
        }
      } else if (
        audio.chunkMode === 'parts' ||
        (audio.chunkMode !== 'bytes' && audio.totalChunks && audio.totalChunks > 1 && !audio.audioData)
      ) {
        const parts = await resolveAudioPartsFromFirestore(audio);
        if (parts.length > 1) {
          audioChunks = parts;
          resolvedData = await mergeBase64AudioClips(parts, 0.22);
        } else if (parts.length === 1) {
          resolvedData = parts[0];
        }
      } else if (!resolvedData) {
        resolvedData = await resolveAudioDataFromFirestore(audio);
      }
      if (!resolvedData && (!audioChunks || audioChunks.length === 0)) {
        showToast('error', 'Could not load saved audio data.');
        return;
      }
      setScriptTitle(audio.scriptTitle || 'My YouTube Video Script');
      if (audio.fullScriptText || audio.text) {
        setScriptText(audio.fullScriptText || audio.text);
      }
      setLoadedAudioRequest({
        id: Date.now(),
        audioData: resolvedData || (audioChunks ? audioChunks[0] : ''),
        audioChunks,
        audioMimeType: audio.audioMimeType,
        title: audio.scriptTitle || 'Saved Audio Track',
        voiceName: audio.voiceName,
      });
      setActiveTab('studio');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load saved audio into Studio Monitor.');
    }
  };

  // Handler: Resume interrupted/partial multi-chunk generation from Local IDB or Firebase Library
  const handleResumeAudioFromLibrary = async (audio: AudioItem) => {
    try {
      const localSessions = await loadAllLocalAudioSessions();
      const localMatch = localSessions.find((s) => s.id === audio.id);
      const parts =
        localMatch && localMatch.partClips.length > 0
          ? localMatch.partClips
          : await resolveAudioPartsFromFirestore(audio);
      const fullText = localMatch?.fullScriptText || audio.fullScriptText || audio.text;
      if (!fullText || !fullText.trim()) {
        showToast('error', 'Full script text unavailable for resuming.');
        return;
      }

      setScriptTitle(audio.scriptTitle || 'My YouTube Video Script');
      setScriptText(fullText);
      setActiveTab('studio');

      const total = localMatch?.totalChunks || audio.totalChunks || Math.max(parts.length, 1);
      setResumeAudioRequest({
        id: Date.now(),
        audioId: audio.id,
        scriptTitle: audio.scriptTitle || 'My YouTube Video Script',
        fullScriptText: fullText,
        voiceName: audio.voiceName,
        voiceStyle: audio.voiceStyle || 'Clear, natural YouTube video creator tone with engaging cadence',
        chunkSize: localMatch?.chunkSize || audio.chunkSize || DEFAULT_SPEECH_CHUNK_SIZE,
        totalChunks: total,
        completedChunks: parts.length,
        partClips: parts,
        createdAt: audio.createdAt,
        syncedToFirebaseCount: localMatch?.syncedToFirebaseCount ?? (user ? parts.length : 0),
      });
      showToast(
        'info',
        `Resuming "${audio.scriptTitle || 'Audio'}" from Part ${parts.length + 1}/${total}...`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to resume saved audio.');
    }
  };

  // Handler: Load or Resume local IndexedDB recovery session
  const handleLoadRecoveredLocal = async () => {
    if (!recoveredSession) return;
    try {
      const merged =
        recoveredSession.partClips.length === 1
          ? recoveredSession.partClips[0]
          : await mergeBase64AudioClips(recoveredSession.partClips, 0.22);
      setScriptTitle(recoveredSession.scriptTitle || 'Recovered Script');
      if (recoveredSession.fullScriptText) {
        setScriptText(recoveredSession.fullScriptText);
      }
      setLoadedAudioRequest({
        id: Date.now(),
        audioData: merged,
        title: recoveredSession.scriptTitle || 'Recovered Audio',
        voiceName: recoveredSession.voiceName,
      });
      setActiveTab('studio');
      showToast('success', 'Loaded recovered audio into Studio Monitor!');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to load recovered audio.');
    }
  };

  const handleResumeRecoveredLocal = () => {
    if (!recoveredSession) return;
    setScriptTitle(recoveredSession.scriptTitle || 'Recovered Script');
    setScriptText(recoveredSession.fullScriptText);
    setActiveTab('studio');
    setResumeAudioRequest({
      id: Date.now(),
      audioId: recoveredSession.id,
      scriptTitle: recoveredSession.scriptTitle,
      fullScriptText: recoveredSession.fullScriptText,
      voiceName: recoveredSession.voiceName,
      voiceStyle: recoveredSession.voiceStyle,
      chunkSize: recoveredSession.chunkSize || DEFAULT_SPEECH_CHUNK_SIZE,
      totalChunks: recoveredSession.totalChunks,
      completedChunks: recoveredSession.partClips.length,
      partClips: recoveredSession.partClips,
      createdAt: recoveredSession.createdAt,
      syncedToFirebaseCount: recoveredSession.syncedToFirebaseCount || 0,
    });
    setRecoveredSession(null);
  };

  // Handler: New voice designed from VoiceLab
  const handleVoiceCloned = async (voice: Omit<ClonedVoiceItem, 'userId'>) => {
    const fullVoice: ClonedVoiceItem = {
      ...voice,
      userId: user?.uid || 'guest',
    };
    setClonedVoices((prev) => [fullVoice, ...prev.filter((v) => v.id !== fullVoice.id)]);

    if (user) {
      try {
        await saveClonedVoiceToFirestore(voice, user.uid);
        showToast('success', `Voice profile "${voice.voiceName}" saved!`);
      } catch (e) {
        console.error('Save cloned voice note:', e);
      }
    }

    setActiveTab('studio');
  };

  // Handler: Update custom voice
  const handleUpdateClonedVoice = async (
    id: string,
    updates: Partial<Omit<ClonedVoiceItem, 'id' | 'userId' | 'createdAt'>>
  ) => {
    setClonedVoices((prev) => prev.map((v) => (v.id === id ? { ...v, ...updates } : v)));
    if (user) {
      await updateClonedVoiceInFirestore(id, updates);
    }
  };

  // Handler: Delete custom voice
  const handleDeleteClonedVoice = async (id: string) => {
    setClonedVoices((prev) => prev.filter((v) => v.id !== id));
    if (user) {
      try {
        await deleteClonedVoiceFromFirestore(id);
        showToast('success', 'Custom voice profile deleted.');
      } catch (err: any) {
        showToast('error', err?.message || 'Failed to delete custom voice profile.');
      }
    } else {
      showToast('success', 'Custom voice profile removed.');
    }
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col font-sans">
      {/* Top Application Header */}
      <Header
        user={user}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenHistory={() => {
          void refreshLocalLibrary();
          setIsHistoryOpen(true);
        }}
        savedAudiosCount={
          cloudAudioCount !== null ? Math.max(mergedAudios.length, cloudAudioCount) : mergedAudios.length
        }
        systemVerify={systemVerify}
        isVerifyingSystem={isVerifyingSystem}
        onVerifySystem={(fullCheck) => void verifySystemConnection(true, Boolean(fullCheck))}
        preferredTextModel={preferredTextModel}
        setPreferredTextModel={setPreferredTextModel}
        preferredTtsModel={preferredTtsModel}
        setPreferredTtsModel={setPreferredTtsModel}
      />

      {/* Main Studio Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Creator Workflow Quick Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
              <Video className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white">
                YouTube Audio &amp; Localization Suite
              </h1>
              <p className="text-xs text-slate-400">
                Generate high-energy video narration, translate scripts into Hindi/Hinglish/Spanish, or design your signature voice profile.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3 text-xs text-slate-400 font-mono">
            <span className={`flex items-center gap-1.5 ${user ? 'text-emerald-400' : 'text-amber-300'}`}>
              <Cloud className="w-3.5 h-3.5" />
              {user ? 'Firebase 5s Sync ON' : 'Login for Firebase Sync'}
            </span>
            <span aria-hidden="true">·</span>
            <span>PWA Ready</span>
          </div>
        </div>

        {/* Background Video Dubbing Live Sync Strip when user works on other tabs */}
        {bgDubStatus?.isActive && activeTab !== 'dubbing' && (
          <div className="bg-indigo-950/55 border border-indigo-500/50 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs shadow-lg">
            <div className="flex items-center gap-2.5 text-indigo-100">
              <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
              <div>
                <span className="font-semibold">
                  {bgDubStatus.videoTitle} — {bgDubStatus.label}
                </span>
                <span className="text-indigo-200/80 ml-2">
                  {bgDubStatus.firebaseSynced
                    ? 'Firebase sync active in background · Stay on this website while you work'
                    : 'Dubbing active in background · Stay on this website while you work'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('dubbing')}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shrink-0 transition"
            >
              Open Video Dubbing
            </button>
          </div>
        )}

        {/* Crash / Refresh Recovery Banner */}
        {recoveredSession && recoveredSession.partClips.length > 0 && (
          <div className="bg-amber-950/40 border border-amber-600/50 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
            <div className="flex items-start sm:items-center gap-3 text-xs">
              <RotateCcw className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div>
                <p className="font-bold text-amber-100">
                  Recovered Saved Audio Session: "{recoveredSession.scriptTitle}" ({recoveredSession.partClips.length}/{recoveredSession.totalChunks} parts)
                </p>
                <p className="text-amber-200/80 text-[11px]">
                  {user
                    ? 'Saved safely before refresh/interruption. Load it into the Studio Monitor or resume generating remaining parts.'
                    : 'Saved locally before refresh. Load, resume, or sign in with Google to sync directly to Firebase Library.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleLoadRecoveredLocal}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-600 transition"
              >
                Load So Far
              </button>
              {recoveredSession.partClips.length < recoveredSession.totalChunks && (
                <button
                  type="button"
                  onClick={handleResumeRecoveredLocal}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shadow transition"
                >
                  Resume Part {recoveredSession.partClips.length + 1}/{recoveredSession.totalChunks} →
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const idToDelete = recoveredSession.id;
                  setRecoveredSession(null);
                  await deleteLocalAudioSession(idToDelete);
                }}
                className="p-1.5 rounded-lg text-amber-300/70 hover:text-white hover:bg-amber-900/50 transition"
                title="Dismiss recovery notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Tab 1: Studio (Script Editor + TTS Speech Synthesis — kept mounted to preserve active TTS synthesis & player state) */}
        <div className={activeTab === 'studio' ? 'grid grid-cols-1 lg:grid-cols-2 gap-6 items-start' : 'hidden'}>
          {/* Left: Text Input & Translation Module */}
          <ScriptEditor
            scriptTitle={scriptTitle}
            setScriptTitle={setScriptTitle}
            scriptText={scriptText}
            setScriptText={setScriptText}
            onSaveScript={handleSaveScript}
            onAutoSaveScriptSnapshot={handleAutoSaveScriptSnapshot}
            isSavingScript={isSavingScript}
            naturalExpressions={naturalExpressions}
            setNaturalExpressions={setNaturalExpressions}
            onCalibrateVoice={(cal) =>
              setCalibrationRequest({
                id: Date.now(),
                ...cal,
              })
            }
            onAutoConvertToVoice={(text, options) =>
              setAutoSpeechRequest({
                id: Date.now(),
                text,
                autoPlay: true,
                append: Boolean(options?.append),
                voiceStyle: options?.voiceStyle,
                calibration: options?.calibration,
              })
            }
            preferredTextModel={preferredTextModel}
            availableTextModels={systemVerify?.availableModels.text}
          />

          {/* Right: Multi-Voice & Speech Synthesis Studio */}
          <VoiceSynthesisStudio
            scriptTitle={scriptTitle}
            scriptText={scriptText}
            clonedVoices={clonedVoices}
            naturalExpressions={naturalExpressions}
            cloudSyncEnabled={Boolean(user)}
            onAudioGenerated={handleAudioGenerated}
            onSyncAudioCheckpoint={handleSyncAudioCheckpoint}
            onLocalLibraryChanged={refreshLocalLibrary}
            onUpdateClonedVoice={handleUpdateClonedVoice}
            onDeleteClonedVoice={handleDeleteClonedVoice}
            autoSpeechRequest={autoSpeechRequest}
            calibrationRequest={calibrationRequest}
            loadedAudioRequest={loadedAudioRequest}
            resumeAudioRequest={resumeAudioRequest}
            preferredTtsModel={preferredTtsModel}
            availableTtsModels={systemVerify?.availableModels.tts}
            onSendCleanScriptToEditor={(title, script) => {
              setScriptTitle(title);
              setScriptText(script);
              void handleAutoSaveScriptSnapshot(title, script, 'Cleaned Voice', 'clean', 'generated');
              showToast('success', 'Clean human script extracted into Script Editor!');
            }}
          />
        </div>

        {/* Tab 1b: YouTube Video Dubbing & Timeline Sync Studio (kept mounted to preserve long dubbing jobs) */}
        <div className={activeTab === 'dubbing' ? 'block' : 'hidden'}>
          <VideoDubbingStudio
            clonedVoices={clonedVoices}
            userId={user?.uid}
            onBackgroundStatusChange={setBgDubStatus}
            externalMediaRequest={externalDubMediaRequest}
            onSendScriptToStudio={(title, script) => {
              setScriptTitle(title);
              setScriptText(script);
              void handleAutoSaveScriptSnapshot(title, script, 'Dubbed Timeline', 'dub', 'generated');
              setActiveTab('studio');
              showToast('success', 'Dubbed timeline script saved & sent to Studio Editor!');
            }}
          />
        </div>

        {/* Tab 1c: 3-Mode Voice Cleaner & Soft Human Voice Enhancer (kept mounted to preserve processed clips) */}
        <div className={activeTab === 'cleaner' ? 'max-w-5xl mx-auto' : 'hidden'}>
          <VoiceCleanerStudio
            clonedVoices={clonedVoices}
            preferredTextModel={preferredTextModel}
            preferredTtsModel={preferredTtsModel}
            onSendScriptToStudio={(title, script) => {
              setScriptTitle(title);
              setScriptText(script);
              void handleAutoSaveScriptSnapshot(title, script, 'Cleaned Voice', 'clean', 'generated');
              setActiveTab('studio');
              showToast('success', 'Clean human script sent to Studio Editor!');
            }}
            onLoadCleanedAudioInStudio={(payload) => {
              setLoadedAudioRequest({
                id: Date.now(),
                audioData: payload.audioData,
                audioMimeType: payload.audioMimeType,
                title: payload.title,
                voiceName: payload.voiceName,
              });
              setActiveTab('studio');
              showToast('success', 'Cleaned soft audio loaded in Studio Waveform Monitor!');
            }}
            onSendMediaToDubbing={(file) => {
              setExternalDubMediaRequest({ id: Date.now(), file });
              setActiveTab('dubbing');
              showToast('info', `Loaded "${file.name}" into Video Dubbing!`);
            }}
          />
        </div>

        {/* Tab 2: Voice Lab & Voice Design Pipeline */}
        {activeTab === 'voicelab' && (
          <div className="max-w-4xl mx-auto">
            <VoiceLab
              onVoiceCloned={handleVoiceCloned}
              userId={user?.uid}
            />
          </div>
        )}

        {/* Tab 3: Live Co-Pilot (Gemini 3.8 Live API) */}
        {activeTab === 'live' && (
          <div className="max-w-3xl mx-auto">
            <LiveVoiceCopilot currentScript={scriptText} />
          </div>
        )}

        {/* Tab 4: Public Documentation Screen */}
        {activeTab === 'docs' && (
          <DocumentationScreen
            onOpenFeature={(chapterId) => {
              const tabMap: Record<string, AppTab> = {
                'studio-tts': 'studio',
                'video-dubbing': 'dubbing',
                'voice-cleaner': 'cleaner',
                'voice-lab': 'voicelab',
                'live-copilot': 'live',
                'security-privacy': 'settings',
              };
              setActiveTab(tabMap[chapterId] || 'studio');
            }}
          />
        )}

        {/* Tab 5: Dedicated Settings & Full Verification Screen */}
        {activeTab === 'settings' && (
          <SettingsScreen
            user={user}
            systemVerify={systemVerify}
            isVerifyingSystem={isVerifyingSystem}
            onRunVerification={(fullCheck) => void verifySystemConnection(true, fullCheck)}
            preferredTextModel={preferredTextModel}
            setPreferredTextModel={setPreferredTextModel}
            preferredTtsModel={preferredTtsModel}
            setPreferredTtsModel={setPreferredTtsModel}
            onResetLocalPreferences={handleResetLocalPreferences}
            onBackToStudio={() => setActiveTab('studio')}
          />
        )}
      </main>

      {/* Saved Audio & Scripts Drawer */}
      <AudioHistoryDrawer
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        savedAudios={mergedAudios}
        savedScripts={mergedScripts}
        totalAudioCount={
          cloudAudioCount !== null ? Math.max(mergedAudios.length, cloudAudioCount) : mergedAudios.length
        }
        isSignedIn={Boolean(user)}
        isLoadingInitial={isLoadingInitialLibrary}
        isRefreshingCloud={isRefreshingLibrary}
        onRefreshCloud={() => {
          void refreshLocalLibrary();
          void loadInitialLibraryPages(true);
        }}
        hasMoreAudios={hasMoreAudios}
        isLoadingMoreAudios={isLoadingMoreAudios}
        onLoadMoreAudios={handleLoadMoreAudios}
        hasMoreScripts={hasMoreScripts}
        isLoadingMoreScripts={isLoadingMoreScripts}
        onLoadMoreScripts={handleLoadMoreScripts}
        onSelectScript={(script) => {
          setScriptTitle(script.title || 'My YouTube Video Script');
          setScriptText(script.content);
          setActiveTab('studio');
        }}
        onDeleteScript={handleDeleteScript}
        onDeleteAudio={handleDeleteAudio}
        onLoadAudioInStudio={handleLoadAudioInStudio}
        onResumeAudio={handleResumeAudioFromLibrary}
        activeTab={historyTab}
        setActiveTab={setHistoryTab}
      />

      {/* Non-blocking App Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed bottom-4 right-4 z-50 max-w-sm flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-xs font-medium shadow-2xl border ${
            toastMessage.type === 'error'
              ? 'bg-red-950/95 border-red-700 text-red-100'
              : toastMessage.type === 'info'
              ? 'bg-indigo-950/95 border-indigo-700 text-indigo-100'
              : 'bg-emerald-950/95 border-emerald-700 text-emerald-100'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          ) : (
            <CheckCircle className="w-4 h-4 shrink-0 text-emerald-400" />
          )}
          <span className="flex-1">{toastMessage.text}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white"
            aria-label="Close notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Offline Toast Indicator */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xl">
          Offline Mode — PWA Service Worker caching active.
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-slate-800 py-4 px-4 text-center text-xs text-slate-500 flex flex-wrap items-center justify-center gap-3">
        <span>VoxTube Studio · Built with Gemini 3.8 Flash TTS, Gemini Live API &amp; Firebase Firestore</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => {
            setActiveTab('docs');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="text-indigo-400 hover:text-indigo-300 underline-offset-4 hover:underline transition"
        >
          Documentation
        </button>
      </footer>
    </div>
  );
}
