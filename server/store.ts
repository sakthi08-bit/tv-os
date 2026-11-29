import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

export const DATA_DIR = process.env.NOVATV_DATA_DIR
  ? path.resolve(process.env.NOVATV_DATA_DIR)
  : fs.existsSync('/var/lib/novatv')
    ? '/var/lib/novatv'
    : path.join(PROJECT_ROOT, 'data');

export const STATE_FILE = path.join(DATA_DIR, 'novatv-state.json');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
export const MEDIA_DIR = fs.existsSync('/var/lib/novatv/media')
  ? '/var/lib/novatv/media'
  : path.join(DATA_DIR, 'media');

export interface TvApp {
  id: string;
  name: string;
  category: 'streaming' | 'media' | 'utility' | 'custom';
  kind: 'external' | 'internal' | 'web';
  url?: string;
  internalRoute?: string;
  iconKey: string;
  accent: string;
  description: string;
  drmNote?: string;
  drmSupported: boolean;
  favorite: boolean;
  installed: boolean;
  version: string;
  order: number;
  lastOpenedAt?: number;
}

export interface TvProfile {
  id: string;
  name: string;
  color: string;
  kidsMode: boolean;
}

export interface TvNotification {
  id: string;
  title: string;
  message: string;
  level: 'info' | 'warning' | 'success';
  createdAt: number;
  read: boolean;
}

export interface PairedRemote {
  id: string;
  name: string;
  tokenHash: string;
  pairedAt: number;
  lastSeenAt: number;
}

export interface PlaybackProgress {
  filePath: string;
  positionSec: number;
  durationSec: number;
  updatedAt: number;
}

export interface NovaTvState {
  version: string;
  firstBootCompleted: boolean;
  language: string;
  timezone: string;
  theme: 'dark' | 'light';
  accentColor: string;
  wallpaper: string;
  resolution: string;
  refreshRate: string;
  scaling: number;
  sleepTimerMinutes: number;
  screensaverMinutes: number;
  lowMemoryMode: boolean;
  ultraPerformanceMode: boolean;
  sshEnabled: boolean;
  weatherCity: string;
  activeProfileId: string;
  profiles: TvProfile[];
  apps: TvApp[];
  notifications: TvNotification[];
  pairedRemotes: PairedRemote[];
  playbackHistory: Record<string, PlaybackProgress>;
  adminAuth: {
    passwordHash: string | null;
    salt: string | null;
    claimedAt: number | null;
  };
}

export const DEFAULT_APPS: TvApp[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'streaming',
    kind: 'external',
    url: 'https://www.youtube.com/tv',
    iconKey: 'youtube',
    accent: '#ef4444',
    description: 'Watch online videos, live streams, and channels.',
    drmSupported: true,
    favorite: true,
    installed: true,
    version: '1.0.0',
    order: 1,
  },
  {
    id: 'jellyfin',
    name: 'Jellyfin',
    category: 'media',
    kind: 'web',
    url: 'http://localhost:8096',
    iconKey: 'jellyfin',
    accent: '#6366f1',
    description: 'Stream movies, series, and music from your local Jellyfin server.',
    drmSupported: true,
    favorite: true,
    installed: true,
    version: '1.0.0',
    order: 2,
  },
  {
    id: 'plex',
    name: 'Plex',
    category: 'media',
    kind: 'external',
    url: 'https://app.plex.tv/desktop',
    iconKey: 'plex',
    accent: '#f59e0b',
    description: 'Connect to your Plex Media Server on the local network or web.',
    drmSupported: true,
    favorite: true,
    installed: true,
    version: '1.0.0',
    order: 3,
  },
  {
    id: 'video-player',
    name: 'Video Player',
    category: 'media',
    kind: 'internal',
    internalRoute: 'media-video',
    iconKey: 'video',
    accent: '#3b82f6',
    description: 'Native MPV & hardware-accelerated USB/local movie player with subtitles.',
    drmSupported: true,
    favorite: true,
    installed: true,
    version: '1.0.0',
    order: 4,
  },
  {
    id: 'music-player',
    name: 'Music Player',
    category: 'media',
    kind: 'internal',
    internalRoute: 'media-music',
    iconKey: 'music',
    accent: '#10b981',
    description: 'Play local and USB audio libraries with queue and background control.',
    drmSupported: true,
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 5,
  },
  {
    id: 'photo-gallery',
    name: 'Photo Gallery',
    category: 'media',
    kind: 'internal',
    internalRoute: 'media-photos',
    iconKey: 'photos',
    accent: '#06b6d4',
    description: 'Browse photos from microSD and USB drives with automatic slideshows.',
    drmSupported: true,
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 6,
  },
  {
    id: 'file-manager',
    name: 'File Manager',
    category: 'utility',
    kind: 'internal',
    internalRoute: 'files',
    iconKey: 'folder',
    accent: '#64748b',
    description: 'Explore mounted USB storage drives and local media directories.',
    drmSupported: true,
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 7,
  },
  {
    id: 'web-browser',
    name: 'Web Browser',
    category: 'utility',
    kind: 'internal',
    internalRoute: 'browser',
    iconKey: 'globe',
    accent: '#0ea5e9',
    description: 'Lightweight Chromium kiosk tab with on-screen TV keyboard.',
    drmSupported: true,
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 8,
  },
  {
    id: 'weather',
    name: 'Weather',
    category: 'utility',
    kind: 'internal',
    internalRoute: 'weather',
    iconKey: 'cloud',
    accent: '#38bdf8',
    description: 'Live local forecast powered by Open-Meteo.',
    drmSupported: true,
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 9,
  },
  {
    id: 'netflix',
    name: 'Netflix',
    category: 'streaming',
    kind: 'external',
    url: 'https://www.netflix.com',
    iconKey: 'netflix',
    accent: '#dc2626',
    description: 'Official Netflix web shortcut.',
    drmSupported: false,
    drmNote: 'Widevine EME CDM is not bundled in open-source ARM Chromium builds; playback requires an official Widevine-licensed binary.',
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 10,
  },
  {
    id: 'prime-video',
    name: 'Amazon Prime Video',
    category: 'streaming',
    kind: 'external',
    url: 'https://www.primevideo.com',
    iconKey: 'prime',
    accent: '#2563eb',
    description: 'Official Amazon Prime Video web shortcut.',
    drmSupported: false,
    drmNote: 'Requires Widevine L3/L1 CDM support; standard ARM Chromium without Widevine cannot decrypt protected streams.',
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 11,
  },
  {
    id: 'jiohotstar',
    name: 'JioHotstar',
    category: 'streaming',
    kind: 'external',
    url: 'https://www.hotstar.com',
    iconKey: 'hotstar',
    accent: '#1d4ed8',
    description: 'Official JioHotstar web shortcut.',
    drmSupported: false,
    drmNote: 'Protected streams require Widevine CDM, which is unsupported out-of-the-box on Pi Zero 2 W open Chromium.',
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 12,
  },
  {
    id: 'spotify',
    name: 'Spotify',
    category: 'streaming',
    kind: 'external',
    url: 'https://open.spotify.com',
    iconKey: 'spotify',
    accent: '#16a34a',
    description: 'Official Spotify Web Player shortcut.',
    drmSupported: false,
    drmNote: 'Spotify Web Player requires Widevine CDM for encrypted audio playback; alternatively use librespot/Spotify Connect.',
    favorite: false,
    installed: true,
    version: '1.0.0',
    order: 13,
  },
  {
    id: 'app-store',
    name: 'Application Store',
    category: 'utility',
    kind: 'internal',
    internalRoute: 'store',
    iconKey: 'store',
    accent: '#8b5cf6',
    description: 'Install, customize, update, and reorder web applications.',
    drmSupported: true,
    favorite: true,
    installed: true,
    version: '1.0.0',
    order: 14,
  },
  {
    id: 'system-settings',
    name: 'System Settings',
    category: 'utility',
    kind: 'internal',
    internalRoute: 'settings',
    iconKey: 'settings',
    accent: '#94a3b8',
    description: 'Wi-Fi, Bluetooth, HDMI display, audio, storage, updates, and power.',
    drmSupported: true,
    favorite: true,
    installed: true,
    version: '1.0.0',
    order: 15,
  },
];

export const STORE_CATALOG: Omit<TvApp, 'favorite' | 'installed' | 'order'>[] = [
  {
    id: 'twitch',
    name: 'Twitch',
    category: 'streaming',
    kind: 'external',
    url: 'https://www.twitch.tv',
    iconKey: 'tv',
    accent: '#9333ea',
    description: 'Live gaming and creator streams.',
    drmSupported: true,
    version: '1.0.0',
  },
  {
    id: 'pluto-tv',
    name: 'Pluto TV',
    category: 'streaming',
    kind: 'external',
    url: 'https://pluto.tv',
    iconKey: 'tv',
    accent: '#eab308',
    description: 'Free ad-supported live channels and on-demand films.',
    drmSupported: true,
    version: '1.0.0',
  },
  {
    id: 'internet-archive',
    name: 'Internet Archive TV',
    category: 'media',
    kind: 'external',
    url: 'https://archive.org/details/movies',
    iconKey: 'archive',
    accent: '#0284c7',
    description: 'Public domain films, documentaries, and historical broadcasts.',
    drmSupported: true,
    version: '1.0.0',
  },
  {
    id: 'kodi-web',
    name: 'Kodi Chorus2',
    category: 'media',
    kind: 'web',
    url: 'http://localhost:8080',
    iconKey: 'play',
    accent: '#0ea5e9',
    description: 'Control a local Kodi media instance over the network.',
    drmSupported: true,
    version: '1.0.0',
  },
  {
    id: 'home-assistant',
    name: 'Home Assistant',
    category: 'utility',
    kind: 'web',
    url: 'http://homeassistant.local:8123',
    iconKey: 'home',
    accent: '#38bdf8',
    description: 'Smart home dashboard on your living room television.',
    drmSupported: true,
    version: '1.0.0',
  },
  {
    id: 'radio-garden',
    name: 'Radio Garden',
    category: 'streaming',
    kind: 'external',
    url: 'https://radio.garden',
    iconKey: 'music',
    accent: '#10b981',
    description: 'Live global radio stations.',
    drmSupported: true,
    version: '1.0.0',
  },
];

export function createDefaultState(): NovaTvState {
  return {
    version: '1.1.0',
    firstBootCompleted: false,
    language: 'en-US',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    theme: 'dark',
    accentColor: '#3b82f6',
    wallpaper: '/src/assets/images/novatv_wallpaper_aurora_1795942572077.webp',
    resolution: '1280x720',
    refreshRate: '60.00',
    scaling: 100,
    sleepTimerMinutes: 0,
    screensaverMinutes: 10,
    lowMemoryMode: true,
    ultraPerformanceMode: true,
    sshEnabled: false,
    weatherCity: 'London',
    activeProfileId: 'primary',
    profiles: [
      {id: 'primary', name: 'Living Room', color: '#3b82f6', kidsMode: false},
      {id: 'family', name: 'Family', color: '#10b981', kidsMode: true},
    ],
    apps: DEFAULT_APPS.map((app) => ({...app})),
    notifications: [
      {
        id: 'welcome-1',
        title: 'NovaTV OS Ready',
        message: 'Optimized for Raspberry Pi Zero 2 W (512 MB RAM, ZRAM enabled).',
        level: 'info',
        createdAt: Date.now(),
        read: false,
      },
    ],
    pairedRemotes: [],
    playbackHistory: {},
    adminAuth: {
      passwordHash: null,
      salt: null,
      claimedAt: null,
    },
  };
}

function ensureDirectories() {
  fs.mkdirSync(DATA_DIR, {recursive: true});
  fs.mkdirSync(BACKUP_DIR, {recursive: true});
  fs.mkdirSync(MEDIA_DIR, {recursive: true});
}

export function loadState(): NovaTvState {
  ensureDirectories();
  if (!fs.existsSync(STATE_FILE)) {
    const initial = createDefaultState();
    saveState(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<NovaTvState>;
    const defaults = createDefaultState();
    const rawWp = typeof parsed.wallpaper === 'string' ? parsed.wallpaper : defaults.wallpaper;
    const migratedWp = rawWp.endsWith('.jpg') && rawWp.startsWith('/src/assets/images/novatv_')
      ? rawWp.replace(/\.jpg$/i, '.webp')
      : rawWp;
    return {
      ...defaults,
      ...parsed,
      wallpaper: migratedWp,
      ultraPerformanceMode: typeof parsed.ultraPerformanceMode === 'boolean' ? parsed.ultraPerformanceMode : true,
      apps: Array.isArray(parsed.apps) && parsed.apps.length > 0 ? parsed.apps : defaults.apps,
      profiles: Array.isArray(parsed.profiles) && parsed.profiles.length > 0 ? parsed.profiles : defaults.profiles,
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : defaults.notifications,
      pairedRemotes: Array.isArray(parsed.pairedRemotes) ? parsed.pairedRemotes : [],
      playbackHistory: parsed.playbackHistory ?? {},
      adminAuth: parsed.adminAuth ?? defaults.adminAuth,
    };
  } catch {
    const fallback = createDefaultState();
    saveState(fallback);
    return fallback;
  }
}

export function saveState(state: NovaTvState): void {
  ensureDirectories();
  const tmpFile = `${STATE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), {encoding: 'utf8', mode: 0o600});
  fs.renameSync(tmpFile, STATE_FILE);
}

export function hashPassword(passcode: string, salt?: string): {hash: string; salt: string} {
  const effectiveSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, effectiveSalt, 64).toString('hex');
  return {hash: derived, salt: effectiveSalt};
}

export function verifyPassword(passcode: string, expectedHash: string, salt: string): boolean {
  const {hash} = hashPassword(passcode, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
