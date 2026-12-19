import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Download,
  Trash2,
  FolderOpen,
  Calendar,
  Mic,
  FileText,
  Search,
  Sliders,
  RefreshCw,
} from 'lucide-react';
import { AudioItem, ScriptItem, resolveAudioDataFromFirestore } from '../lib/firebase';
import {
  downloadAudioFile,
  AudioExportFormat,
  detectAudioMimeType,
  base64ToBlobUrl,
  mergeBase64AudioClips,
  revokeBlobUrlSafely,
} from '../lib/audioUtils';
import { loadAllLocalAudioSessions, LOCAL_AUTO_BACKUP_TTL_MS } from '../lib/localRecovery';

function formatRetentionCountdown(expiresAtMs?: number, fallbackDate?: string): string {
  const parsedFallback = fallbackDate ? Date.parse(fallbackDate) : NaN;
  const targetMs =
    typeof expiresAtMs === 'number' && expiresAtMs > 0
      ? expiresAtMs
      : (!Number.isNaN(parsedFallback) ? parsedFallback + LOCAL_AUTO_BACKUP_TTL_MS : Date.now() + LOCAL_AUTO_BACKUP_TTL_MS);
  const diffMs = Math.max(0, targetMs - Date.now());
  const totalMinutes = Math.max(1, Math.floor(diffMs / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  if (hours >= 1) {
    return `Auto-deletes in ${hours}h`;
  }
  return `Auto-deletes in ${totalMinutes}m`;
}

interface AudioHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  savedAudios: AudioItem[];
  savedScripts: ScriptItem[];
  onSelectScript: (script: ScriptItem) => void;
  onDeleteScript?: (id: string) => void;
  onDeleteAudio?: (id: string) => void;
  onLoadAudioInStudio?: (audio: AudioItem) => void;
  onResumeAudio?: (audio: AudioItem) => void;
  activeTab: 'audios' | 'scripts';
  setActiveTab: (tab: 'audios' | 'scripts') => void;
  totalAudioCount?: number;
  isSignedIn?: boolean;
  isLoadingInitial?: boolean;
  isRefreshingCloud?: boolean;
  onRefreshCloud?: () => void;
  hasMoreAudios?: boolean;
  isLoadingMoreAudios?: boolean;
  onLoadMoreAudios?: () => void;
  hasMoreScripts?: boolean;
  isLoadingMoreScripts?: boolean;
  onLoadMoreScripts?: () => void;
}

export const AudioHistoryDrawer: React.FC<AudioHistoryDrawerProps> = ({
  isOpen,
  onClose,
  savedAudios,
  savedScripts,
  onSelectScript,
  onDeleteScript,
  onDeleteAudio,
  onLoadAudioInStudio,
  onResumeAudio,
  activeTab,
  setActiveTab,
  totalAudioCount,
  isSignedIn = false,
  isLoadingInitial = false,
  isRefreshingCloud = false,
  onRefreshCloud,
  hasMoreAudios = false,
  isLoadingMoreAudios = false,
  onLoadMoreAudios,
  hasMoreScripts = false,
  isLoadingMoreScripts = false,
  onLoadMoreScripts,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [exportFormat, setExportFormat] = useState<AudioExportFormat>('mp3');
  const [exportingAudioId, setExportingAudioId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [resumingAudioId, setResumingAudioId] = useState<string | null>(null);
  const [resolvedAudioCache, setResolvedAudioCache] = useState<Record<string, string>>({});
  const [previewBlobUrls, setPreviewBlobUrls] = useState<Record<string, string>>({});
  const [readyDownloads, setReadyDownloads] = useState<
    Record<string, { url: string; filename: string; format: AudioExportFormat }>
  >({});
  const [exportError, setExportError] = useState<string | null>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const exportingAudioIdRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      blobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      blobUrlsRef.current = [];
    };
  }, []);

  const ensurePreviewBlobUrl = (audioId: string, base64Data: string, explicitMime?: string): string => {
    if (previewBlobUrls[audioId]) return previewBlobUrls[audioId];
    const mime = detectAudioMimeType(base64Data, explicitMime);
    const url = base64ToBlobUrl(base64Data, mime);
    blobUrlsRef.current.push(url);
    setPreviewBlobUrls((prev) => ({ ...prev, [audioId]: url }));
    return url;
  };

  const getOrResolveAudioData = async (audio: AudioItem): Promise<string> => {
    if (audio.audioData) return audio.audioData;
    if (resolvedAudioCache[audio.id]) return resolvedAudioCache[audio.id];

    let resolved = '';
    try {
      const localSessions = await loadAllLocalAudioSessions();
      const localMatch = localSessions.find((s) => s.id === audio.id);
      if (localMatch && localMatch.partClips.length > 0) {
        resolved =
          localMatch.partClips.length === 1
            ? localMatch.partClips[0]
            : await mergeBase64AudioClips(localMatch.partClips, 0.22);
      }
    } catch {
      // Ignore local IDB lookup failure and try cloud
    }

    if (!resolved) {
      resolved = await resolveAudioDataFromFirestore(audio);
    }

    if (resolved) {
      setResolvedAudioCache((prev) => ({ ...prev, [audio.id]: resolved }));
      ensurePreviewBlobUrl(audio.id, resolved, audio.audioMimeType);
    }
    return resolved;
  };

  const handleLoadAudioPreview = async (audio: AudioItem) => {
    try {
      setExportError(null);
      setLoadingAudioId(audio.id);
      await getOrResolveAudioData(audio);
    } catch (err: any) {
      setExportError(err?.message || 'Failed to load saved audio track.');
    } finally {
      setLoadingAudioId(null);
    }
  };

  const triggerBlobDownload = (blobUrl: string, filename: string) => {
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleDownloadTrack = async (audio: AudioItem) => {
    if (exportingAudioIdRef.current === audio.id) return;

    const cached = readyDownloads[audio.id];
    if (cached && cached.format === exportFormat && cached.url) {
      setExportError(null);
      triggerBlobDownload(cached.url, cached.filename);
      return;
    }

    exportingAudioIdRef.current = audio.id;
    try {
      setExportError(null);
      setExportingAudioId(audio.id);
      const audioData = await getOrResolveAudioData(audio);
      if (!audioData) {
        throw new Error('Audio track data unavailable.');
      }

      const slug = (audio.scriptTitle || 'speech')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'speech';

      const sourceMime = detectAudioMimeType(audioData, audio.audioMimeType);
      const formatMimeMap: Record<AudioExportFormat, string> = {
        mp3: 'audio/mpeg',
        wav: 'audio/wav',
        ogg: 'audio/ogg',
      };
      const targetMime = formatMimeMap[exportFormat];

      let blobUrl: string;
      let filename: string;

      if (sourceMime === targetMime) {
        // Direct Blob URL creation from binary bytes (no data-URI injection, no re-encoding)
        filename = `${slug}.${exportFormat}`;
        blobUrl = base64ToBlobUrl(audioData, targetMime);
        blobUrlsRef.current.push(blobUrl);
        triggerBlobDownload(blobUrl, filename);
      } else {
        // Transcode to requested format as a Blob URL managed by blobUrlsRef
        const result = await downloadAudioFile(audioData, slug, undefined, exportFormat, false);
        blobUrl = result.blobUrl;
        filename = result.filename;
        blobUrlsRef.current.push(blobUrl);
        triggerBlobDownload(blobUrl, filename);
      }

      setReadyDownloads((prev) => {
        const previousUrl = prev[audio.id]?.url;
        if (previousUrl && previousUrl !== blobUrl) {
          blobUrlsRef.current = blobUrlsRef.current.filter((u) => u !== previousUrl);
          revokeBlobUrlSafely(previousUrl, 15000);
        }
        return {
          ...prev,
          [audio.id]: { url: blobUrl, filename, format: exportFormat },
        };
      });
    } catch (err: any) {
      setExportError(err?.message || `Failed to export audio as .${exportFormat}`);
    } finally {
      exportingAudioIdRef.current = null;
      setExportingAudioId(null);
    }
  };

  const filteredAudios = useMemo(() => {
    const sorted = [...savedAudios].sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (a) =>
        (a.scriptTitle || '').toLowerCase().includes(q) ||
        (a.voiceName || '').toLowerCase().includes(q) ||
        (a.text || '').toLowerCase().includes(q) ||
        (a.fullScriptText || '').toLowerCase().includes(q)
    );
  }, [savedAudios, searchQuery]);

  const filteredScripts = useMemo(() => {
    const sorted = [...savedScripts].sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (s) =>
        (s.title || '').toLowerCase().includes(q) ||
        (s.language || '').toLowerCase().includes(q) ||
        (s.tone || '').toLowerCase().includes(q) ||
        (s.content || '').toLowerCase().includes(q)
    );
  }, [savedScripts, searchQuery]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-sm flex justify-end transition-opacity">
      <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <FolderOpen className="w-5 h-5 text-indigo-400" />
            <h2 className="text-sm font-bold text-white">Creator Studio Library</h2>
          </div>
          <div className="flex items-center space-x-1">
            {isSignedIn && onRefreshCloud && (
              <button
                type="button"
                onClick={onRefreshCloud}
                disabled={isRefreshingCloud || isLoadingInitial}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition"
                title="Refresh cloud library"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshingCloud || isLoadingInitial ? 'animate-spin text-indigo-400' : ''}`} />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              title="Close Library"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Library Sub-tabs */}
        <div className="flex border-b border-slate-800 bg-slate-950/40 p-2 gap-2 text-xs">
          <button
            onClick={() => setActiveTab('audios')}
            className={`flex-1 py-1.5 px-3 rounded-lg font-medium transition tabular-nums ${
              activeTab === 'audios'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            Audio Tracks ({totalAudioCount ?? savedAudios.length})
          </button>
          <button
            onClick={() => setActiveTab('scripts')}
            className={`flex-1 py-1.5 px-3 rounded-lg font-medium transition tabular-nums ${
              activeTab === 'scripts'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            Saved Scripts ({savedScripts.length})
          </button>
        </div>

        {/* Search Bar & Output Format Selector */}
        <div className="px-4 pt-3 pb-1 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'audios'
                  ? 'Search audio tracks by title, voice, or script...'
                  : 'Search scripts by title, language, or text...'
              }
              className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {activeTab === 'audios' && (
            <div className="flex items-center justify-between gap-2 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-1.5 text-[11px]">
              <span className="text-slate-400 font-medium">Download Format:</span>
              <select
                aria-label="Library audio download format"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as AudioExportFormat)}
                className="bg-slate-900 border border-slate-700 text-emerald-300 font-mono font-semibold rounded-lg px-2 py-1 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <option value="mp3">MP3 (192 kbps)</option>
                <option value="wav">WAV (Lossless)</option>
                <option value="ogg">OGG (Vorbis)</option>
              </select>
            </div>
          )}

          {exportError && (
            <div className="px-3 py-1.5 rounded-lg bg-red-950/60 border border-red-800 text-red-200 text-[11px] flex items-center justify-between gap-2">
              <span className="truncate">{exportError}</span>
              <button
                type="button"
                onClick={() => setExportError(null)}
                className="text-red-300 hover:text-white shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {activeTab === 'audios' ? (
            isLoadingInitial && filteredAudios.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs space-y-2">
                <RefreshCw className="w-6 h-6 mx-auto animate-spin text-indigo-400" />
                <p>Loading recent audio tracks...</p>
              </div>
            ) : filteredAudios.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-xs">
                <Mic className="w-8 h-8 mx-auto mb-2 opacity-40 text-indigo-400" />
                {searchQuery
                  ? 'No audio tracks match your search.'
                  : 'No audio tracks generated yet. Click "Generate YouTube Speech" to create your first audio!'}
              </div>
            ) : (
              filteredAudios.map((audio) => {
                const activeAudioData = audio.audioData || resolvedAudioCache[audio.id] || '';
                const totalParts = audio.totalChunks || 0;
                const completedParts = audio.completedChunks ?? (audio.chunkMode === 'parts' ? audio.chunkCount || 0 : 0);
                const isResumable =
                  Boolean(onResumeAudio) &&
                  totalParts > 1 &&
                  completedParts < totalParts &&
                  Boolean(audio.fullScriptText || audio.text);
                const statusBadge =
                  audio.status === 'in_progress'
                    ? `Syncing ${completedParts}/${totalParts} parts`
                    : isResumable
                    ? `${completedParts}/${totalParts} parts saved · Resumable`
                    : totalParts > 1
                    ? `${totalParts}/${totalParts} parts · Complete`
                    : null;

                return (
                  <div
                    key={audio.id}
                    className={`bg-slate-950/80 border rounded-xl p-3.5 space-y-2.5 text-xs ${
                      isResumable || audio.status === 'in_progress'
                        ? 'border-amber-600/50'
                        : 'border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <h4 className="font-semibold text-white truncate max-w-[230px]">
                          {audio.scriptTitle || 'YouTube Narration'}
                        </h4>
                        <p className="text-[11px] text-indigo-300 font-mono">
                          Voice: {audio.voiceName}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {statusBadge && (
                            <span
                              className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-md border tabular-nums ${
                                audio.status === 'in_progress'
                                  ? 'bg-indigo-950/70 border-indigo-600/50 text-indigo-200'
                                  : isResumable
                                  ? 'bg-amber-950/70 border-amber-600/50 text-amber-200'
                                  : 'bg-emerald-950/60 border-emerald-700/50 text-emerald-300'
                              }`}
                            >
                              {statusBadge}
                            </span>
                          )}
                          <span className="inline-block text-[10px] font-medium px-2 py-0.5 rounded-md border bg-slate-900 border-slate-700 text-amber-300/90 tabular-nums">
                            {formatRetentionCountdown(audio.expiresAtMs, audio.updatedAt || audio.createdAt)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center space-x-1.5 shrink-0">
                        <button
                          onClick={() => handleDownloadTrack(audio)}
                          disabled={exportingAudioId === audio.id}
                          className="p-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-emerald-300 border border-emerald-500/30 transition"
                          title={`Download .${exportFormat} file`}
                        >
                          {exportingAudioId === audio.id ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {onDeleteAudio && (
                          <button
                            onClick={() => {
                              const prevUrl = previewBlobUrls[audio.id];
                              if (prevUrl) {
                                URL.revokeObjectURL(prevUrl);
                                blobUrlsRef.current = blobUrlsRef.current.filter((u) => u !== prevUrl);
                                setPreviewBlobUrls((prev) => {
                                  const next = { ...prev };
                                  delete next[audio.id];
                                  return next;
                                });
                              }
                              const dlUrl = readyDownloads[audio.id]?.url;
                              if (dlUrl) {
                                URL.revokeObjectURL(dlUrl);
                                blobUrlsRef.current = blobUrlsRef.current.filter((u) => u !== dlUrl);
                                setReadyDownloads((prev) => {
                                  const next = { ...prev };
                                  delete next[audio.id];
                                  return next;
                                });
                              }
                              onDeleteAudio(audio.id);
                            }}
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-red-950/60 text-slate-400 hover:text-red-400 border border-slate-800 transition"
                            title="Delete audio track"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-slate-400 text-[11px] line-clamp-2 italic">
                      "{audio.text}"
                    </p>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 pt-1.5 border-t border-slate-900">
                      <span className="flex items-center gap-1 tabular-nums">
                        <Calendar className="w-3 h-3" />
                        {new Date(audio.updatedAt || audio.createdAt).toLocaleString()}
                      </span>
                      {previewBlobUrls[audio.id] ? (
                        <audio
                          src={previewBlobUrls[audio.id]}
                          controls
                          preload="metadata"
                          className="h-6 w-36"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (activeAudioData) {
                              ensurePreviewBlobUrl(audio.id, activeAudioData, audio.audioMimeType);
                            } else {
                              void handleLoadAudioPreview(audio);
                            }
                          }}
                          disabled={loadingAudioId === audio.id}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-indigo-300 border border-slate-700 font-medium transition disabled:opacity-50"
                        >
                          {loadingAudioId === audio.id ? 'Stitching Parts...' : 'Load Audio Player'}
                        </button>
                      )}
                    </div>
                    {readyDownloads[audio.id] && (
                      <div className="flex items-center justify-between gap-2 bg-emerald-950/50 border border-emerald-700/50 rounded-lg px-2.5 py-1.5 text-[11px] text-emerald-200">
                        <span className="truncate">Ready: {readyDownloads[audio.id].filename}</span>
                        <a
                          href={readyDownloads[audio.id].url}
                          download={readyDownloads[audio.id].filename}
                          className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shrink-0 transition"
                        >
                          Save File
                        </a>
                      </div>
                    )}
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                      {isResumable && onResumeAudio && (
                        <button
                          type="button"
                          disabled={resumingAudioId === audio.id}
                          onClick={async () => {
                            setResumingAudioId(audio.id);
                            try {
                              await onResumeAudio(audio);
                              onClose();
                            } finally {
                              setResumingAudioId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-[11px] text-amber-200 font-semibold transition disabled:opacity-50"
                        >
                          {resumingAudioId === audio.id
                            ? 'Loading Saved Parts...'
                            : `Resume from Part ${completedParts + 1}/${totalParts} →`}
                        </button>
                      )}
                      {onLoadAudioInStudio && (
                        <button
                          type="button"
                          onClick={() => {
                            onLoadAudioInStudio(
                              activeAudioData ? { ...audio, audioData: activeAudioData } : audio
                            );
                            onClose();
                          }}
                          className="ml-auto flex items-center space-x-1 text-[11px] text-purple-300 hover:text-purple-200 font-medium transition"
                        >
                          <Sliders className="w-3 h-3" />
                          <span>Load into Studio Monitor →</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )
          ) : isLoadingInitial && filteredScripts.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs space-y-2">
              <RefreshCw className="w-6 h-6 mx-auto animate-spin text-indigo-400" />
              <p>Loading recent saved scripts...</p>
            </div>
          ) : filteredScripts.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs">
              <FileText className="w-8 h-8 mx-auto mb-2 opacity-40 text-indigo-400" />
              {searchQuery
                ? 'No saved scripts match your search.'
                : 'No saved scripts yet — pasted, translated, or generated scripts auto-save here for 24h.'}
            </div>
          ) : (
            filteredScripts.map((script) => (
              <div
                key={script.id}
                className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-semibold text-white truncate max-w-[220px]">
                    {script.title}
                  </h4>
                  <span className="text-[10px] text-indigo-300 font-medium shrink-0">
                    {script.language}
                  </span>
                </div>
                <p className="text-slate-400 text-[11px] line-clamp-2">
                  {script.content}
                </p>
                <div className="flex items-center justify-between gap-2 text-[10px] text-amber-300/90 tabular-nums">
                  <span>{formatRetentionCountdown(script.expiresAtMs, script.updatedAt || script.createdAt)}</span>
                  <span className="text-slate-500">{new Date(script.updatedAt || script.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-900">
                  <button
                    onClick={() => {
                      onSelectScript(script);
                      onClose();
                    }}
                    className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                  >
                    Load into Studio →
                  </button>
                  {onDeleteScript && (
                    <button
                      onClick={() => onDeleteScript(script.id)}
                      className="text-slate-500 hover:text-red-400 transition"
                      title="Delete script"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
          {activeTab === 'audios' && hasMoreAudios && onLoadMoreAudios && (
            <button
              type="button"
              onClick={onLoadMoreAudios}
              disabled={isLoadingMoreAudios}
              className="w-full py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-indigo-300 transition disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isLoadingMoreAudios && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{isLoadingMoreAudios ? 'Loading older audio tracks...' : 'Load Older Audio Tracks'}</span>
            </button>
          )}
          {activeTab === 'scripts' && hasMoreScripts && onLoadMoreScripts && (
            <button
              type="button"
              onClick={onLoadMoreScripts}
              disabled={isLoadingMoreScripts}
              className="w-full py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-indigo-300 transition disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isLoadingMoreScripts && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{isLoadingMoreScripts ? 'Loading older scripts...' : 'Load Older Scripts'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
