import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Puzzle,
  Sparkles,
  X,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import type { AddonManifest, CustomAddonConfig } from '../types/music';

export interface AddAddonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (addon: CustomAddonConfig) => void;
  initialUrl?: string;
}

export const AddAddonModal: React.FC<AddAddonModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialUrl = '',
}) => {
  const { addCustomAddon } = useWaveChord();

  const [addonUrl, setAddonUrl] = useState(initialUrl);
  const [addonAuthToken, setAddonAuthToken] = useState('');
  const [addonAuthHeader, setAddonAuthHeader] = useState('Authorization');
  const [showAuthOptions, setShowAuthOptions] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validatedData, setValidatedData] = useState<{
    addon: CustomAddonConfig;
    manifest: AddonManifest;
    message: string;
    latencyMs?: number;
  } | null>(null);
  const [iconFailed, setIconFailed] = useState(false);

  // Sync initial URL if passed
  useEffect(() => {
    if (initialUrl && !addonUrl) {
      setAddonUrl(initialUrl);
    }
  }, [initialUrl, addonUrl]);

  // Reset internal state when modal closes or opens
  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setValidatedData(null);
      setIconFailed(false);
      setIsConnecting(false);
      setIsSaving(false);
    }
  }, [isOpen]);

  // Handle escape key to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleConnectAndValidate = useCallback(async () => {
    const trimmed = addonUrl.trim();
    if (!trimmed) {
      setError('Enter a valid addon service URL or manifest.json URL.');
      return;
    }

    setError(null);
    setValidatedData(null);
    setIsConnecting(true);

    const startTime = Date.now();
    try {
      const res = await fetch('/api/sources/addons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmed,
          authToken: addonAuthToken.trim() || undefined,
          authHeaderName: addonAuthHeader.trim() || undefined,
        }),
      });

      const json = await res.json().catch(() => null);
      const latencyMs = Date.now() - startTime;

      if (!res.ok || !json?.ok || !json.addon) {
        if (json?.health === 'auth_required') {
          setShowAuthOptions(true);
        }
        setError(json?.message || 'Manifest validation failed. Check the URL and try again.');
        return;
      }

      setIconFailed(false);
      setValidatedData({
        addon: json.addon as CustomAddonConfig,
        manifest: json.manifest as AddonManifest,
        message: json.message || 'Manifest verified successfully.',
        latencyMs,
      });
    } catch {
      setError('Unable to reach validation endpoint or connection timed out.');
    } finally {
      setIsConnecting(false);
    }
  }, [addonUrl, addonAuthToken, addonAuthHeader]);

  const handleSaveAddon = useCallback(async () => {
    if (!validatedData) return;
    setIsSaving(true);
    try {
      await addCustomAddon(validatedData.addon);
      onSuccess?.(validatedData.addon);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save audio source.');
    } finally {
      setIsSaving(false);
    }
  }, [validatedData, addCustomAddon, onSuccess, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validatedData) {
      handleSaveAddon();
    } else {
      handleConnectAndValidate();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-addon-modal-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-zinc-900 border border-white/15 p-6 space-y-5 shadow-2xl relative my-auto wc-glass-sheet text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Puzzle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="add-addon-modal-title" className="font-display text-lg font-bold text-white leading-tight">
                Add an addon
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                Connect a BitChord-compatible audio provider
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Informative Description */}
        <p className="text-xs text-zinc-300 leading-relaxed">
          Enter the public URL of an authorized BitChord audio addon or its manifest endpoint. WaveChord will inspect capabilities, measure connection latency, and register it to your automatic playback fallback list.
        </p>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="addon-service-url" className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              Addon Service URL
            </label>
            <div className="relative">
              <input
                id="addon-service-url"
                type="url"
                value={addonUrl}
                onChange={(e) => {
                  setAddonUrl(e.target.value);
                  if (validatedData) setValidatedData(null);
                  if (error) setError(null);
                }}
                placeholder="https://my-addon.example.com/manifest.json"
                autoFocus
                required
                className="w-full rounded-xl bg-zinc-800/90 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors pr-9"
              />
              {addonUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setAddonUrl('');
                    setValidatedData(null);
                    setError(null);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white p-1"
                  aria-label="Clear input"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-[11px] text-zinc-500">
              Accepts base domain or direct <code className="text-zinc-400 font-mono">/manifest.json</code> path.
            </p>
          </div>

          {/* Optional Authentication Section */}
          <div className="border border-white/10 rounded-2xl bg-zinc-800/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAuthOptions((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.03] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                Authentication settings (optional)
              </span>
              {showAuthOptions ? (
                <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              )}
            </button>

            {showAuthOptions && (
              <div className="p-3.5 pt-1 space-y-3 border-t border-white/10 bg-zinc-800/20">
                <div className="space-y-1">
                  <label htmlFor="addon-auth-token" className="text-[11px] font-medium text-zinc-300 flex items-center gap-1">
                    <KeyRound className="w-3 h-3 text-amber-400" /> Bearer Token / API Key
                  </label>
                  <input
                    id="addon-auth-token"
                    type="password"
                    value={addonAuthToken}
                    onChange={(e) => setAddonAuthToken(e.target.value)}
                    placeholder="Enter auth token or API secret"
                    className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="addon-auth-header" className="text-[11px] font-medium text-zinc-300">
                    Header Name
                  </label>
                  <input
                    id="addon-auth-header"
                    type="text"
                    value={addonAuthHeader}
                    onChange={(e) => setAddonAuthHeader(e.target.value)}
                    placeholder="Authorization"
                    className="w-full rounded-xl bg-zinc-800 border border-white/15 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Error Banner */}
          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-rose-500/15 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-xs text-rose-300 animate-in fade-in duration-150"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <div className="flex-1 leading-relaxed">{error}</div>
            </div>
          )}

          {/* Validated Addon Preview Card */}
          {validatedData && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 space-y-3 text-xs animate-in fade-in duration-150">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 text-emerald-400 font-semibold min-w-0">
                  {validatedData.addon.icon && !iconFailed ? (
                    <img
                      src={validatedData.addon.icon}
                      alt={validatedData.addon.name}
                      referrerPolicy="no-referrer"
                      onError={() => setIconFailed(true)}
                      className="w-6 h-6 rounded-lg object-cover border border-white/15 shrink-0 bg-zinc-800"
                    />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  )}
                  <span className="truncate">{validatedData.addon.name}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                    v{validatedData.manifest.version}
                  </span>
                </div>
                {validatedData.latencyMs !== undefined && (
                  <span className="text-[11px] font-mono text-zinc-400 shrink-0 bg-white/5 px-2 py-0.5 rounded-md">
                    {validatedData.latencyMs} ms
                  </span>
                )}
              </div>

              {validatedData.addon.description && (
                <p className="text-zinc-300 text-xs leading-relaxed">
                  {validatedData.addon.description}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2 text-zinc-300 font-mono text-[11px] pt-2 border-t border-emerald-500/20">
                <div className="flex items-center gap-1.5 truncate">
                  <span className="text-zinc-500">Quality:</span>
                  <span className="text-emerald-300 font-semibold truncate">
                    {validatedData.addon.maxQualityLabel}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 truncate">
                  <span className="text-zinc-500">Formats:</span>
                  <span className="text-zinc-200 truncate">
                    {validatedData.addon.supportedFormats.join(', ') || 'Auto'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-500">Downloads:</span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    {validatedData.addon.allowDownloads ? (
                      <>
                        <Download className="w-3 h-3 text-emerald-400" /> Permitted
                      </>
                    ) : (
                      'Stream only'
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-500">Auth:</span>
                  <span>{validatedData.addon.requiresAuth ? 'Required' : 'Public'}</span>
                </div>
              </div>
            </div>
          )}

          {/* Modal Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isConnecting || isSaving}
              className="rounded-xl border border-white/15 px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/10 active:scale-95 disabled:opacity-40 transition-all"
            >
              Cancel
            </button>

            {/* Clear "Connect" button that validates */}
            <button
              type="button"
              onClick={handleConnectAndValidate}
              disabled={isConnecting || !addonUrl.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/20 active:scale-95 disabled:opacity-40 transition-all shadow-sm"
            >
              {isConnecting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Connecting...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Connect
                </>
              )}
            </button>

            {/* Save Button (active after successful connection and validation) */}
            {validatedData && (
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold px-4 py-2 text-xs active:scale-95 disabled:opacity-40 transition-all shadow-md"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    Save &amp; Enable Source
                  </>
                )}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
