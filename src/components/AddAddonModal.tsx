import React, { useEffect, useState } from 'react';
import { Check, FolderOpen, KeyRound, Loader2, Server, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion } from '../lib/haptics';
import type { AddonManifest, CustomAddonConfig } from '../types/music';

interface AddAddonModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalMode = 'addon' | 'webdav';

export const AddAddonModal: React.FC<AddAddonModalProps> = ({ isOpen, onClose }) => {
  const { addCustomAddon, addWebDavSource, pushToast, preferences } = useWaveChord();

  const [mode, setMode] = useState<ModalMode>('addon');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [musicPath, setMusicPath] = useState('/Music');
  const [testing, setTesting] = useState(false);
  const [validatedConfig, setValidatedConfig] = useState<CustomAddonConfig | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const resetForm = () => {
    setName('');
    setBaseUrl('');
    setUsername('');
    setPassword('');
    setAuthToken('');
    setAuthHeaderName('Authorization');
    setMusicPath('/Music');
    setValidatedConfig(null);
    setTestResult(null);
  };

  const handleValidate = async () => {
    const cleanUrl = baseUrl.trim();
    if (!cleanUrl) {
      setTestResult({ ok: false, message: 'Enter a server URL first.' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    setValidatedConfig(null);

    try {
      if (mode === 'webdav') {
        const res = await fetch('/api/sources/webdav/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            baseUrl: cleanUrl,
            name: name.trim() || 'WebDAV Music',
            musicPath: musicPath.trim() || '/',
            username: username.trim() || undefined,
            password: password || undefined,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
        } | null;
        if (res.ok && json?.ok) {
          setTestResult({ ok: true, message: json.message || 'WebDAV connection verified.' });
        } else {
          setTestResult({ ok: false, message: json?.message || 'Unable to connect to WebDAV server.' });
        }
      } else {
        const res = await fetch('/api/sources/addons/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: cleanUrl,
            authToken: authToken.trim() || undefined,
            authHeaderName: authHeaderName.trim() || undefined,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          addonConfig?: CustomAddonConfig;
          manifest?: AddonManifest;
        } | null;
        if (res.ok && json?.ok) {
          if (json.addonConfig) {
            setValidatedConfig(json.addonConfig);
          }
          if (!name.trim() && json.manifest?.name) {
            setName(json.manifest.name);
          }
          setTestResult({ ok: true, message: json.message || 'Manifest verified.' });
        } else {
          setTestResult({ ok: false, message: json?.message || 'Unable to validate addon URL.' });
        }
      }
    } catch {
      setTestResult({ ok: false, message: 'Network error contacting server.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl) {
      pushToast('Enter a server URL.', 'error');
      return;
    }
    try {
      new URL(cleanUrl);
    } catch {
      pushToast('Enter a valid URL starting with https:// or http://.', 'error');
      return;
    }

    if (mode === 'webdav') {
      const cleanName = name.trim() || 'WebDAV Music';
      await addWebDavSource({
        id: `webdav_${Date.now()}`,
        name: cleanName.slice(0, 60),
        baseUrl: cleanUrl,
        musicPath: musicPath.trim() || '/',
        username: username.trim() || undefined,
        password: password || undefined,
        allowDownloads: true,
        addedAt: Date.now(),
      });
    } else {
      const cleanName = name.trim() || validatedConfig?.name || 'Custom Addon';
      const normalizedManifest = cleanUrl.endsWith('.json') ? cleanUrl : `${cleanUrl}/manifest.json`;
      const normalizedBase = cleanUrl.endsWith('.json')
        ? cleanUrl.replace(/\/[^/]+\.json$/i, '')
        : cleanUrl;

      const addon: CustomAddonConfig = validatedConfig
        ? {
            ...validatedConfig,
            name: cleanName.slice(0, 60),
            authToken: authToken.trim() || validatedConfig.authToken,
            authHeaderName: authHeaderName.trim() || validatedConfig.authHeaderName,
            addedAt: Date.now(),
          }
        : {
            id: `addon_${Date.now()}`,
            baseUrl: normalizedBase,
            manifestUrl: normalizedManifest,
            name: cleanName.slice(0, 60),
            version: '1.0.0',
            authToken: authToken.trim() || undefined,
            authHeaderName: authHeaderName.trim() || undefined,
            allowDownloads: true,
            supportedFormats: ['FLAC', 'MP3', 'AAC'],
            maxQualityLabel: 'FLAC / MP3',
            requiresAuth: Boolean(authToken.trim()),
            searchPath: '/search',
            addedAt: Date.now(),
          };
      await addCustomAddon(addon);
    }

    resetForm();
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))]"
          role="dialog"
          aria-modal="true"
          aria-label="Add audio source"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-[6px]"
          />
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 14 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 410, damping: 32, mass: 0.8 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-md rounded-[24px] wc-glass-dialog wc-liquid-rim overflow-hidden text-zinc-950 dark:text-white"
          >
            <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between">
              <h2 className="font-display text-[16px] font-bold text-zinc-950 dark:text-white tracking-tight">Add audio source</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-black/[0.06] hover:bg-black/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] flex items-center justify-center text-zinc-700 dark:text-white/80 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/[0.05] dark:bg-black/50 p-1 border border-black/[0.07] dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setMode('addon');
                setTestResult(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-[12.5px] font-medium transition-colors ${
                mode === 'addon'
                  ? 'bg-white text-zinc-950 shadow-sm dark:bg-white/[0.12] dark:text-white dark:shadow-none'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <Server className="w-3.5 h-3.5" />
              <span>Audio Addon</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('webdav');
                setTestResult(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-[12.5px] font-medium transition-colors ${
                mode === 'webdav'
                  ? 'bg-white text-zinc-950 shadow-sm dark:bg-white/[0.12] dark:text-white dark:shadow-none'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>WebDAV</span>
            </button>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400">Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={mode === 'webdav' ? 'Home NAS' : 'Custom Addon'}
                className="mt-1 w-full rounded-xl border border-black/[0.1] dark:border-white/[0.08] bg-black/[0.04] dark:bg-black/50 px-3.5 py-2.5 text-[14px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-black/30 dark:focus:border-white/25"
              />
            </label>

            <label className="block">
              <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400">
                {mode === 'webdav' ? 'WebDAV server URL' : 'Manifest or server URL'}
              </span>
              <input
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={
                  mode === 'webdav'
                    ? 'https://nas.example.com/dav'
                    : 'https://addon.example.com/manifest.json'
                }
                className="mt-1 w-full rounded-xl border border-black/[0.1] dark:border-white/[0.08] bg-black/[0.04] dark:bg-black/50 px-3.5 py-2.5 text-[14px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-black/30 dark:focus:border-white/25"
              />
            </label>

            {mode === 'webdav' ? (
              <>
                <label className="block">
                  <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400">Library folder</span>
                  <input
                    type="text"
                    value={musicPath}
                    onChange={(e) => setMusicPath(e.target.value)}
                    placeholder="/Music"
                    className="mt-1 w-full rounded-xl border border-black/[0.1] dark:border-white/[0.08] bg-black/[0.04] dark:bg-black/50 px-3.5 py-2.5 text-[14px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-black/30 dark:focus:border-white/25"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400">Username</span>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Optional"
                      className="mt-1 w-full rounded-xl border border-black/[0.1] dark:border-white/[0.08] bg-black/[0.04] dark:bg-black/50 px-3 py-2.5 text-[13px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400">Password</span>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Optional"
                      className="mt-1 w-full rounded-xl border border-black/[0.1] dark:border-white/[0.08] bg-black/[0.04] dark:bg-black/50 px-3 py-2.5 text-[13px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <label className="block">
                  <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Auth token (optional)</span>
                  </span>
                  <input
                    type="password"
                    value={authToken}
                    onChange={(e) => setAuthToken(e.target.value)}
                    placeholder="Bearer or API key"
                    className="mt-1 w-full rounded-xl border border-black/[0.1] dark:border-white/[0.08] bg-black/[0.04] dark:bg-black/50 px-3.5 py-2.5 text-[13px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                  />
                </label>

                {authToken.trim().length > 0 && (
                  <label className="block">
                    <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400">Auth header name</span>
                    <input
                      type="text"
                      value={authHeaderName}
                      onChange={(e) => setAuthHeaderName(e.target.value)}
                      placeholder="Authorization"
                      className="mt-1 w-full rounded-xl border border-black/[0.1] dark:border-white/[0.08] bg-black/[0.04] dark:bg-black/50 px-3.5 py-2.5 text-[13px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none"
                    />
                  </label>
                )}
              </div>
            )}
          </div>

          {testResult && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-[12.5px] flex items-center gap-2 ${
                testResult.ok
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-[#1ed760]'
                  : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
              }`}
            >
              {testResult.ok && <Check className="w-4 h-4 shrink-0" />}
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={handleValidate}
              className="px-4 py-2.5 rounded-xl bg-black/[0.06] hover:bg-black/[0.11] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] text-[13px] font-medium text-zinc-800 dark:text-zinc-200 flex items-center gap-2 disabled:opacity-50"
            >
              {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Test</span>
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-black text-[13px] font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
            >
              Save source
            </button>
          </div>
        </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
