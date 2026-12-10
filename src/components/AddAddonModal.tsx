import React, { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
import type {
  AddonManifest,
  CustomAddonConfig,
  SmbSourceConfig,
  WebDavSourceConfig,
} from '../types/music';

export type SourceModalKind = 'addon' | 'webdav' | 'smb';

interface AddAddonModalProps {
  isOpen: boolean;
  mode: SourceModalKind;
  editingAddon?: CustomAddonConfig | null;
  editingWebDav?: WebDavSourceConfig | null;
  editingSmb?: SmbSourceConfig | null;
  onClose: () => void;
}

const INPUT_CLASS =
  'w-full rounded-[14px] bg-black/[0.045] dark:bg-white/[0.08] border border-black/[0.06] dark:border-white/[0.08] px-4 py-3 text-[15px] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-black/25 dark:focus:border-white/30 transition-colors';

function parseSmbHostAndPort(raw: string): { host: string; port: number } {
  const trimmed = raw.trim();
  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx > 0 && !trimmed.includes(']')) {
    const hostPart = trimmed.slice(0, colonIdx).trim();
    const portNum = Number(trimmed.slice(colonIdx + 1).trim());
    if (hostPart && Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535) {
      return { host: hostPart, port: Math.floor(portNum) };
    }
  }
  return { host: trimmed, port: 445 };
}

export const AddAddonModal: React.FC<AddAddonModalProps> = ({
  isOpen,
  mode,
  editingAddon = null,
  editingWebDav = null,
  editingSmb = null,
  onClose,
}) => {
  const {
    addCustomAddon,
    removeCustomAddon,
    addWebDavSource,
    removeWebDavSource,
    addSmbSource,
    removeSmbSource,
    preferences,
    updatePreferences,
    refreshAudioSources,
    pushToast,
  } = useWaveChord();

  // Addon form state
  const [addonUrl, setAddonUrl] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [showAddonAuth, setShowAddonAuth] = useState(false);
  const [validatedConfig, setValidatedConfig] = useState<CustomAddonConfig | null>(null);
  const [validatedUrlKey, setValidatedUrlKey] = useState('');
  const [addonSettingsDraft, setAddonSettingsDraft] = useState<Record<string, string | boolean>>({});

  // WebDAV form state
  const [webdavUrl, setWebdavUrl] = useState('');
  const [webdavUsername, setWebdavUsername] = useState('');
  const [webdavPassword, setWebdavPassword] = useState('');

  // SMB form state
  const [smbHostPort, setSmbHostPort] = useState('');
  const [smbShareName, setSmbShareName] = useState('');
  const [smbFolderPath, setSmbFolderPath] = useState('');
  const [smbUsername, setSmbUsername] = useState('');
  const [smbPassword, setSmbPassword] = useState('');
  const [smbGatewayUrl, setSmbGatewayUrl] = useState('');
  const [showSmbGatewayInput, setShowSmbGatewayInput] = useState(false);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!isOpen) return;
    setTestResult(null);
    setTesting(false);
    setSaving(false);

    if (mode === 'addon') {
      if (editingAddon) {
        setAddonUrl(editingAddon.manifestUrl || editingAddon.baseUrl || '');
        setAuthToken(editingAddon.authToken || '');
        setAuthHeaderName(editingAddon.authHeaderName || 'Authorization');
        setShowAddonAuth(Boolean(editingAddon.authToken || editingAddon.requiresAuth));
        setValidatedConfig(editingAddon);
        setValidatedUrlKey((editingAddon.manifestUrl || editingAddon.baseUrl || '').trim());
        const savedCfg = (preferences.sourceConfigs || {})[editingAddon.id] || {};
        const initialSettings: Record<string, string | boolean> = {};
        for (const field of editingAddon.settingsSchema || []) {
          if (savedCfg[field.key] !== undefined) {
            initialSettings[field.key] = savedCfg[field.key];
          } else if (field.defaultValue !== undefined) {
            initialSettings[field.key] = field.defaultValue;
          }
        }
        setAddonSettingsDraft(initialSettings);
      } else {
        setAddonUrl('');
        setAuthToken('');
        setAuthHeaderName('Authorization');
        setShowAddonAuth(false);
        setValidatedConfig(null);
        setValidatedUrlKey('');
        setAddonSettingsDraft({});
      }
    } else if (mode === 'webdav') {
      if (editingWebDav) {
        setWebdavUrl(
          editingWebDav.musicPath && editingWebDav.musicPath !== '/'
            ? `${editingWebDav.baseUrl.replace(/\/+$/, '')}/${editingWebDav.musicPath.replace(/^\/+/, '')}`
            : editingWebDav.baseUrl
        );
        setWebdavUsername(editingWebDav.username || '');
        setWebdavPassword(editingWebDav.password || '');
      } else {
        setWebdavUrl('');
        setWebdavUsername('');
        setWebdavPassword('');
      }
    } else if (mode === 'smb') {
      if (editingSmb) {
        setSmbHostPort(
          editingSmb.port && editingSmb.port !== 445
            ? `${editingSmb.host}:${editingSmb.port}`
            : editingSmb.host
        );
        setSmbShareName(editingSmb.shareName || '');
        setSmbFolderPath(editingSmb.folderPath || '');
        setSmbUsername(editingSmb.username || '');
        setSmbPassword(editingSmb.password || '');
        setSmbGatewayUrl(editingSmb.gatewayUrl || '');
        setShowSmbGatewayInput(Boolean(editingSmb.gatewayUrl));
      } else {
        setSmbHostPort('');
        setSmbShareName('');
        setSmbFolderPath('');
        setSmbUsername('');
        setSmbPassword('');
        setSmbGatewayUrl('');
        setShowSmbGatewayInput(false);
      }
    }
  }, [isOpen, mode, editingAddon, editingWebDav, editingSmb, preferences.sourceConfigs]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const validateAddonRequest = async (): Promise<{
    ok: boolean;
    message: string;
    config?: CustomAddonConfig;
    authRequired?: boolean;
  }> => {
    const cleanUrl = addonUrl.trim();
    if (!cleanUrl) {
      return { ok: false, message: 'Enter an addon server or manifest URL.' };
    }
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
      health?: string;
      message?: string;
      addon?: CustomAddonConfig;
      manifest?: AddonManifest;
    } | null;

    if (res.ok && json?.ok && json.addon) {
      return {
        ok: true,
        message: json.message || `Verified ${json.addon.name}`,
        config: json.addon,
      };
    }
    return {
      ok: false,
      authRequired: json?.health === 'auth_required',
      message: json?.message || 'No manifest at that URL',
    };
  };

  const handleTest = async () => {
    triggerHaptic('light');
    setTesting(true);
    setTestResult(null);
    try {
      if (mode === 'addon') {
        const res = await validateAddonRequest();
        if (res.ok && res.config) {
          setValidatedConfig(res.config);
          setValidatedUrlKey(addonUrl.trim());
          if (res.config.settingsSchema?.length) {
            setAddonSettingsDraft((prev) => {
              const next = { ...prev };
              for (const f of res.config!.settingsSchema || []) {
                if (next[f.key] === undefined && f.defaultValue !== undefined) {
                  next[f.key] = f.defaultValue;
                }
              }
              return next;
            });
          }
          setTestResult({ ok: true, message: res.message });
        } else {
          if (res.authRequired) setShowAddonAuth(true);
          setTestResult({ ok: false, message: res.message });
        }
      } else if (mode === 'webdav') {
        const cleanUrl = webdavUrl.trim();
        if (!cleanUrl) {
          setTestResult({ ok: false, message: 'Enter a WebDAV server URL first.' });
          return;
        }
        const res = await fetch('/api/sources/webdav/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            baseUrl: cleanUrl,
            musicPath: '',
            username: webdavUsername.trim() || undefined,
            password: webdavPassword || undefined,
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
      } else if (mode === 'smb') {
        const parsed = parseSmbHostAndPort(smbHostPort);
        if (!parsed.host || !smbShareName.trim()) {
          setTestResult({ ok: false, message: 'Enter hostname and share name first.' });
          return;
        }
        const res = await fetch('/api/sources/smb/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: parsed.host,
            port: parsed.port,
            shareName: smbShareName.trim(),
            folderPath: smbFolderPath.trim(),
            username: smbUsername.trim() || undefined,
            password: smbPassword || undefined,
            gatewayUrl: smbGatewayUrl.trim() || undefined,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          unsupported?: boolean;
          message?: string;
        } | null;
        if (res.ok && json?.ok) {
          setTestResult({ ok: true, message: json.message || 'SMB share verified via gateway.' });
        } else {
          if (json?.unsupported) setShowSmbGatewayInput(true);
          setTestResult({ ok: false, message: json?.message || 'Unable to verify SMB share.' });
        }
      }
    } catch {
      setTestResult({ ok: false, message: 'Network error contacting server.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    triggerHaptic('selection');
    setSaving(true);
    setTestResult(null);

    try {
      if (mode === 'addon') {
        const cleanUrl = addonUrl.trim();
        if (!cleanUrl) {
          setTestResult({ ok: false, message: 'Enter an addon server or manifest URL.' });
          return;
        }
        try {
          new URL(cleanUrl);
        } catch {
          setTestResult({ ok: false, message: 'Enter a valid URL starting with https://.' });
          return;
        }

        let resolvedAddon =
          validatedConfig && validatedUrlKey === cleanUrl ? validatedConfig : null;
        if (!resolvedAddon) {
          const check = await validateAddonRequest();
          if (!check.ok || !check.config) {
            if (check.authRequired) setShowAddonAuth(true);
            setTestResult({ ok: false, message: check.message });
            return;
          }
          resolvedAddon = check.config;
        }

        const finalId = editingAddon?.id || resolvedAddon.id;
        const finalAddon: CustomAddonConfig = {
          ...resolvedAddon,
          id: finalId,
          authToken: authToken.trim() || resolvedAddon.authToken,
          authHeaderName: authHeaderName.trim() || resolvedAddon.authHeaderName,
          addedAt: editingAddon?.addedAt || Date.now(),
        };

        await addCustomAddon(finalAddon);
        if (finalAddon.settingsSchema?.length && Object.keys(addonSettingsDraft).length > 0) {
          const existingCfgs = preferences.sourceConfigs || {};
          await updatePreferences({
            sourceConfigs: {
              ...existingCfgs,
              [finalAddon.id]: {
                ...(existingCfgs[finalAddon.id] || {}),
                ...addonSettingsDraft,
              },
            },
          });
        }
        await refreshAudioSources(true);
        onClose();
        return;
      }

      if (mode === 'webdav') {
        const cleanUrl = webdavUrl.trim().replace(/\/+$/, '');
        if (!cleanUrl) {
          setTestResult({ ok: false, message: 'Enter a WebDAV server URL.' });
          return;
        }
        let hostLabel = 'WebDAV';
        try {
          hostLabel = new URL(cleanUrl).hostname;
        } catch {
          setTestResult({ ok: false, message: 'Enter a valid URL starting with https://.' });
          return;
        }

        const config: WebDavSourceConfig = {
          id: editingWebDav?.id || `webdav_${Date.now()}`,
          name: editingWebDav?.name || `WebDAV (${hostLabel})`,
          baseUrl: cleanUrl,
          musicPath: '',
          username: webdavUsername.trim() || undefined,
          password: webdavPassword || undefined,
          allowDownloads: true,
          addedAt: editingWebDav?.addedAt || Date.now(),
        };
        await addWebDavSource(config);
        await refreshAudioSources(true);
        onClose();
        return;
      }

      if (mode === 'smb') {
        const parsed = parseSmbHostAndPort(smbHostPort);
        const share = smbShareName.trim();
        if (!parsed.host || !share) {
          setTestResult({ ok: false, message: 'Hostname and share name are required.' });
          return;
        }

        const config: SmbSourceConfig = {
          id: editingSmb?.id || `smb_${Date.now()}`,
          name: editingSmb?.name || `${parsed.host}/${share}`,
          host: parsed.host,
          port: parsed.port,
          shareName: share,
          folderPath: smbFolderPath.trim() || undefined,
          username: smbUsername.trim() || undefined,
          password: smbPassword || undefined,
          gatewayUrl: smbGatewayUrl.trim() || undefined,
          allowDownloads: true,
          addedAt: editingSmb?.addedAt || Date.now(),
        };
        await addSmbSource(config);
        await refreshAudioSources(true);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    triggerHaptic('light');
    if (mode === 'addon' && editingAddon) {
      await removeCustomAddon(editingAddon.id);
    } else if (mode === 'webdav' && editingWebDav) {
      await removeWebDavSource(editingWebDav.id);
    } else if (mode === 'smb' && editingSmb) {
      await removeSmbSource(editingSmb.id);
    }
    onClose();
  };

  const hasValidInputs =
    mode === 'addon'
      ? addonUrl.trim().length > 0
      : mode === 'webdav'
      ? webdavUrl.trim().length > 0
      : smbHostPort.trim().length > 0 && smbShareName.trim().length > 0;

  const isEditingExisting =
    (mode === 'addon' && Boolean(editingAddon)) ||
    (mode === 'webdav' && Boolean(editingWebDav)) ||
    (mode === 'smb' && Boolean(editingSmb));

  const title =
    mode === 'addon'
      ? editingAddon
        ? editingAddon.name
        : 'Add an addon'
      : mode === 'webdav'
      ? 'WebDAV'
      : 'SMB';

  const description =
    mode === 'addon'
      ? 'Point WaveChord at an addon server you host or were given a link to.'
      : mode === 'webdav'
      ? 'Point WaveChord at a WebDAV music folder — your Nextcloud Music directory or any server speaking WebDAV.'
      : 'Point WaveChord at a shared music folder — a NAS or Windows share speaking SMB.';

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/32 dark:bg-black/58 backdrop-blur-[6px]"
          />

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 430, damping: 32, mass: 0.78 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-[360px] rounded-[28px] wc-glass-dialog wc-liquid-rim overflow-hidden text-zinc-950 dark:text-white"
          >
            <div className="px-6 pt-6 pb-5 max-h-[68vh] overflow-y-auto">
              <h2 className="text-center font-display text-[17px] font-bold tracking-tight text-zinc-950 dark:text-white">
                {title}
              </h2>
              <p className="mt-2 text-center text-[13.5px] leading-[1.35] text-zinc-600 dark:text-zinc-300">
                {description}
              </p>

              <div className="mt-4 space-y-2.5">
                {mode === 'addon' && (
                  <>
                    <input
                      type="url"
                      value={addonUrl}
                      onChange={(e) => setAddonUrl(e.target.value)}
                      placeholder="https://my-addon.example.com"
                      aria-label="Addon server or manifest URL"
                      autoFocus
                      className={INPUT_CLASS}
                    />

                    {(showAddonAuth || editingAddon) && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="password"
                          value={authToken}
                          onChange={(e) => setAuthToken(e.target.value)}
                          placeholder="Auth token (optional)"
                          aria-label="Auth token"
                          className={INPUT_CLASS}
                        />
                        {authToken.trim().length > 0 && (
                          <input
                            type="text"
                            value={authHeaderName}
                            onChange={(e) => setAuthHeaderName(e.target.value)}
                            placeholder="Header name (Authorization)"
                            aria-label="Auth header name"
                            className={INPUT_CLASS}
                          />
                        )}
                      </div>
                    )}

                    {validatedConfig?.settingsSchema && validatedConfig.settingsSchema.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                        {validatedConfig.settingsSchema.map((field) => (
                          <div key={field.key} className="text-left">
                            <span className="block text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400 mb-1 px-1">
                              {field.label}
                            </span>
                            {field.type === 'select' && field.options?.length ? (
                              <select
                                value={String(
                                  addonSettingsDraft[field.key] ??
                                    field.defaultValue ??
                                    field.options[0]?.value ??
                                    ''
                                )}
                                onChange={(e) =>
                                  setAddonSettingsDraft((prev) => ({
                                    ...prev,
                                    [field.key]: e.target.value,
                                  }))
                                }
                                className={INPUT_CLASS}
                              >
                                {field.options.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            ) : field.type === 'boolean' ? (
                              <label className="flex items-center justify-between px-3 py-2.5 rounded-[14px] bg-black/[0.04] dark:bg-white/[0.06]">
                                <span className="text-[13.5px] text-zinc-800 dark:text-zinc-200">
                                  {field.description || field.label}
                                </span>
                                <input
                                  type="checkbox"
                                  checked={Boolean(
                                    addonSettingsDraft[field.key] ?? field.defaultValue ?? false
                                  )}
                                  onChange={(e) =>
                                    setAddonSettingsDraft((prev) => ({
                                      ...prev,
                                      [field.key]: e.target.checked,
                                    }))
                                  }
                                  className="w-4 h-4 accent-[#1ed760]"
                                />
                              </label>
                            ) : (
                              <input
                                type="text"
                                value={String(addonSettingsDraft[field.key] ?? field.defaultValue ?? '')}
                                onChange={(e) =>
                                  setAddonSettingsDraft((prev) => ({
                                    ...prev,
                                    [field.key]: e.target.value,
                                  }))
                                }
                                className={INPUT_CLASS}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {!showAddonAuth && !editingAddon && (
                      <div className="pt-0.5 text-center">
                        <button
                          type="button"
                          onClick={() => setShowAddonAuth(true)}
                          className="text-[12px] text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors"
                        >
                          Add auth token
                        </button>
                      </div>
                    )}
                  </>
                )}

                {mode === 'webdav' && (
                  <>
                    <input
                      type="url"
                      value={webdavUrl}
                      onChange={(e) => setWebdavUrl(e.target.value)}
                      placeholder="https://cloud.example.com/remote.php/dav/files/user/Music"
                      aria-label="WebDAV server URL"
                      autoFocus
                      className={INPUT_CLASS}
                    />
                    <input
                      type="text"
                      value={webdavUsername}
                      onChange={(e) => setWebdavUsername(e.target.value)}
                      placeholder="Username"
                      aria-label="Username"
                      className={INPUT_CLASS}
                    />
                    <input
                      type="password"
                      value={webdavPassword}
                      onChange={(e) => setWebdavPassword(e.target.value)}
                      placeholder="Password"
                      aria-label="Password"
                      className={INPUT_CLASS}
                    />
                  </>
                )}

                {mode === 'smb' && (
                  <>
                    <input
                      type="text"
                      value={smbHostPort}
                      onChange={(e) => setSmbHostPort(e.target.value)}
                      placeholder="nas.local or 192.168.1.10:4445"
                      aria-label="SMB hostname or IP and port"
                      autoFocus
                      className={INPUT_CLASS}
                    />
                    <input
                      type="text"
                      value={smbShareName}
                      onChange={(e) => setSmbShareName(e.target.value)}
                      placeholder="Share name, e.g. Music"
                      aria-label="Share name"
                      className={INPUT_CLASS}
                    />
                    <input
                      type="text"
                      value={smbFolderPath}
                      onChange={(e) => setSmbFolderPath(e.target.value)}
                      placeholder="Folder inside the share, e.g. media/music"
                      aria-label="Folder inside the share"
                      className={INPUT_CLASS}
                    />
                    <input
                      type="text"
                      value={smbUsername}
                      onChange={(e) => setSmbUsername(e.target.value)}
                      placeholder="Username"
                      aria-label="Username"
                      className={INPUT_CLASS}
                    />
                    <input
                      type="password"
                      value={smbPassword}
                      onChange={(e) => setSmbPassword(e.target.value)}
                      placeholder="Password"
                      aria-label="Password"
                      className={INPUT_CLASS}
                    />

                    {showSmbGatewayInput ? (
                      <input
                        type="url"
                        value={smbGatewayUrl}
                        onChange={(e) => setSmbGatewayUrl(e.target.value)}
                        placeholder="https://smb-gateway.example.com"
                        aria-label="HTTPS SMB gateway URL"
                        className={INPUT_CLASS}
                      />
                    ) : (
                      <div className="pt-0.5 text-center">
                        <button
                          type="button"
                          onClick={() => setShowSmbGatewayInput(true)}
                          className="text-[12px] text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors"
                        >
                          Configure HTTPS SMB gateway
                        </button>
                      </div>
                    )}
                  </>
                )}

                {testResult && (
                  <div
                    className={`rounded-[12px] px-3 py-2 text-[12.5px] leading-snug flex items-start gap-2 ${
                      testResult.ok
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-[#1ed760]'
                        : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {testResult.ok && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
                    <span>{testResult.message}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="divide-y divide-black/[0.08] dark:divide-white/[0.09] border-t border-black/[0.08] dark:border-white/[0.09]">
              <button
                type="button"
                disabled={testing || saving || !hasValidInputs}
                onClick={handleTest}
                className="w-full py-3.5 text-[16px] font-medium text-zinc-900 dark:text-white disabled:text-zinc-400 dark:disabled:text-zinc-500 hover:bg-black/[0.04] active:bg-black/[0.08] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.1] transition-colors flex items-center justify-center gap-2"
              >
                {testing && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Test</span>
              </button>

              <button
                type="button"
                disabled={testing || saving || !hasValidInputs}
                onClick={handleSave}
                className="w-full py-3.5 text-[16px] font-medium text-zinc-900 dark:text-white disabled:text-zinc-400 dark:disabled:text-zinc-500 hover:bg-black/[0.04] active:bg-black/[0.08] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.1] transition-colors flex items-center justify-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save</span>
              </button>

              {isEditingExisting && (
                <button
                  type="button"
                  disabled={testing || saving}
                  onClick={handleRemove}
                  className="w-full py-3.5 text-[16px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/[0.08] active:bg-rose-500/[0.14] transition-colors"
                >
                  Remove
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full py-3.5 text-[16px] font-semibold text-zinc-950 dark:text-white hover:bg-black/[0.04] active:bg-black/[0.08] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.1] transition-colors"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
