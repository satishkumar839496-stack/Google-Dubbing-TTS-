import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { loginWithGoogle, logoutUser } from '../lib/firebase';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  Mic,
  Radio,
  Sparkles,
  Download,
  LogIn,
  LogOut,
  FolderOpen,
  Laptop,
  Info,
  Film,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  X,
  ShieldCheck,
  Settings,
  BookOpen,
} from 'lucide-react';

export interface SystemVerificationCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'skipped';
  detail: string;
  latencyMs?: number;
}

export interface SystemVerificationResult {
  connected: boolean;
  verified: boolean;
  fullCheckExecuted?: boolean;
  totalKeySlots: number;
  activeKeySlot: number;
  slotStatuses: Array<{
    slot: number;
    status: 'active' | 'ready' | 'cooldown' | 'invalid' | 'error';
    note: string;
  }>;
  checks?: SystemVerificationCheck[];
  availableModels: {
    text: string[];
    tts: string[];
    live: string[];
  };
  message: string;
  checkedAt: string;
}

export type AppTab = 'studio' | 'dubbing' | 'cleaner' | 'voicelab' | 'live' | 'docs' | 'settings';

interface HeaderProps {
  user: User | null;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  onOpenHistory: () => void;
  savedAudiosCount: number;
  systemVerify?: SystemVerificationResult | null;
  isVerifyingSystem?: boolean;
  onVerifySystem?: (fullCheck?: boolean) => void;
  preferredTextModel?: string;
  setPreferredTextModel?: (model: string) => void;
  preferredTtsModel?: string;
  setPreferredTtsModel?: (model: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  activeTab,
  setActiveTab,
  onOpenHistory,
  savedAudiosCount,
  systemVerify,
  isVerifyingSystem = false,
  onVerifySystem,
  preferredTextModel = 'gemini-3.5-flash-lite',
  setPreferredTextModel,
  preferredTtsModel = 'auto',
  setPreferredTtsModel,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showModelsModal, setShowModelsModal] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleLogin = async () => {
    try {
      setAuthError(null);
      setAuthLoading(true);
      await loginWithGoogle();
    } catch (err: any) {
      console.error('Sign-in error:', err);
      const code = err?.code || '';
      if (code === 'auth/popup-blocked') {
        setAuthError('Google sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Google sign-in was cancelled before completing.');
      } else {
        setAuthError(err?.message || 'Google sign-in failed. Please try again.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      setAuthError(null);
      await logoutUser();
    } catch (err: any) {
      console.error('Logout error:', err);
      setAuthError(err?.message || 'Sign-out failed.');
    }
  };

  const isConnected = Boolean(systemVerify?.verified && systemVerify?.connected);
  const totalConnectedModels = systemVerify
    ? systemVerify.availableModels.text.length +
      systemVerify.availableModels.tts.length +
      systemVerify.availableModels.live.length
    : 0;

  return (
    <header className="border-b border-slate-800 bg-[#090d16]/90 backdrop-blur-md sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 sm:py-0 sm:h-16">
          {/* Logo & Brand */}
          <div className="flex items-center space-x-2.5 shrink-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-amber-500 p-0.5 shadow-lg shadow-indigo-500/20 flex items-center justify-center">
              <div className="w-full h-full bg-[#090d16] rounded-[10px] flex items-center justify-center">
                <Mic className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-base sm:text-lg text-white tracking-tight whitespace-nowrap">VoxTube</span>
                <span className="hidden sm:inline text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 whitespace-nowrap">
                  Creator Studio
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden lg:block">AI TTS, Translation &amp; Voice Design</p>
            </div>
          </div>

          {/* Center Navigation Tabs */}
          <nav className="order-3 sm:order-2 w-full sm:w-auto flex items-center justify-start md:justify-center bg-slate-900/80 p-1 rounded-xl border border-slate-800 overflow-x-auto">
            <button
              onClick={() => setActiveTab('studio')}
              className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'studio'
                  ? 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Studio &amp; TTS</span>
            </button>
            <button
              onClick={() => setActiveTab('dubbing')}
              className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'dubbing'
                  ? 'bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <Film className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Video Dub</span>
            </button>
            <button
              onClick={() => setActiveTab('cleaner')}
              className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'cleaner'
                  ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Voice Cleaner</span>
            </button>
            <button
              onClick={() => setActiveTab('voicelab')}
              className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'voicelab'
                  ? 'bg-gradient-to-r from-purple-600 to-purple-700 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <Mic className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Voice Lab</span>
            </button>
            <button
              onClick={() => setActiveTab('live')}
              className={`flex-1 sm:flex-initial flex items-center justify-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'live'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
            >
              <Radio className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
              <span>Live Co-Pilot</span>
            </button>
          </nav>

          {/* Right Section: PWA Install, Connection & Models, Audio Drawer, and Google Auth */}
          <div className="order-2 sm:order-3 flex items-center space-x-1.5 sm:space-x-2 shrink-0">
            {/* PWA Install Button (visible on mobile & desktop) */}
            {!isInstalled && isInstallable && (
              <button
                onClick={install}
                className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 text-xs font-medium transition whitespace-nowrap shrink-0"
                title="Install PWA to Home Screen / Desktop"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="sm:hidden">Install</span>
                <span className="hidden sm:inline">Install PWA</span>
              </button>
            )}

            {!isInstalled && isIOS && (
              <button
                onClick={() => setShowIOSGuide(true)}
                className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-medium transition whitespace-nowrap shrink-0"
                title="Install VoxTube on iOS"
              >
                <Laptop className="w-3.5 h-3.5" />
                <span className="sm:hidden">iOS App</span>
                <span className="hidden sm:inline">Install on iOS</span>
              </button>
            )}

            {/* Connection, Failover & Connected Models Verifier */}
            <button
              type="button"
              onClick={() => {
                setShowModelsModal(true);
                if (!systemVerify && onVerifySystem) {
                  onVerifySystem(false);
                }
              }}
              className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition whitespace-nowrap shrink-0 ${
                isConnected
                  ? 'bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-200 border-emerald-700/60'
                  : 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 border-slate-700'
              }`}
              title="Verify API connection, check backup key failover slots, and select connected Gemini models"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isVerifyingSystem
                    ? 'bg-amber-400 animate-ping'
                    : isConnected
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                }`}
              />
              <Cpu className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {isConnected ? 'Models' : 'Verify API'}
              </span>
            </button>

            {/* Public Documentation Screen Button */}
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'docs' ? 'studio' : 'docs')}
              className={`flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-medium transition whitespace-nowrap shrink-0 ${
                activeTab === 'docs'
                  ? 'bg-indigo-600 text-white border-indigo-400 shadow-md'
                  : 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 border-slate-700'
              }`}
              title="Open Public Documentation & User Guide"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Docs</span>
            </button>

            {/* Dedicated Settings Screen Button */}
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'settings' ? 'studio' : 'settings')}
              className={`flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-medium transition whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'bg-indigo-600 text-white border-indigo-400 shadow-md'
                  : 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 border-slate-700'
              }`}
              title="Open dedicated Settings & Full System Verification Screen"
            >
              <Settings className={`w-3.5 h-3.5 ${activeTab === 'settings' ? 'animate-spin' : ''}`} style={activeTab === 'settings' ? { animationDuration: '6s' } : undefined} />
              <span className="hidden sm:inline">Settings</span>
            </button>

            {/* Saved Audio Library Drawer Toggle */}
            <button
              onClick={onOpenHistory}
              className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 border border-slate-700 text-xs font-medium transition relative whitespace-nowrap shrink-0"
              title="Open Creator Library"
            >
              <FolderOpen className="w-4 h-4 text-amber-400" />
              <span className="hidden md:inline">Library</span>
              {savedAudiosCount > 0 && (
                <span className="bg-amber-500 text-slate-950 text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums">
                  {savedAudiosCount}
                </span>
              )}
            </button>

            {/* User Auth with Firebase */}
            {user ? (
              <div className="flex items-center space-x-1.5 pl-0.5">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Creator'}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full border border-indigo-500/40 object-cover"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-indigo-700 text-white flex items-center justify-center font-bold text-xs">
                    {(user.displayName || user.email || 'C')[0].toUpperCase()}
                  </div>
                )}
                <button
                  onClick={handleLogout}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition"
                  title="Sign Out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={handleLogin}
                disabled={authLoading}
                className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 text-white text-xs font-medium shadow-sm transition whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{authLoading ? 'Signing In...' : 'Google Login'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Auth Error Notice */}
        {authError && (
          <div className="mb-2 px-3 py-2 rounded-lg bg-red-950/70 border border-red-800/80 text-red-200 text-xs flex items-center justify-between gap-2">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="text-red-300 hover:text-white font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* API Verification, Failover Pool & Connected Models Modal */}
      {showModelsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Connection Verifier &amp; Connected Models
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Live Gemini key pool check, automatic failover status &amp; active model selector
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowModelsModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Connection Status Banner */}
            <div
              className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                isConnected
                  ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-100'
                  : 'bg-amber-950/50 border-amber-700/60 text-amber-100'
              }`}
            >
              <div className="flex items-start gap-2">
                {isConnected ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-bold">
                    {isVerifyingSystem
                      ? 'Checking Gemini connection & discovering models...'
                      : isConnected
                      ? 'Verified & Connected'
                      : 'Verification Pending / Attention Needed'}
                  </p>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    {systemVerify?.message || 'Click Verify Now to check active API slots and connected models.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onVerifySystem?.(true)}
                disabled={isVerifyingSystem}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold border border-slate-600 disabled:opacity-50 shrink-0 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isVerifyingSystem ? 'animate-spin' : ''}`} />
                <span>{isVerifyingSystem ? 'Checking...' : 'Full Verify'}</span>
              </button>
            </div>

            {/* Active Key Failover Pool */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300">
                  Secret Key Failover Slots ({systemVerify?.totalKeySlots || 0} configured)
                </span>
                {systemVerify && systemVerify.totalKeySlots > 0 && (
                  <span className="text-[11px] font-mono text-indigo-300">
                    Active Slot: #{systemVerify.activeKeySlot}
                  </span>
                )}
              </div>
              {systemVerify?.slotStatuses && systemVerify.slotStatuses.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {systemVerify.slotStatuses.map((slot) => (
                    <div
                      key={slot.slot}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-[11px]"
                    >
                      <span className="font-semibold text-slate-200">Secret Key #{slot.slot}</span>
                      <span
                        className={`font-medium ${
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
              )}
              <p className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800/80 rounded-xl p-2.5 leading-relaxed">
                Security Policy: API keys stay safely on the backend server via Environment <strong>Secrets</strong> (<code className="text-indigo-300">GEMINI_API_KEY</code>, <code className="text-indigo-300">GEMINI_API_KEY_2</code>) and are never stored in browser inputs.
              </p>
            </div>

            {/* Active Model Selection */}
            {systemVerify && (
              <div className="space-y-3 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">
                    Select Active Connected Models ({totalConnectedModels} discovered)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-1">
                    <label htmlFor="modal-text-model" className="text-[11px] font-medium text-slate-400">
                      Script, Clean &amp; Translation Model
                    </label>
                    <select
                      id="modal-text-model"
                      value={preferredTextModel}
                      onChange={(e) => setPreferredTextModel?.(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 text-slate-100 text-xs rounded-xl px-2.5 py-2 focus:outline-none focus:border-indigo-500"
                    >
                      {systemVerify.availableModels.text.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="modal-tts-model" className="text-[11px] font-medium text-slate-400">
                      TTS Speech Synthesis Model
                    </label>
                    <select
                      id="modal-tts-model"
                      value={preferredTtsModel}
                      onChange={(e) => setPreferredTtsModel?.(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 text-slate-100 text-xs rounded-xl px-2.5 py-2 focus:outline-none focus:border-indigo-500"
                    >
                      <option value="auto">Smart Auto (Flash-Lite / Flagship)</option>
                      {systemVerify.availableModels.tts.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live Model Pills */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-400">All Connected Models:</p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-slate-950 border border-slate-800">
                    {[
                      ...systemVerify.availableModels.tts,
                      ...systemVerify.availableModels.text,
                      ...systemVerify.availableModels.live,
                    ].map((modelId) => (
                      <span
                        key={modelId}
                        className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700/80 text-[10px] font-mono text-indigo-200"
                      >
                        {modelId}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowModelsModal(false);
                  setActiveTab('settings');
                }}
                className="flex-1 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 py-2 text-xs font-semibold transition"
              >
                Open Full Settings Screen →
              </button>
              <button
                type="button"
                onClick={() => setShowModelsModal(false)}
                className="px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white py-2 text-xs font-semibold transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS Safari PWA Install Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-6 shadow-2xl">
            <div className="flex items-center space-x-2 text-indigo-400 mb-3">
              <Info className="w-5 h-5" />
              <h3 className="text-base font-semibold text-white">Install on iPhone / iPad</h3>
            </div>
            <div className="text-xs text-slate-300 space-y-2">
              <p>1. Tap the <strong className="text-white">Share button</strong> (square with arrow up) at the bottom of Safari.</p>
              <p>2. Scroll down in the share sheet and tap <strong className="text-white">"Add to Home Screen"</strong>.</p>
              <p>3. Tap <strong className="text-white">Add</strong> in the top right corner.</p>
            </div>
            <button
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-xl bg-slate-800 hover:bg-slate-700 text-white py-2 text-xs font-semibold transition"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </header>
  );
};

