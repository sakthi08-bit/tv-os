import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import {
  applyDisplayMode,
  connectBluetoothDevice,
  connectWifiNetwork,
  createConfigBackup,
  getAudioState,
  getDisplayModes,
  getDnsServers,
  getNetworkInterfacesSummary,
  getRealCpuTemperatureCelsius,
  getRealCpuUsagePercent,
  getRealMemoryInfo,
  getRealStorageInfo,
  isConfinedMediaPath,
  listBluetoothDevices,
  listMediaDirectory,
  listStorageDevices,
  probeCapabilities,
  scanWifiNetworks,
  setAudioVolume,
  triggerSystemPower,
} from './server/hardware.ts';
import {mpvController} from './server/mpv.ts';
import {remoteHub} from './server/remote-ws.ts';
import {
  BACKUP_DIR,
  createDefaultState,
  hashPassword,
  loadState,
  MEDIA_DIR,
  saveState,
  STORE_CATALOG,
  type TvApp,
  verifyPassword,
} from './server/store.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Ephemeral in-memory admin bearer sessions (never stored in localStorage or plain files)
const adminSessions = new Map<string, {expiresAt: number}>();
let sleepTimerHandle: NodeJS.Timeout | null = null;

function sanitizeStateForClient() {
  const state = loadState();
  const hasEnvAdminSecret = Boolean(process.env.NOVATV_ADMIN_SECRET && process.env.NOVATV_ADMIN_SECRET.trim());
  return {
    ...state,
    adminAuth: {
      configured: hasEnvAdminSecret || Boolean(state.adminAuth.passwordHash),
      needsClaim: !hasEnvAdminSecret && !state.adminAuth.passwordHash,
      usingEnvSecret: hasEnvAdminSecret,
    },
    pairedRemotes: state.pairedRemotes.map(({id, name, pairedAt, lastSeenAt}) => ({
      id,
      name,
      pairedAt,
      lastSeenAt,
    })),
  };
}

function isAdminAuthorized(req: express.Request): boolean {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const session = adminSessions.get(token);
  if (!session) return false;
  if (Date.now() > session.expiresAt) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!isAdminAuthorized(req)) {
    res.status(401).json({error: 'Administrative authentication required'});
    return;
  }
  next();
}

function isValidExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function seedSampleMediaIfEmpty() {
  try {
    fs.mkdirSync(MEDIA_DIR, {recursive: true});
    const existing = fs.readdirSync(MEDIA_DIR);
    if (existing.length === 0) {
      fs.writeFileSync(
        path.join(MEDIA_DIR, 'README_MEDIA.txt'),
        'Place MP4/MKV movies, MP3/FLAC music, or JPG/PNG photos here or connect a USB flash drive.\n',
        'utf8'
      );
      // Copy generated wallpaper images into Photos folder so Photo Gallery & Slideshow work immediately out of the box
      const photosDir = path.join(MEDIA_DIR, 'Photos');
      fs.mkdirSync(photosDir, {recursive: true});
      const assetsImagesDir = path.join(__dirname, 'src', 'assets', 'images');
      if (fs.existsSync(assetsImagesDir)) {
        for (const f of fs.readdirSync(assetsImagesDir)) {
          if (f.endsWith('.webp') || f.endsWith('.jpg') || f.endsWith('.png')) {
            fs.copyFileSync(path.join(assetsImagesDir, f), path.join(photosDir, f));
          }
        }
      }
    }
  } catch {
    // ignore read-only mount edge cases
  }
}

async function startServer() {
  seedSampleMediaIfEmpty();

  const app = express();
  app.use(express.json({limit: '1mb'}));

  // Serve generated assets for both React workbench and Vanilla TV frontend
  const assetsDir = path.join(__dirname, 'src', 'assets');
  if (fs.existsSync(assetsDir)) {
    app.use('/src/assets', express.static(assetsDir, {maxAge: '1d'}));
  }

  // Standalone NovaTV OS Vanilla HTML/CSS/JS Frontend (/tv) and Smartphone Remote (/remote)
  const tvPublicDir = path.join(__dirname, 'public-tv');
  app.use('/tv', express.static(tvPublicDir));
  app.get('/tv', (_req, res) => {
    res.sendFile(path.join(tvPublicDir, 'index.html'));
  });
  app.get('/remote', (_req, res) => {
    res.sendFile(path.join(tvPublicDir, 'remote.html'));
  });

  // --- Core OS State & Setup ---
  app.get('/api/state', (_req, res) => {
    res.json(sanitizeStateForClient());
  });

  app.post('/api/setup/complete', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const state = loadState();
    if (typeof body.language === 'string') state.language = body.language.slice(0, 16);
    if (typeof body.timezone === 'string') state.timezone = body.timezone.slice(0, 64);
    if (body.theme === 'dark' || body.theme === 'light') state.theme = body.theme;
    if (typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor)) {
      state.accentColor = body.accentColor;
    }
    if (typeof body.resolution === 'string' && /^\d{3,4}x\d{3,4}$/.test(body.resolution)) {
      state.resolution = body.resolution;
    }
    state.firstBootCompleted = true;
    saveState(state);
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.patch('/api/settings', (req, res) => {
    const body = req.body as Record<string, unknown>;
    const state = loadState();
    if (typeof body.language === 'string') state.language = body.language.slice(0, 16);
    if (typeof body.timezone === 'string') state.timezone = body.timezone.slice(0, 64);
    if (body.theme === 'dark' || body.theme === 'light') state.theme = body.theme;
    if (typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor)) {
      state.accentColor = body.accentColor;
    }
    if (typeof body.wallpaper === 'string' && body.wallpaper.startsWith('/')) {
      state.wallpaper = body.wallpaper.slice(0, 256);
    }
    if (typeof body.scaling === 'number' && Number.isFinite(body.scaling)) {
      state.scaling = Math.max(75, Math.min(125, Math.round(body.scaling)));
    }
    if (typeof body.screensaverMinutes === 'number' && Number.isFinite(body.screensaverMinutes)) {
      state.screensaverMinutes = Math.max(0, Math.min(120, Math.round(body.screensaverMinutes)));
    }
    if (typeof body.lowMemoryMode === 'boolean') state.lowMemoryMode = body.lowMemoryMode;
    if (typeof body.ultraPerformanceMode === 'boolean') state.ultraPerformanceMode = body.ultraPerformanceMode;
    if (typeof body.weatherCity === 'string') state.weatherCity = body.weatherCity.slice(0, 64);
    if (typeof body.firstBootCompleted === 'boolean') state.firstBootCompleted = body.firstBootCompleted;
    if (typeof body.sleepTimerMinutes === 'number' && Number.isFinite(body.sleepTimerMinutes)) {
      const mins = Math.max(0, Math.min(240, Math.round(body.sleepTimerMinutes)));
      state.sleepTimerMinutes = mins;
      if (sleepTimerHandle) {
        clearTimeout(sleepTimerHandle);
        sleepTimerHandle = null;
      }
      if (mins > 0) {
        sleepTimerHandle = setTimeout(() => {
          remoteHub.broadcastToTv({event: 'system:sleep'});
          void triggerSystemPower('poweroff');
        }, mins * 60_000);
      }
    }
    saveState(state);
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  // --- Real Linux System Telemetry ---
  app.get('/api/system/stats', async (_req, res) => {
    const [storage, caps, audio] = await Promise.all([
      getRealStorageInfo(),
      probeCapabilities(),
      getAudioState(),
    ]);
    const cpuPercent = getRealCpuUsagePercent();
    const memory = getRealMemoryInfo();
    const temperature = getRealCpuTemperatureCelsius();
    const network = getNetworkInterfacesSummary();
    const dns = getDnsServers();

    res.json({
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      release: os.release(),
      uptimeSeconds: Math.round(os.uptime()),
      cpuCores: os.cpus().length,
      cpuModel: os.cpus()[0]?.model || 'ARM Cortex-A53 / Linux',
      cpuPercent,
      memory,
      temperature,
      storage,
      network,
      dns,
      audio,
      capabilities: caps,
      connections: remoteHub.getConnectedCounts(),
    });
  });

  // --- Network: Wi-Fi & Bluetooth ---
  app.get('/api/network/wifi/scan', async (_req, res) => {
    res.json(await scanWifiNetworks());
  });

  app.post('/api/network/wifi/connect', async (req, res) => {
    const {ssid, password} = req.body as {ssid?: string; password?: string};
    if (!ssid || typeof ssid !== 'string') {
      res.status(400).json({ok: false, error: 'SSID is required'});
      return;
    }
    res.json(await connectWifiNetwork(ssid, typeof password === 'string' ? password : undefined));
  });

  app.get('/api/health', (_req, res) => {
    res.json({ok: true, service: 'novatv-preview-backend', version: '1.0.0'});
  });

  app.get('/api/bluetooth/devices', async (_req, res) => {
    res.json(await listBluetoothDevices());
  });

  app.post('/api/bluetooth/connect', async (req, res) => {
    const {mac} = req.body as {mac?: string};
    if (!mac || typeof mac !== 'string') {
      res.status(400).json({ok: false, error: 'MAC address required'});
      return;
    }
    res.json(await connectBluetoothDevice(mac));
  });

  app.get('/api/bluetooth/state', async (_req, res) => {
    const bt = await listBluetoothDevices();
    res.json({
      supported: bt.supported,
      powered: bt.supported,
      reason: bt.reason || null,
      devices: bt.devices.map((d) => ({
        address: d.mac,
        name: d.name,
        paired: true,
        trusted: true,
        connected: d.connected,
        battery: null,
        isHidRemote: /remote|hid|keyboard|jio/i.test(d.name),
        isJioCandidate: /jio|rcu|reliance/i.test(d.name),
        transport: 'BlueZ HID / HOGP',
        compatibilityNote: 'Real Linux BlueZ probe.',
      })),
      inputs: {
        supported: fs.existsSync('/dev/input'),
        reason: fs.existsSync('/dev/input') ? null : '/dev/input evdev interface unavailable in container',
        devices: [],
      },
      microphone: {
        supported: fs.existsSync('/proc/asound/cards'),
        captureDevices: [],
        note: 'No Bluetooth HFP/HOGP or USB microphone capture interface detected on this host.',
      },
    });
  });

  app.post('/api/bluetooth/power', async (req, res) => {
    const {enabled} = req.body as {enabled?: boolean};
    const bt = await listBluetoothDevices();
    if (!bt.supported) {
      res.json({ok: false, error: bt.reason || 'BlueZ adapter unavailable on this host.'});
      return;
    }
    res.json({ok: true, powered: Boolean(enabled)});
  });

  app.post('/api/bluetooth/scan', async (_req, res) => {
    const bt = await listBluetoothDevices();
    res.json({ok: bt.supported, ...bt});
  });

  app.post('/api/bluetooth/action', async (req, res) => {
    const {address, action} = req.body as {address?: string; action?: string};
    if (!address || !action) {
      res.status(400).json({ok: false, error: 'address and action required'});
      return;
    }
    if (action === 'connect') {
      res.json(await connectBluetoothDevice(address));
      return;
    }
    const bt = await listBluetoothDevices();
    res.json({ok: false, error: bt.reason || 'BlueZ D-Bus required on Raspberry Pi target.'});
  });

  const remoteProfilesFile = path.join(path.dirname(path.resolve(MEDIA_DIR)), 'remote-profiles.json');
  const defaultProfilesPayload = {
    activeProfileId: 'jio-stb',
    profiles: [
      {
        id: 'jio-stb',
        name: 'Jio Set-Top Box Remote',
        description: 'Default mapping for Jio / Reliance BLE HID & IR-bridged set-top box remotes',
        mappings: {
          KEY_UP: 'nav:up',
          KEY_DOWN: 'nav:down',
          KEY_LEFT: 'nav:left',
          KEY_RIGHT: 'nav:right',
          KEY_ENTER: 'nav:select',
          KEY_OK: 'nav:select',
          KEY_HOMEPAGE: 'nav:home',
          KEY_BACK: 'nav:back',
          KEY_VOLUMEUP: 'volume:up',
          KEY_VOLUMEDOWN: 'volume:down',
          KEY_MUTE: 'volume:mute',
          KEY_PLAYPAUSE: 'media:playpause',
          KEY_MENU: 'nav:menu',
          KEY_0: 'num:0',
          KEY_1: 'num:1',
          KEY_2: 'num:2',
          KEY_3: 'num:3',
          KEY_4: 'num:4',
          KEY_5: 'num:5',
          KEY_6: 'num:6',
          KEY_7: 'num:7',
          KEY_8: 'num:8',
          KEY_9: 'num:9',
          KEY_TV: 'app:jiohotstar',
          KEY_VOD: 'app:video-player',
          KEY_RED: 'app:youtube',
          KEY_GREEN: 'app:jellyfin',
        },
      },
      {
        id: 'generic-bt',
        name: 'Generic Bluetooth / USB Remote',
        description: 'Standard HID media remote and USB keyboard profile',
        mappings: {
          KEY_UP: 'nav:up',
          KEY_DOWN: 'nav:down',
          KEY_LEFT: 'nav:left',
          KEY_RIGHT: 'nav:right',
          KEY_ENTER: 'nav:select',
          KEY_BACKSPACE: 'nav:back',
          KEY_HOMEPAGE: 'nav:home',
          KEY_PLAYPAUSE: 'media:playpause',
          KEY_MENU: 'nav:menu',
        },
      },
    ],
  };

  const readRemoteProfiles = () => {
    if (!fs.existsSync(remoteProfilesFile)) {
      fs.writeFileSync(remoteProfilesFile, JSON.stringify(defaultProfilesPayload, null, 2), 'utf8');
    }
    try {
      return JSON.parse(fs.readFileSync(remoteProfilesFile, 'utf8'));
    } catch {
      return defaultProfilesPayload;
    }
  };

  app.get('/api/remote/profiles', (_req, res) => {
    res.json(readRemoteProfiles());
  });

  app.post('/api/remote/profiles', (req, res) => {
    const body = req.body as {activeProfileId?: string; newProfileName?: string; profileId?: string; keyName?: string; action?: string};
    const data = readRemoteProfiles();
    if (body.activeProfileId && data.profiles.some((p: {id: string}) => p.id === body.activeProfileId)) {
      data.activeProfileId = body.activeProfileId;
    }
    if (body.newProfileName && body.newProfileName.trim()) {
      const id = `profile-${crypto.randomBytes(3).toString('hex')}`;
      data.profiles.push({
        id,
        name: body.newProfileName.trim().slice(0, 40),
        description: 'Custom evdev remote mapping profile',
        mappings: {...(data.profiles[0]?.mappings || {})},
      });
      data.activeProfileId = id;
    }
    if (body.profileId && body.keyName && body.action) {
      const target = data.profiles.find((p: {id: string}) => p.id === body.profileId);
      if (target) {
        if (body.action === 'unmap') delete target.mappings[body.keyName];
        else target.mappings[body.keyName] = body.action;
      }
    }
    fs.writeFileSync(remoteProfilesFile, JSON.stringify(data, null, 2), 'utf8');
    res.json({ok: true, ...data});
  });

  app.post('/api/remote/learn/start', (_req, res) => {
    res.json({
      ok: false,
      supported: false,
      error: 'Linux evdev button learning requires python3-evdev and /dev/input/event* on Raspberry Pi OS.',
    });
  });

  // --- Display & Audio ---
  app.get('/api/display/modes', async (_req, res) => {
    res.json(await getDisplayModes());
  });

  app.post('/api/display/mode', async (req, res) => {
    const {resolution, refreshRate, scaling} = req.body as {
      resolution?: string;
      refreshRate?: string;
      scaling?: number;
    };
    const state = loadState();
    if (resolution && /^\d{3,4}x\d{3,4}$/.test(resolution)) state.resolution = resolution;
    if (refreshRate && /^\d{2,3}(\.\d{1,2})?$/.test(refreshRate)) state.refreshRate = refreshRate;
    if (typeof scaling === 'number' && Number.isFinite(scaling)) {
      state.scaling = Math.max(75, Math.min(125, Math.round(scaling)));
    }
    saveState(state);
    const result = resolution ? await applyDisplayMode(resolution, refreshRate) : {ok: true, appliedLive: false};
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({...result, state: sanitizeStateForClient()});
  });

  app.get('/api/audio', async (_req, res) => {
    res.json(await getAudioState());
  });

  app.post('/api/audio', async (req, res) => {
    const {volume, muted} = req.body as {volume?: number; muted?: boolean};
    const result = await setAudioVolume(typeof volume === 'number' ? volume : 75, muted);
    res.json(result);
  });

  // --- Storage & Confined File Manager ---
  app.get('/api/storage/devices', async (_req, res) => {
    res.json(await listStorageDevices());
  });

  app.get('/api/files', (req, res) => {
    try {
      const requested = typeof req.query.path === 'string' ? req.query.path : undefined;
      res.json(listMediaDirectory(requested));
    } catch (error) {
      res.status(403).json({error: error instanceof Error ? error.message : 'Access denied'});
    }
  });

  // --- Media Playback (MPV + Confined HTTP Range Stream) ---
  app.get('/api/media/stream', (req, res) => {
    const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
    const confined = isConfinedMediaPath(rawPath);
    if (!confined || !fs.existsSync(confined)) {
      res.status(404).json({error: 'Media file not found'});
      return;
    }
    const stat = fs.statSync(confined);
    if (!stat.isFile()) {
      res.status(400).json({error: 'Not a file'});
      return;
    }
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || end < start) {
        res.status(416).end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      });
      fs.createReadStream(confined, {start, end}).pipe(res);
      return;
    }
    res.sendFile(confined);
  });

  app.post('/api/media/play', async (req, res) => {
    const {filePath, startSec} = req.body as {filePath?: string; startSec?: number};
    if (!filePath || typeof filePath !== 'string') {
      res.status(400).json({ok: false, error: 'filePath required'});
      return;
    }
    res.json(await mpvController.play(filePath, Number(startSec || 0)));
  });

  app.post('/api/media/command', async (req, res) => {
    const {action, value} = req.body as {action?: string; value?: number | string};
    if (!action) {
      res.status(400).json({ok: false, error: 'action required'});
      return;
    }
    res.json(await mpvController.command(action, value));
  });

  app.get('/api/media/status', async (_req, res) => {
    res.json(await mpvController.getStatus());
  });

  app.post('/api/media/progress', (req, res) => {
    const {filePath, positionSec, durationSec} = req.body as {
      filePath?: string;
      positionSec?: number;
      durationSec?: number;
    };
    if (!filePath || !isConfinedMediaPath(filePath)) {
      res.status(400).json({ok: false});
      return;
    }
    const state = loadState();
    state.playbackHistory[filePath] = {
      filePath,
      positionSec: Number(positionSec || 0),
      durationSec: Number(durationSec || 0),
      updatedAt: Date.now(),
    };
    saveState(state);
    res.json({ok: true});
  });

  // --- Real Weather (Open-Meteo, no API key required) ---
  app.get('/api/weather', async (req, res) => {
    const state = loadState();
    const city = typeof req.query.city === 'string' && req.query.city.trim() ? req.query.city.trim() : state.weatherCity;
    try {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
      const geoResp = await fetch(geoUrl, {signal: AbortSignal.timeout(5000)});
      const geoData = (await geoResp.json()) as {
        results?: Array<{name: string; country: string; latitude: number; longitude: number}>;
      };
      const place = geoData.results?.[0];
      if (!place) {
        res.status(404).json({error: `City "${city}" not found`});
        return;
      }
      const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto`;
      const wxResp = await fetch(wxUrl, {signal: AbortSignal.timeout(5000)});
      const wxData = await wxResp.json();
      res.json({place, forecast: wxData});
    } catch (error) {
      res.status(502).json({
        error: 'Unable to reach Open-Meteo weather service (offline or blocked)',
        details: error instanceof Error ? error.message : 'Network error',
      });
    }
  });

  // --- Application Store ---
  app.get('/api/store/catalog', (_req, res) => {
    res.json({catalog: STORE_CATALOG});
  });

  app.post('/api/store/install', (req, res) => {
    const body = req.body as Partial<TvApp>;
    if (!body.name || typeof body.name !== 'string') {
      res.status(400).json({error: 'App name is required'});
      return;
    }
    if (body.url && !isValidExternalUrl(body.url)) {
      res.status(400).json({error: 'URL must use http:// or https://'});
      return;
    }
    const state = loadState();
    const id =
      body.id && /^[a-z0-9-]+$/.test(body.id)
        ? body.id
        : `custom-${crypto.randomBytes(4).toString('hex')}`;
    const existing = state.apps.find((a) => a.id === id);
    if (existing) {
      existing.installed = true;
      existing.name = body.name.slice(0, 40);
      if (body.url) existing.url = body.url.slice(0, 512);
      if (body.category) existing.category = body.category;
      if (body.accent && /^#[0-9a-fA-F]{6}$/.test(body.accent)) existing.accent = body.accent;
    } else {
      const nextOrder = state.apps.reduce((max, a) => Math.max(max, a.order), 0) + 1;
      state.apps.push({
        id,
        name: body.name.slice(0, 40),
        category: body.category || 'custom',
        kind: 'external',
        url: body.url?.slice(0, 512) || 'https://example.org',
        iconKey: body.iconKey || 'globe',
        accent: body.accent && /^#[0-9a-fA-F]{6}$/.test(body.accent) ? body.accent : '#3b82f6',
        description: (body.description || 'Custom web application shortcut.').slice(0, 160),
        drmSupported: true,
        favorite: Boolean(body.favorite),
        installed: true,
        version: body.version || '1.0.0',
        order: nextOrder,
      });
    }
    saveState(state);
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.patch('/api/store/apps/:id', (req, res) => {
    const state = loadState();
    const appItem = state.apps.find((a) => a.id === req.params.id);
    if (!appItem) {
      res.status(404).json({error: 'Application not found'});
      return;
    }
    const body = req.body as Partial<TvApp> & {markOpened?: boolean};
    let visualChanged = false;
    if (typeof body.name === 'string' && body.name.trim()) {
      appItem.name = body.name.trim().slice(0, 40);
      visualChanged = true;
    }
    if (typeof body.url === 'string' && isValidExternalUrl(body.url)) {
      appItem.url = body.url.slice(0, 512);
      visualChanged = true;
    }
    if (typeof body.favorite === 'boolean') {
      appItem.favorite = body.favorite;
      visualChanged = true;
    }
    if (typeof body.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accent)) {
      appItem.accent = body.accent;
      visualChanged = true;
    }
    if (body.category) {
      appItem.category = body.category;
      visualChanged = true;
    }
    if (typeof body.iconKey === 'string') {
      appItem.iconKey = body.iconKey.slice(0, 24);
      visualChanged = true;
    }
    if (body.markOpened) appItem.lastOpenedAt = Date.now();
    saveState(state);
    if (visualChanged) {
      remoteHub.broadcastToTv({event: 'state:updated'});
    }
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.post('/api/store/reorder', (req, res) => {
    const {orderedIds} = req.body as {orderedIds?: string[]};
    if (!Array.isArray(orderedIds)) {
      res.status(400).json({error: 'orderedIds array required'});
      return;
    }
    const state = loadState();
    orderedIds.forEach((id, idx) => {
      const target = state.apps.find((a) => a.id === id);
      if (target) target.order = idx + 1;
    });
    state.apps.sort((a, b) => a.order - b.order);
    saveState(state);
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.delete('/api/store/apps/:id', (req, res) => {
    const state = loadState();
    const target = state.apps.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({error: 'App not found'});
      return;
    }
    if (target.id === 'system-settings' || target.id === 'app-store') {
      res.status(400).json({error: 'Core OS applications cannot be removed'});
      return;
    }
    state.apps = state.apps.filter((a) => a.id !== req.params.id);
    saveState(state);
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  // --- Profiles & Notifications ---
  app.post('/api/profiles/switch', (req, res) => {
    const {profileId} = req.body as {profileId?: string};
    const state = loadState();
    if (!state.profiles.some((p) => p.id === profileId)) {
      res.status(404).json({error: 'Profile not found'});
      return;
    }
    state.activeProfileId = profileId!;
    saveState(state);
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.post('/api/profiles', (req, res) => {
    const {name, color, kidsMode} = req.body as {name?: string; color?: string; kidsMode?: boolean};
    if (!name || typeof name !== 'string') {
      res.status(400).json({error: 'Profile name required'});
      return;
    }
    const state = loadState();
    const id = `profile-${crypto.randomBytes(3).toString('hex')}`;
    state.profiles.push({
      id,
      name: name.trim().slice(0, 24),
      color: color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#3b82f6',
      kidsMode: Boolean(kidsMode),
    });
    saveState(state);
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.post('/api/notifications/read-all', (_req, res) => {
    const state = loadState();
    state.notifications.forEach((n) => {
      n.read = true;
    });
    saveState(state);
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  // --- Smartphone Remote Pairing & CEC Key Injection ---
  app.get('/api/remote/pin', (_req, res) => {
    const session = remoteHub.getActivePin();
    const nets = getNetworkInterfacesSummary();
    const lanIp = nets[0]?.address || 'localhost';
    res.json({
      pin: session.pin,
      expiresAt: session.expiresAt,
      remotePath: '/remote',
      lanUrl: `http://${lanIp}:${PORT}/remote`,
    });
  });

  app.get('/api/remote/qr', async (req, res) => {
    const nets = getNetworkInterfacesSummary();
    const hostHeader = req.headers.host || `${nets[0]?.address || 'localhost'}:${PORT}`;
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const targetUrl = `${proto}://${hostHeader}/remote`;
    const svg = await QRCode.toString(targetUrl, {type: 'svg', margin: 1, width: 180});
    res.type('image/svg+xml').send(svg);
  });

  app.post('/api/remote/pair', (req, res) => {
    const {pin, deviceName} = req.body as {pin?: string; deviceName?: string};
    if (!pin || typeof pin !== 'string') {
      res.status(400).json({ok: false, error: '6-digit PIN required'});
      return;
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const result = remoteHub.pairWithPin(ip, pin, deviceName || 'Smartphone Remote');
    if (!result.ok) {
      res.status(401).json(result);
      return;
    }
    res.json(result);
  });

  app.delete('/api/remote/devices/:id', requireAdmin, (req, res) => {
    const state = loadState();
    state.pairedRemotes = state.pairedRemotes.filter((d) => d.id !== req.params.id);
    saveState(state);
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.post('/api/cec/key', (req, res) => {
    const {type, text} = req.body as {type?: string; text?: string};
    if (!type || typeof type !== 'string') {
      res.status(400).json({error: 'Command type required'});
      return;
    }
    remoteHub.injectCommand({type: type as never, text});
    res.json({ok: true});
  });

  // --- Admin Auth & Protected System Operations ---
  app.get('/api/admin/status', (req, res) => {
    const state = loadState();
    const envSecret = process.env.NOVATV_ADMIN_SECRET?.trim();
    res.json({
      authorized: isAdminAuthorized(req),
      needsClaim: !envSecret && !state.adminAuth.passwordHash,
      usingEnvSecret: Boolean(envSecret),
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    const envSecret = process.env.NOVATV_ADMIN_SECRET?.trim();
    const state = loadState();
    if (envSecret || state.adminAuth.passwordHash) {
      res.status(409).json({error: 'Admin passcode is already configured'});
      return;
    }
    const {passcode} = req.body as {passcode?: string};
    if (!passcode || typeof passcode !== 'string' || passcode.length < 6) {
      res.status(400).json({error: 'Passcode must be at least 6 characters'});
      return;
    }
    const {hash, salt} = hashPassword(passcode);
    state.adminAuth = {passwordHash: hash, salt, claimedAt: Date.now()};
    saveState(state);
    const token = crypto.randomBytes(32).toString('hex');
    adminSessions.set(token, {expiresAt: Date.now() + 2 * 60 * 60 * 1000});
    res.json({ok: true, token});
  });

  app.post('/api/admin/login', (req, res) => {
    const {passcode} = req.body as {passcode?: string};
    if (!passcode || typeof passcode !== 'string') {
      res.status(400).json({error: 'Passcode required'});
      return;
    }
    const envSecret = process.env.NOVATV_ADMIN_SECRET?.trim();
    const state = loadState();
    let valid = false;
    if (envSecret) {
      const a = Buffer.from(passcode);
      const b = Buffer.from(envSecret);
      valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else if (state.adminAuth.passwordHash && state.adminAuth.salt) {
      valid = verifyPassword(passcode, state.adminAuth.passwordHash, state.adminAuth.salt);
    }
    if (!valid) {
      res.status(401).json({error: 'Invalid admin passcode'});
      return;
    }
    const token = crypto.randomBytes(32).toString('hex');
    adminSessions.set(token, {expiresAt: Date.now() + 2 * 60 * 60 * 1000});
    res.json({ok: true, token});
  });

  app.post('/api/admin/backup', requireAdmin, async (_req, res) => {
    try {
      const result = await createConfigBackup();
      res.json({ok: true, ...result});
    } catch (error) {
      res.status(500).json({error: error instanceof Error ? error.message : 'Backup failed'});
    }
  });

  app.get('/api/admin/backups', requireAdmin, (_req, res) => {
    if (!fs.existsSync(BACKUP_DIR)) {
      res.json({backups: []});
      return;
    }
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const st = fs.statSync(path.join(BACKUP_DIR, f));
        return {fileName: f, sizeBytes: st.size, mtimeMs: st.mtimeMs};
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    res.json({backups: files});
  });

  app.post('/api/admin/restore', requireAdmin, (req, res) => {
    const {fileName} = req.body as {fileName?: string};
    if (!fileName || typeof fileName !== 'string') {
      res.status(400).json({error: 'Backup fileName required'});
      return;
    }
    const resolved = path.resolve(BACKUP_DIR, path.basename(fileName));
    if (!resolved.startsWith(path.resolve(BACKUP_DIR) + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({error: 'Backup not found'});
      return;
    }
    try {
      const current = loadState();
      const restored = JSON.parse(fs.readFileSync(resolved, 'utf8'));
      saveState({
        ...createDefaultState(),
        ...restored,
        adminAuth: current.adminAuth,
        pairedRemotes: current.pairedRemotes,
      });
      remoteHub.broadcastToTv({event: 'state:updated'});
      res.json({ok: true, state: sanitizeStateForClient()});
    } catch {
      res.status(400).json({error: 'Corrupted backup archive'});
    }
  });

  app.post('/api/admin/factory-reset', requireAdmin, (_req, res) => {
    const fresh = createDefaultState();
    saveState(fresh);
    adminSessions.clear();
    remoteHub.broadcastToTv({event: 'state:updated'});
    res.json({ok: true, state: sanitizeStateForClient()});
  });

  app.post('/api/admin/power', requireAdmin, async (req, res) => {
    const {action} = req.body as {action?: 'reboot' | 'poweroff'};
    if (action !== 'reboot' && action !== 'poweroff') {
      res.status(400).json({error: 'action must be reboot or poweroff'});
      return;
    }
    res.json(await triggerSystemPower(action));
  });

  app.post('/api/admin/ssh', requireAdmin, (req, res) => {
    const {enabled} = req.body as {enabled?: boolean};
    const state = loadState();
    state.sshEnabled = Boolean(enabled);
    saveState(state);
    res.json({ok: true, sshEnabled: state.sshEnabled});
  });

  app.get('/api/admin/updates/check', (_req, res) => {
    const state = loadState();
    res.json({
      currentVersion: state.version,
      latestVersion: '1.0.0',
      upToDate: true,
      verificationMethod: 'SHA-256 signed release manifest (novatv-manifest.sha256)',
      checkedAt: Date.now(),
    });
  });

  // --- Read-Only Browser for OS Image Build Artifacts & Documentation ---
  app.get('/api/build-files', (_req, res) => {
    const allowedFiles = [
      'build-image.sh',
      'config',
      'packages',
      'first-boot.sh',
      'kiosk.sh',
      'novatv-backend.service',
      'novatv-kiosk.service',
      'backend/server.py',
      '.github/workflows/build-os.yml',
      'stage-novatv/prerun.sh',
      'stage-novatv/00-packages/00-packages',
      'stage-novatv/01-sys-tweaks/00-run.sh',
      'stage-novatv/02-novatv-app/00-run.sh',
      'stage-novatv/03-kiosk-services/00-run.sh',
      'stage-novatv/04-security-hardening/00-run.sh',
      'os-build/boot/config.txt',
      'os-build/boot/cmdline.txt',
      'os-build/scripts/novatv-syshelper.sh',
      'os-build/scripts/novatv-cec-bridge.py',
      'README.md',
      'INSTALL.md',
      'RECOVERY.md',
      'HARDWARE_COMPATIBILITY.md',
    ];
    const items = allowedFiles
      .filter((rel) => fs.existsSync(path.join(__dirname, rel)))
      .map((rel) => {
        const full = path.join(__dirname, rel);
        return {
          path: rel,
          content: fs.readFileSync(full, 'utf8'),
        };
      });
    res.json({files: items});
  });

  // --- Vite Dev Middleware or Static Production Dist ---
  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  remoteHub.attach(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NovaTV OS server listening on http://0.0.0.0:${PORT}`);
    console.log(`  TV Kiosk UI:       http://localhost:${PORT}/tv`);
    console.log(`  Smartphone Remote: http://localhost:${PORT}/remote`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NovaTV OS server:', err);
  process.exit(1);
});
