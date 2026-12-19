import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  ShieldCheck,
  Cpu,
  Lock,
  Trash2,
  Server,
  HardDrive,
  Sliders,
  Sparkles,
  Volume2,
  Clock,
} from 'lucide-react';
import type { SystemVerificationResult } from './Header';

interface SettingsScreenProps {
  user: User | null;
  systemVerify: SystemVerificationResult | null;
  isVerifyingSystem: boolean;
  onRunVerification: (fullCheck: boolean) => void;
  preferredTextModel: string;
  setPreferredTextModel: (model: string) => void;
  preferredTtsModel: string;
  setPreferredTtsModel: (model: string) => void;
  onResetLocalPreferences: () => void;
  onBackToStudio: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  user,
  systemVerify,
  isVerifyingSystem,
  onRunVerification,
  preferredTextModel,
  setPreferredTextModel,
  preferredTtsModel,
  setPreferredTtsModel,
  onResetLocalPreferences,
  onBackToStudio,
}) => {
  const [localStorageAvailable, setLocalStorageAvailable] = useState<boolean>(() => {
    try {
      const testKey = '__voxtube_pref_test__';
      localStorage.setItem(testKey, '1');
      localStorage.removeItem(testKey);
      return true;
    } catch {
      return false;
    }
  });

  const indexedDbAvailable = useMemo(() => {
    return typeof window !== 'undefined' && 'indexedDB' in window;
  }, []);

  const isConnected = Boolean(systemVerify?.verified && systemVerify?.connected);
  const totalConnectedModels = systemVerify
    ? systemVerify.availableModels.text.length +
      systemVerify.availableModels.tts.length +
      systemVerify.availableModels.live.length
    : 0;

  const renderCheckIcon = (status: 'pass' | 'warn' | 'fail' | 'skipped') => {
    if (status === 'pass') {
      return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
    }
    if (status === 'warn') {
      return <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />;
    }
    if (status === 'fail') {
      return <XCircle className="w-4 h-4 text-red-400 shrink-0" />;
    }
    return <Clock className="w-4 h-4 text-slate-400 shrink-0" />;
  };

  const handleResetClick = () => {
    onResetLocalPreferences();
    try {
      const testKey = '__voxtube_pref_test__';
      localStorage.setItem(testKey, '1');
      localStorage.removeItem(testKey);
      setLocalStorageAvailable(true);
    } catch {
      setLocalStorageAvailable(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Top Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToStudio}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Studio</span>
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-indigo-400" />
              <h2 className="text-base sm:text-lg font-bold text-white">
                System Settings &amp; Full Verification Center
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              End-to-end connection verification, active model selection &amp; browser-private preferences
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onRunVerification(false)}
            disabled={isVerifyingSystem}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold disabled:opacity-50 transition"
          >
            Quick Check
          </button>
          <button
            type="button"
            onClick={() => onRunVerification(true)}
            disabled={isVerifyingSystem}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg shadow-emerald-900/30 disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-4 h-4 ${isVerifyingSystem ? 'animate-spin' : ''}`} />
            <span>{isVerifyingSystem ? 'Verifying Full System...' : 'Run Full Verify Check'}</span>
          </button>
        </div>
      </div>

      {/* Overall Status & Full Verification Steps */}
      <section className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-start gap-3">
            <div
              className={`p-2.5 rounded-xl border ${
                isConnected
                  ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-400'
                  : 'bg-amber-950/60 border-amber-700/60 text-amber-400'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white">
                  {isVerifyingSystem
                    ? 'Running Live System Verification...'
                    : isConnected
                    ? 'Verified & Connected'
                    : 'Verification Needed'}
                </h3>
                {systemVerify?.fullCheckExecuted && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold text-emerald-300">
                    Full Audio + Text Verified
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {systemVerify?.message ||
                  'Click "Run Full Verify Check" to test secret key failover slots, AI text engine, live model discovery, and TTS audio synthesis.'}
              </p>
            </div>
          </div>

          {systemVerify?.checkedAt && (
            <span className="text-[11px] font-mono text-slate-400 shrink-0">
              Last check: {new Date(systemVerify.checkedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {/* 5-Step Server Verification Checklist */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(systemVerify?.checks && systemVerify.checks.length > 0
            ? systemVerify.checks
            : [
                {
                  id: 'pending',
                  label: 'Verification Steps Not Run Yet',
                  status: 'skipped' as const,
                  detail: 'Press "Run Full Verify Check" above to inspect every service live.',
                },
              ]
          ).map((chk) => (
            <div
              key={chk.id}
              className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-950/80 border border-slate-800"
            >
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5">{renderCheckIcon(chk.status)}</div>
                <div>
                  <p className="text-xs font-semibold text-slate-100">{chk.label}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{chk.detail}</p>
                </div>
              </div>
              {typeof chk.latencyMs === 'number' && (
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-mono text-cyan-300 shrink-0">
                  {chk.latencyMs}ms
                </span>
              )}
            </div>
          ))}

          {/* Browser Local Isolation & Storage Health Check */}
          <div className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-950/80 border border-slate-800">
            <div className="flex items-start gap-2.5">
              <HardDrive className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-slate-100">
                  Local Browser Storage &amp; User Isolation
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Preferences: {localStorageAvailable ? 'Local Only (Isolated)' : 'Unavailable'} ·
                  Offline Recovery: {indexedDbAvailable ? 'IndexedDB Ready' : 'Unavailable'} ·
                  Cloud Account: {user ? user.email || 'Signed In' : 'Guest Mode'}
                </p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/50 text-[10px] font-mono text-emerald-300 shrink-0">
              Private
            </span>
          </div>
        </div>
      </section>

      {/* Two-Column Grid: Active Model Preferences (Local to This Browser) + Server Secret Key Pool */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Per-Browser Model Preferences */}
        <section className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              <div>
                <h3 className="text-sm font-bold text-white">Active Model Selection</h3>
                <p className="text-[11px] text-slate-400">
                  Saved privately in your browser only — never affects other users
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetClick}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-950/60 hover:border-red-700/60 hover:text-red-200 text-slate-300 border border-slate-700 text-[11px] font-medium transition"
              title="Remove saved local model preferences from this browser"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Local</span>
            </button>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="settings-text-model" className="text-xs font-medium text-slate-300">
                Script, Scene Cleaner &amp; Translation Model
              </label>
              <select
                id="settings-text-model"
                value={preferredTextModel}
                onChange={(e) => setPreferredTextModel(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-slate-100 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
              >
                {(systemVerify?.availableModels.text && systemVerify.availableModels.text.length > 0
                  ? systemVerify.availableModels.text
                  : [preferredTextModel]
                ).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-tts-model" className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                <span>TTS Voice Synthesis Model</span>
              </label>
              <select
                id="settings-tts-model"
                value={preferredTtsModel}
                onChange={(e) => setPreferredTtsModel(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 text-slate-100 text-xs rounded-xl px-3 py-2.5 focus:outline-none focus:border-indigo-500"
              >
                <option value="auto">Smart Auto (Flash-Lite / Flagship)</option>
                {(systemVerify?.availableModels.tts || []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-indigo-950/35 border border-indigo-500/30 text-[11px] text-indigo-200 leading-relaxed">
            Your model choices (`{preferredTextModel}` / `{preferredTtsModel}`) are saved strictly in this browser&apos;s <code className="text-white">localStorage</code>. Click <strong>Clear Local</strong> anytime to remove your local preferences immediately.
          </div>
        </section>

        {/* Server Secrets Key Pool & Failover Security */}
        <section className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-400" />
              <div>
                <h3 className="text-sm font-bold text-white">
                  Server Key Failover Pool ({systemVerify?.totalKeySlots || 0} configured)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Automatic switching when any key reaches its quota limit
                </p>
              </div>
            </div>
            {systemVerify && systemVerify.totalKeySlots > 0 && (
              <span className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-mono text-emerald-300">
                Active: #{systemVerify.activeKeySlot}
              </span>
            )}
          </div>

          {systemVerify?.slotStatuses && systemVerify.slotStatuses.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {systemVerify.slotStatuses.map((slot) => (
                <div
                  key={slot.slot}
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                >
                  <span className="font-semibold text-slate-200">Secret Key #{slot.slot}</span>
                  <span
                    className={`font-medium text-[11px] ${
                      slot.status === 'active'
                        ? 'text-emerald-400'
                        : slot.status === 'ready'
                        ? 'text-cyan-300'
                        : slot.status === 'cooldown'
                        ? 'text-amber-300'
                        : 'text-red-400'
                    }`}
                  >
                    {slot.note}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400">
              Run verification above to inspect active server key slots.
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-950/90 border border-amber-500/30 text-[11px] text-slate-300 space-y-1.5 leading-relaxed">
            <div className="flex items-center gap-1.5 font-semibold text-amber-300">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>API Key Security Policy</span>
            </div>
            <p>
              To protect your account credentials, raw API keys are never entered or stored inside browser UI/localStorage. Keys live strictly on the backend server via environment Secrets (<code className="text-indigo-300">GEMINI_API_KEY</code>, <code className="text-indigo-300">GEMINI_API_KEY_2</code>, <code className="text-indigo-300">GEMINI_API_KEY_3</code>), and all AI requests run securely through backend <code className="text-indigo-300">/api/*</code> proxy routes.
            </p>
          </div>
        </section>
      </div>

      {/* Connected Models Explorer */}
      {systemVerify && (
        <section className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-white">
                Connected Models Catalog ({totalConnectedModels} available)
              </h3>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <p className="font-semibold text-cyan-300">
                Voice TTS Models ({systemVerify.availableModels.tts.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {systemVerify.availableModels.tts.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPreferredTtsModel(m)}
                    className={`px-2 py-1 rounded-md text-[10px] font-mono border transition ${
                      preferredTtsModel === m
                        ? 'bg-cyan-600/30 border-cyan-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <p className="font-semibold text-indigo-300">
                Text &amp; Script Models ({systemVerify.availableModels.text.length})
              </p>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                {systemVerify.availableModels.text.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPreferredTextModel(m)}
                    className={`px-2 py-1 rounded-md text-[10px] font-mono border transition ${
                      preferredTextModel === m
                        ? 'bg-indigo-600/30 border-indigo-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <p className="font-semibold text-emerald-300">
                Live Real-Time Models ({systemVerify.availableModels.live.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {systemVerify.availableModels.live.map((m) => (
                  <span
                    key={m}
                    className="px-2 py-1 rounded-md text-[10px] font-mono bg-slate-900 border border-slate-700 text-emerald-200"
                  >
                    {m}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
