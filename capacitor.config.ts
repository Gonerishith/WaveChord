/**
 * Capacitor Configuration for WaveChord Android APK Packaging.
 * Preserves the React + Vite frontend while enabling native Android Media3/ExoPlayer
 * background audio playback, lock-screen controls, and Bluetooth media session integration.
 */
export interface WaveChordCapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime: boolean;
  server?: {
    androidScheme?: 'https' | 'http';
    cleartext?: boolean;
    allowNavigation?: string[];
  };
  android?: {
    buildOptions?: {
      keystorePath?: string;
      keystoreAlias?: string;
    };
    allowMixedContent?: boolean;
    captureInput?: boolean;
    webContentsDebuggingEnabled?: boolean;
    backgroundColor?: string;
  };
  plugins?: Record<string, Record<string, unknown>>;
}

const config: WaveChordCapacitorConfig = {
  appId: 'com.wavechord.app',
  appName: 'WaveChord',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: [
      '*.youtube.com',
      '*.googlevideo.com',
      '*.saavncdn.com',
      '*.audius.co',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#050507',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    WaveChordMedia3: {
      foregroundServiceEnabled: true,
      handleAudioBecomingNoisy: true,
      audioFocusAutomatic: true,
      wakeModeNetwork: true,
      notificationChannelId: 'wavechord_playback_channel',
    },
  },
};

export default config;
