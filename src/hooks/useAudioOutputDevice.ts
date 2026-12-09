import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  androidAudioBridge,
  type AudioRouteType,
  type NativeAudioRoute,
} from '../lib/androidAudioBridge';
import { audioEngine } from '../lib/audioEngine';

export type { AudioRouteType, NativeAudioRoute };

export interface AudioOutputRoute {
  id: string;
  name: string;
  subtitle: string;
  routeType: AudioRouteType;
  isActive: boolean;
  isCast?: boolean;
  isLocal?: boolean;
  sampleRates?: number[];
}

export interface CastPromptResult {
  ok: boolean;
  reason?: string;
}

export interface AudioOutputDeviceState {
  /** Genuine detected external/active output device label when exposed by browser/bridge, or null when masked/unavailable. */
  deviceName: string | null;
  /** Active output classification used for dynamic audio route icons. */
  activeRouteType: AudioRouteType;
  /** Honest device label for the local speaker/device card (e.g. "This Phone" / "This Device"). */
  localDeviceLabel: string;
  /** Detected available audio output routes (always includes local device row cleanly; adds real external routes when exposed). */
  routes: AudioOutputRoute[];
  /** Whether Chrome/Edge/WebView `selectAudioOutput()` system picker is available. */
  canSelectOutput: boolean;
  /** Whether an external sink (`setSinkId` or native route switcher) can switch routes directly. */
  canSwitchRoutes: boolean;
  /** Remote Playback / Google Cast availability & active state. */
  isCastAvailable: boolean;
  isCastActive: boolean;
  castDeviceName: string | null;
  engineSampleRateHz: number;
  selectOutput: () => Promise<void>;
  selectRoute: (routeId: string) => Promise<boolean>;
  promptCast: () => Promise<CastPromptResult>;
  refreshRoutes: () => Promise<void>;
}

interface RemotePlaybackLike extends EventTarget {
  state?: 'connecting' | 'connected' | 'disconnected';
  watchAvailability?: (callback: (available: boolean) => void) => Promise<number>;
  cancelWatchAvailability?: (id?: number) => Promise<void>;
  prompt?: () => Promise<void>;
}

function cleanDeviceLabel(raw: string): string {
  return raw
    .replace(/^(Default|Communications)\s*-\s*/i, '')
    .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '')
    .trim();
}

export function getLocalDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'This Device';
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPod|Mobile/i.test(ua)) return 'This Phone';
  if (/iPad|Tablet/i.test(ua)) return 'This Tablet';
  return 'This Device';
}

export function classifyAudioRoute(
  rawLabel: string,
  hintType?: AudioRouteType
): AudioRouteType {
  const s = rawLabel.toLowerCase();
  if (!s) return hintType || 'phone-speaker';

  if (
    /\b(chromecast|google\s*cast|cast|nest\s*audio|nest\s*mini|home\s*mini|airplay|sonos|bravia|chromebook\s*tv|smart\s*tv)\b/.test(
      s
    )
  ) {
    return 'cast';
  }

  if (
    /\b(buds|airpods|earbuds?|pods|tws|galaxy\s*buds|nord\s*buds|pixel\s*buds|freebuds|nothing\s*ear|oppo\s*enco|realme\s*buds|redmi\s*buds|jabra\s*elite)\b/.test(
      s
    )
  ) {
    return 'bluetooth-earbuds';
  }

  if (/\b(neckband|rockerz|bullets|beats\s*flex|tone|collar)\b/.test(s)) {
    return 'neckband';
  }

  if (
    /\b(wired|3\.5\s*mm|aux|line\s*out|usb\s*(audio|dac|headset)|dongle|jack|realtek|analog\s*output|internal\s*headphone)\b/.test(
      s
    )
  ) {
    return 'wired-headphones';
  }

  if (
    /\b(headphones?|over[-\s]?ear|on[-\s]?ear|wh-\d+|qc\d*|quietcomfort|momentum|xm[3456]|airpods\s*max|studio3?|crusher|sennheiser|bose|audiophile|headset)\b/.test(
      s
    )
  ) {
    return 'bluetooth-headphones';
  }

  if (
    /\b(bluetooth|a2dp|speaker|soundbar|jbl|marshall|boom|flip\s*\d|charge\s*\d|b&o|echo\s*dot|homepod|bt\b)\b/.test(
      s
    )
  ) {
    if (s.includes('built-in') || s.includes('internal') || s.includes('phone speaker')) {
      return 'phone-speaker';
    }
    return 'external-speaker';
  }

  if (
    /\b(phone|speaker|built[-\s]?in|internal|system\s*default|communications|macbook|imac|laptop|device)\b/.test(
      s
    )
  ) {
    return 'phone-speaker';
  }

  return hintType || 'phone-speaker';
}

function isGenericSystemName(label: string): boolean {
  const lower = label.trim().toLowerCase();
  return (
    !lower ||
    lower === 'default' ||
    lower === 'communications' ||
    lower === 'default - default' ||
    lower === 'system default'
  );
}

/**
 * Real-time audio route detection across Web MediaDevices, Remote Playback/Cast,
 * Chromium `selectAudioOutput()` / `setSinkId()`, and Capacitor/Android Media3 bridges.
 * Never fabricates hardware device names when masked by the browser.
 */
export function useAudioOutputDevice(): AudioOutputDeviceState {
  const [detectedDeviceName, setDetectedDeviceName] = useState<string | null>(null);
  const [detectedRouteType, setDetectedRouteType] = useState<AudioRouteType>('phone-speaker');
  const [rawRoutes, setRawRoutes] = useState<AudioOutputRoute[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState<string>('default');
  const [isCastAvailable, setIsCastAvailable] = useState(false);
  const [isCastActive, setIsCastActive] = useState(false);
  const [castDeviceName, setCastDeviceName] = useState<string | null>(null);

  const localDeviceLabel = useMemo(() => getLocalDeviceLabel(), []);

  const canSelectOutput =
    typeof navigator !== 'undefined' &&
    Boolean(
      navigator.mediaDevices &&
        'selectAudioOutput' in navigator.mediaDevices &&
        typeof (navigator.mediaDevices as unknown as { selectAudioOutput?: () => Promise<MediaDeviceInfo> })
          .selectAudioOutput === 'function'
    );

  const canSwitchRoutes = useMemo(() => {
    if (androidAudioBridge.isNativeAndroidMedia3Available()) return true;
    if (typeof HTMLAudioElement !== 'undefined') {
      return 'setSinkId' in HTMLAudioElement.prototype;
    }
    return false;
  }, []);

  const refreshRoutes = useCallback(async () => {
    try {
      // 1. Native Android / Capacitor route bridge (returns real hardware & Bluetooth names)
      const nativeInfo = await androidAudioBridge.getAudioOutputRoutes();
      if (nativeInfo && nativeInfo.routes.length > 0) {
        const mapped: AudioOutputRoute[] = nativeInfo.routes.map((r) => ({
          id: r.id,
          name: r.name,
          subtitle:
            r.subtitle ||
            (r.isActive ? 'Playing here' : r.routeType === 'phone-speaker' ? 'Built-in speaker' : 'Connected'),
          routeType: r.routeType || classifyAudioRoute(r.name),
          isActive: r.isActive,
          isCast: r.isCast || r.routeType === 'cast',
          isLocal: r.routeType === 'phone-speaker',
          sampleRates: r.sampleRates,
        }));
        const active = mapped.find((r) => r.isActive) || mapped[0];
        setRawRoutes(mapped);
        setDetectedDeviceName(active?.isLocal ? null : active?.name || nativeInfo.activeDeviceName || null);
        setDetectedRouteType(active?.routeType || nativeInfo.activeRouteType || 'phone-speaker');
        setSelectedSinkId(active?.id || 'default');
        return;
      }

      const syncBridgeLabel = window.WaveChordAudio?.getOutputDeviceName?.();
      if (syncBridgeLabel && syncBridgeLabel.trim()) {
        const cleaned = cleanDeviceLabel(syncBridgeLabel);
        const rType = classifyAudioRoute(cleaned);
        const list: AudioOutputRoute[] =
          rType === 'phone-speaker'
            ? [
                {
                  id: 'default',
                  name: cleaned,
                  subtitle: 'Playing here',
                  routeType: 'phone-speaker',
                  isActive: true,
                  isLocal: true,
                },
              ]
            : [
                {
                  id: 'local-speaker',
                  name: localDeviceLabel,
                  subtitle: 'Built-in speaker',
                  routeType: 'phone-speaker',
                  isActive: false,
                  isLocal: true,
                },
                {
                  id: 'active-bridge-device',
                  name: cleaned,
                  subtitle: 'Playing here',
                  routeType: rType,
                  isActive: true,
                },
              ];
        setRawRoutes(list);
        setDetectedDeviceName(rType === 'phone-speaker' ? null : cleaned);
        setDetectedRouteType(rType);
        return;
      }

      // 2. Web MediaDevices API
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
        setRawRoutes([
          {
            id: 'default',
            name: localDeviceLabel,
            subtitle: 'Playing here',
            routeType: 'phone-speaker',
            isActive: true,
            isLocal: true,
          },
        ]);
        setDetectedDeviceName(null);
        setDetectedRouteType('phone-speaker');
        return;
      }

      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices.filter((d) => d.kind === 'audiooutput');
      const currentAudioSink =
        ((audioEngine.getAudioElement() as HTMLAudioElement & { sinkId?: string }).sinkId || '') ||
        selectedSinkId ||
        'default';

      const labeledNonDefault = outputs.filter(
        (d) =>
          d.deviceId !== 'default' &&
          d.deviceId !== 'communications' &&
          !isGenericSystemName(d.label)
      );

      // Find what the OS/browser default actually points to
      const defaultEntry = outputs.find((d) => d.deviceId === 'default');
      const defaultCleaned = defaultEntry ? cleanDeviceLabel(defaultEntry.label) : '';

      if (labeledNonDefault.length > 0) {
        const mapped: AudioOutputRoute[] = [];
        const seenNames = new Set<string>();

        for (const dev of labeledNonDefault) {
          const cleaned = cleanDeviceLabel(dev.label);
          if (!cleaned || seenNames.has(cleaned.toLowerCase())) continue;
          seenNames.add(cleaned.toLowerCase());

          const rType = classifyAudioRoute(cleaned);
          const isLocal = rType === 'phone-speaker';
          const matchesExplicitSink = currentAudioSink !== 'default' && currentAudioSink === dev.deviceId;
          const matchesDefault =
            currentAudioSink === 'default' &&
            Boolean(defaultCleaned) &&
            cleaned.toLowerCase() === defaultCleaned.toLowerCase();
          const isActive = matchesExplicitSink || matchesDefault;

          mapped.push({
            id: dev.deviceId,
            name: cleaned,
            subtitle: isActive ? 'Playing here' : isLocal ? 'Built-in speaker' : 'Connected',
            routeType: rType,
            isActive,
            isLocal,
          });
        }

        if (mapped.length > 0) {
          if (!mapped.some((r) => r.isActive)) {
            // If default didn't match an individual entry by name, fall back cleanly to first local or first route
            const idx = mapped.findIndex((r) => r.isLocal);
            const activeIdx = idx >= 0 ? idx : 0;
            mapped[activeIdx] = { ...mapped[activeIdx], isActive: true, subtitle: 'Playing here' };
          }
          const activeRoute = mapped.find((r) => r.isActive) || mapped[0];
          setRawRoutes(mapped);
          setDetectedDeviceName(activeRoute.name);
          setDetectedRouteType(activeRoute.routeType);
          return;
        }
      }

      // Labels masked by browser privacy rules or single generic default output
      const defaultLabel = !isGenericSystemName(defaultCleaned) ? defaultCleaned : null;
      const fallbackType = defaultLabel ? classifyAudioRoute(defaultLabel) : 'phone-speaker';
      setRawRoutes([
        {
          id: 'default',
          name: defaultLabel || localDeviceLabel,
          subtitle: 'Playing here',
          routeType: fallbackType,
          isActive: true,
          isLocal: fallbackType === 'phone-speaker',
        },
      ]);
      setDetectedDeviceName(defaultLabel);
      setDetectedRouteType(fallbackType);
    } catch {
      setRawRoutes([
        {
          id: 'default',
          name: localDeviceLabel,
          subtitle: 'Playing here',
          routeType: 'phone-speaker',
          isActive: true,
          isLocal: true,
        },
      ]);
    }
  }, [localDeviceLabel, selectedSinkId]);

  // Listen for OS/browser hardware changes, native route changes, focus changes, and Remote Playback Cast state
  useEffect(() => {
    refreshRoutes();
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    md?.addEventListener?.('devicechange', refreshRoutes);

    const unsubscribeNative = androidAudioBridge.subscribeAudioRouteChanges(() => {
      refreshRoutes();
    });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshRoutes();
      }
    };
    window.addEventListener('focus', refreshRoutes);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    // Monitor HTMLAudioElement.remote (W3C Remote Playback / Chrome Cast)
    const audioEl = audioEngine.getAudioElement() as HTMLAudioElement & {
      remote?: RemotePlaybackLike;
    };
    const remote = audioEl?.remote;
    let watchId: number | undefined;
    const syncRemoteState = () => {
      if (!remote) return;
      const active = remote.state === 'connected' || remote.state === 'connecting';
      setIsCastActive(active);
      if (active) {
        setCastDeviceName((prev) => prev || 'Cast device');
      } else {
        setCastDeviceName(null);
      }
    };

    if (remote) {
      syncRemoteState();
      remote.addEventListener?.('connect', syncRemoteState);
      remote.addEventListener?.('connecting', syncRemoteState);
      remote.addEventListener?.('disconnect', syncRemoteState);
      if (typeof remote.watchAvailability === 'function') {
        remote
          .watchAvailability((avail) => {
            setIsCastAvailable(avail);
          })
          .then((id) => {
            watchId = id;
          })
          .catch(() => {
            // Many browsers allow prompt() even if watchAvailability isn't exposed
            setIsCastAvailable(typeof remote.prompt === 'function');
          });
      } else if (typeof remote.prompt === 'function') {
        setIsCastAvailable(true);
      }
    }

    return () => {
      md?.removeEventListener?.('devicechange', refreshRoutes);
      unsubscribeNative();
      window.removeEventListener('focus', refreshRoutes);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      if (remote) {
        remote.removeEventListener?.('connect', syncRemoteState);
        remote.removeEventListener?.('connecting', syncRemoteState);
        remote.removeEventListener?.('disconnect', syncRemoteState);
        if (watchId !== undefined) {
          remote.cancelWatchAvailability?.(watchId).catch(() => {});
        }
      }
    };
  }, [refreshRoutes]);

  const selectRoute = useCallback(
    async (routeId: string): Promise<boolean> => {
      // If native bridge handles routes
      if (androidAudioBridge.isNativeAndroidMedia3Available() || window.WaveChordAudio?.selectAudioOutputRoute) {
        const ok = await androidAudioBridge.selectAudioOutputRoute(routeId);
        if (ok) {
          setSelectedSinkId(routeId);
          await refreshRoutes();
          return true;
        }
      }

      // Web `HTMLAudioElement.setSinkId`
      const sinkApplied = await audioEngine.setSinkId(routeId);
      if (sinkApplied) {
        setSelectedSinkId(routeId);
        await refreshRoutes();
        return true;
      }

      if (canSelectOutput) {
        await refreshRoutes();
      }
      return false;
    },
    [canSelectOutput, refreshRoutes]
  );

  const selectOutput = useCallback(async () => {
    if (!canSelectOutput || !navigator.mediaDevices) return;
    try {
      const fn = (
        navigator.mediaDevices as unknown as {
          selectAudioOutput: () => Promise<MediaDeviceInfo>;
        }
      ).selectAudioOutput;
      const chosen = await fn.call(navigator.mediaDevices);
      if (chosen?.deviceId) {
        await audioEngine.setSinkId(chosen.deviceId);
        setSelectedSinkId(chosen.deviceId);
      }
      if (chosen?.label) {
        const cleaned = cleanDeviceLabel(chosen.label);
        if (cleaned) {
          setDetectedDeviceName(cleaned);
          setDetectedRouteType(classifyAudioRoute(cleaned));
        }
      }
      await refreshRoutes();
    } catch {
      // User dismissed output selector or browser declined
    }
  }, [canSelectOutput, refreshRoutes]);

  const promptCast = useCallback(async (): Promise<CastPromptResult> => {
    // 1. Native Android/Capacitor Cast picker when packaged as APK
    const nativeCast = await androidAudioBridge.promptCastPicker();
    if (nativeCast) {
      setIsCastActive(nativeCast.connected);
      setCastDeviceName(nativeCast.deviceName || null);
      await refreshRoutes();
      return { ok: true };
    }

    // 2. Browser W3C Remote Playback API (`audioElement.remote.prompt()`)
    const audioEl = audioEngine.getAudioElement() as HTMLAudioElement & {
      remote?: RemotePlaybackLike;
    };
    if (audioEl?.remote && typeof audioEl.remote.prompt === 'function') {
      try {
        await audioEl.remote.prompt();
        const active = audioEl.remote.state === 'connected' || audioEl.remote.state === 'connecting';
        setIsCastActive(active);
        if (active) setCastDeviceName('Cast device');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('cancel')) {
          return { ok: false, reason: 'cancelled' };
        }
        return {
          ok: false,
          reason: 'No Cast receivers found on your current Wi-Fi network, or casting is restricted in this preview.',
        };
      }
    }

    return {
      ok: false,
      reason: 'Google Cast is available in Android builds and Cast-enabled Chrome browsers.',
    };
  }, [refreshRoutes]);

  // If Cast is active, update active states cleanly so Cast reflects accurately everywhere
  const routes = useMemo(() => {
    const base =
      rawRoutes.length > 0
        ? rawRoutes
        : [
            {
              id: 'default',
              name: localDeviceLabel,
              subtitle: 'Playing here',
              routeType: 'phone-speaker' as AudioRouteType,
              isActive: true,
              isLocal: true,
            },
          ];
    if (!isCastActive) return base;
    return base.map((r) => ({
      ...r,
      isActive: false,
      subtitle: r.isLocal ? 'Built-in speaker' : 'Connected',
    }));
  }, [rawRoutes, localDeviceLabel, isCastActive]);

  const activeRouteType: AudioRouteType = isCastActive ? 'cast' : detectedRouteType;
  const deviceName = isCastActive ? castDeviceName || 'Cast' : detectedDeviceName;

  return {
    deviceName,
    activeRouteType,
    localDeviceLabel,
    routes,
    canSelectOutput,
    canSwitchRoutes,
    isCastAvailable,
    isCastActive,
    castDeviceName,
    engineSampleRateHz: audioEngine.getSampleRateHz(),
    selectOutput,
    selectRoute,
    promptCast,
    refreshRoutes,
  };
}
