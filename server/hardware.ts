import {execFile} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {BACKUP_DIR, MEDIA_DIR, STATE_FILE} from './store.ts';

const execFileAsync = promisify(execFile);

const SYSHELPER_PATH = '/usr/local/sbin/novatv-syshelper';

export interface CapabilityMap {
  nmcli: boolean;
  bluetoothctl: boolean;
  xrandr: boolean;
  audio: 'wpctl' | 'pactl' | 'amixer' | null;
  mpv: boolean;
  cecClient: boolean;
  lsblk: boolean;
  systemctl: boolean;
  thermalSensor: boolean;
  syshelper: boolean;
}

let cachedCpuSample: {idle: number; total: number} | null = null;

function readCpuTimes(): {idle: number; total: number} | null {
  try {
    const stat = fs.readFileSync('/proc/stat', 'utf8');
    const cpuLine = stat.split('\n').find((line) => line.startsWith('cpu '));
    if (!cpuLine) return null;
    const parts = cpuLine.trim().split(/\s+/).slice(1).map(Number);
    const idle = (parts[3] ?? 0) + (parts[4] ?? 0);
    const total = parts.reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
    return {idle, total};
  } catch {
    return null;
  }
}

export function getRealCpuUsagePercent(): number | null {
  const current = readCpuTimes();
  if (!current) return null;
  if (!cachedCpuSample) {
    cachedCpuSample = current;
    const cpus = os.loadavg()[0];
    const count = os.cpus().length || 1;
    return Math.min(100, Math.round((cpus / count) * 100));
  }
  const idleDelta = current.idle - cachedCpuSample.idle;
  const totalDelta = current.total - cachedCpuSample.total;
  cachedCpuSample = current;
  if (totalDelta <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((totalDelta - idleDelta) / totalDelta) * 100)));
}

export function getRealMemoryInfo() {
  try {
    const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
    const values: Record<string, number> = {};
    for (const line of meminfo.split('\n')) {
      const match = /^([A-Za-z0-9_()]+):\s+(\d+)/.exec(line);
      if (match) {
        values[match[1]] = Number(match[2]) * 1024;
      }
    }
    const totalBytes = values.MemTotal ?? os.totalmem();
    const availableBytes = values.MemAvailable ?? os.freemem();
    const usedBytes = Math.max(0, totalBytes - availableBytes);
    const swapTotalBytes = values.SwapTotal ?? 0;
    const swapFreeBytes = values.SwapFree ?? 0;
    const swapUsedBytes = Math.max(0, swapTotalBytes - swapFreeBytes);

    let zramActive = false;
    try {
      const swaps = fs.readFileSync('/proc/swaps', 'utf8');
      zramActive = swaps.includes('/dev/zram');
    } catch {
      zramActive = false;
    }

    return {
      totalMb: Math.round(totalBytes / (1024 * 1024)),
      usedMb: Math.round(usedBytes / (1024 * 1024)),
      availableMb: Math.round(availableBytes / (1024 * 1024)),
      usagePercent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
      swapTotalMb: Math.round(swapTotalBytes / (1024 * 1024)),
      swapUsedMb: Math.round(swapUsedBytes / (1024 * 1024)),
      zramActive,
    };
  } catch {
    const totalBytes = os.totalmem();
    const freeBytes = os.freemem();
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    return {
      totalMb: Math.round(totalBytes / (1024 * 1024)),
      usedMb: Math.round(usedBytes / (1024 * 1024)),
      availableMb: Math.round(freeBytes / (1024 * 1024)),
      usagePercent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
      swapTotalMb: 0,
      swapUsedMb: 0,
      zramActive: false,
    };
  }
}

export function getRealCpuTemperatureCelsius(): {celsius: number | null; available: boolean} {
  const candidates = [
    '/sys/class/thermal/thermal_zone0/temp',
    '/sys/class/hwmon/hwmon0/temp1_input',
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const raw = Number(fs.readFileSync(file, 'utf8').trim());
        if (Number.isFinite(raw) && raw > 0) {
          return {celsius: Math.round((raw > 1000 ? raw / 1000 : raw) * 10) / 10, available: true};
        }
      }
    } catch {
      // continue checking
    }
  }
  return {celsius: null, available: false};
}

export async function getRealStorageInfo(): Promise<{
  mount: string;
  totalGb: number;
  usedGb: number;
  availableGb: number;
  usagePercent: number;
} | null> {
  try {
    const {stdout} = await execFileAsync('df', ['-B1', '/'], {timeout: 3000});
    const lines = stdout.trim().split('\n');
    if (lines.length < 2) return null;
    const cols = lines[1].trim().split(/\s+/);
    const totalBytes = Number(cols[1]);
    const usedBytes = Number(cols[2]);
    const availBytes = Number(cols[3]);
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null;
    return {
      mount: cols[5] || '/',
      totalGb: Math.round((totalBytes / (1024 ** 3)) * 10) / 10,
      usedGb: Math.round((usedBytes / (1024 ** 3)) * 10) / 10,
      availableGb: Math.round((availBytes / (1024 ** 3)) * 10) / 10,
      usagePercent: Math.round((usedBytes / totalBytes) * 100),
    };
  } catch {
    return null;
  }
}

async function commandExists(cmd: string): Promise<boolean> {
  try {
    await execFileAsync('which', [cmd], {timeout: 1500});
    return true;
  } catch {
    return false;
  }
}

export async function probeCapabilities(): Promise<CapabilityMap> {
  const [nmcli, bluetoothctl, xrandr, wpctl, pactl, amixer, mpv, cecClient, lsblk, systemctl] =
    await Promise.all([
      commandExists('nmcli'),
      commandExists('bluetoothctl'),
      commandExists('xrandr'),
      commandExists('wpctl'),
      commandExists('pactl'),
      commandExists('amixer'),
      commandExists('mpv'),
      commandExists('cec-client'),
      commandExists('lsblk'),
      commandExists('systemctl'),
    ]);

  const thermal = getRealCpuTemperatureCelsius();
  return {
    nmcli,
    bluetoothctl,
    xrandr,
    audio: wpctl ? 'wpctl' : pactl ? 'pactl' : amixer ? 'amixer' : null,
    mpv,
    cecClient,
    lsblk,
    systemctl,
    thermalSensor: thermal.available,
    syshelper: fs.existsSync(SYSHELPER_PATH),
  };
}

export function getNetworkInterfacesSummary() {
  const nets = os.networkInterfaces();
  const list: Array<{name: string; address: string; family: string; mac: string; internal: boolean}> = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        list.push({
          name,
          address: addr.address,
          family: addr.family,
          mac: addr.mac,
          internal: addr.internal,
        });
      }
    }
  }
  return list;
}

export function getDnsServers(): string[] {
  try {
    const content = fs.readFileSync('/etc/resolv.conf', 'utf8');
    return content
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('nameserver '))
      .map((l) => l.replace(/^nameserver\s+/, '').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function runPrivilegedOrDirect(helperSubcommand: string, args: string[], directCmd: string, directArgs: string[]) {
  if (fs.existsSync(SYSHELPER_PATH)) {
    return execFileAsync('sudo', ['-n', SYSHELPER_PATH, helperSubcommand, ...args], {timeout: 15000});
  }
  return execFileAsync(directCmd, directArgs, {timeout: 15000});
}

export async function scanWifiNetworks() {
  if (!(await commandExists('nmcli'))) {
    return {
      supported: false,
      reason: 'NetworkManager (nmcli) is not installed on this host.',
      networks: [] as Array<{ssid: string; signal: number; security: string; active: boolean}>,
    };
  }
  try {
    const {stdout} = await execFileAsync(
      'nmcli',
      ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'dev', 'wifi', 'list', '--rescan', 'yes'],
      {timeout: 12000}
    );
    const seen = new Set<string>();
    const networks: Array<{ssid: string; signal: number; security: string; active: boolean}> = [];
    for (const line of stdout.split('\n')) {
      if (!line.trim()) continue;
      const parts = line.split(':');
      if (parts.length < 4) continue;
      const active = parts[0] === '*';
      const ssid = parts[1].trim();
      const signal = Number(parts[2]) || 0;
      const security = parts[3].trim() || 'Open';
      if (!ssid || seen.has(ssid)) continue;
      seen.add(ssid);
      networks.push({ssid, signal, security, active});
    }
    networks.sort((a, b) => b.signal - a.signal);
    return {supported: true, networks};
  } catch (error) {
    return {
      supported: true,
      error: error instanceof Error ? error.message : 'Wi-Fi scan failed',
      networks: [],
    };
  }
}

export async function connectWifiNetwork(ssid: string, password?: string) {
  if (!(await commandExists('nmcli'))) {
    return {ok: false, error: 'NetworkManager (nmcli) is not available on this host.'};
  }
  if (!ssid || ssid.length > 64) {
    return {ok: false, error: 'Invalid SSID'};
  }
  try {
    const args = password ? ['dev', 'wifi', 'connect', ssid, 'password', password] : ['dev', 'wifi', 'connect', ssid];
    const helperArgs = password ? [ssid, password] : [ssid];
    await runPrivilegedOrDirect('wifi-connect', helperArgs, 'nmcli', args);
    return {ok: true, ssid};
  } catch (error) {
    return {ok: false, error: error instanceof Error ? error.message : 'Wi-Fi connection failed'};
  }
}

export async function listBluetoothDevices() {
  if (!(await commandExists('bluetoothctl'))) {
    return {
      supported: false,
      reason: 'BlueZ (bluetoothctl) is not available in this host environment.',
      devices: [] as Array<{mac: string; name: string; connected: boolean}>,
    };
  }
  try {
    const {stdout} = await execFileAsync('bluetoothctl', ['devices'], {timeout: 5000});
    const devices: Array<{mac: string; name: string; connected: boolean}> = [];
    for (const line of stdout.split('\n')) {
      const m = /^Device\s+([0-9A-F:]{17})\s+(.+)$/i.exec(line.trim());
      if (!m) continue;
      let connected = false;
      try {
        const info = await execFileAsync('bluetoothctl', ['info', m[1]], {timeout: 3000});
        connected = /Connected:\s+yes/i.test(info.stdout);
      } catch {
        connected = false;
      }
      devices.push({mac: m[1], name: m[2].trim(), connected});
    }
    return {supported: true, devices};
  } catch (error) {
    return {
      supported: true,
      error: error instanceof Error ? error.message : 'Bluetooth query failed',
      devices: [],
    };
  }
}

export async function connectBluetoothDevice(mac: string) {
  if (!/^[0-9A-F:]{17}$/i.test(mac)) {
    return {ok: false, error: 'Invalid Bluetooth MAC address'};
  }
  if (!(await commandExists('bluetoothctl'))) {
    return {ok: false, error: 'BlueZ (bluetoothctl) is not available on this host.'};
  }
  try {
    await execFileAsync('bluetoothctl', ['connect', mac], {timeout: 10000});
    return {ok: true, mac};
  } catch (error) {
    return {ok: false, error: error instanceof Error ? error.message : 'Bluetooth connect failed'};
  }
}

export async function getDisplayModes() {
  if (!(await commandExists('xrandr'))) {
    return {
      supported: false,
      reason: 'X11 xrandr is unavailable in this headless container. Resolution preference is stored for Pi boot.',
      modes: ['1920x1080', '1280x720'],
      activeOutput: null,
    };
  }
  try {
    const env = {...process.env, DISPLAY: process.env.DISPLAY || ':0'};
    const {stdout} = await execFileAsync('xrandr', ['--query'], {env, timeout: 4000});
    const modes: string[] = [];
    let activeOutput: string | null = null;
    for (const line of stdout.split('\n')) {
      const outMatch = /^([A-Za-z0-9-]+)\s+connected/.exec(line);
      if (outMatch) activeOutput = outMatch[1];
      const modeMatch = /^\s+(\d{3,4}x\d{3,4})\s+/.exec(line);
      if (modeMatch && !modes.includes(modeMatch[1])) modes.push(modeMatch[1]);
    }
    return {supported: true, modes: modes.length ? modes : ['1920x1080', '1280x720'], activeOutput};
  } catch (error) {
    return {
      supported: false,
      reason: error instanceof Error ? error.message : 'No active X11 display',
      modes: ['1920x1080', '1280x720'],
      activeOutput: null,
    };
  }
}

export async function applyDisplayMode(resolution: string, refreshRate?: string) {
  if (!/^\d{3,4}x\d{3,4}$/.test(resolution)) {
    return {ok: false, appliedLive: false, error: 'Invalid resolution format'};
  }
  if (refreshRate && !/^\d{2,3}(\.\d{1,2})?$/.test(refreshRate)) {
    return {ok: false, appliedLive: false, error: 'Invalid refresh rate'};
  }
  const info = await getDisplayModes();
  if (!info.supported || !info.activeOutput) {
    return {ok: true, appliedLive: false, saved: true, message: 'Saved preference; no live HDMI X11 output detected.'};
  }
  try {
    const env = {...process.env, DISPLAY: process.env.DISPLAY || ':0'};
    const args = ['--output', info.activeOutput, '--mode', resolution];
    if (refreshRate) args.push('--rate', refreshRate);
    await execFileAsync('xrandr', args, {env, timeout: 5000});
    return {ok: true, appliedLive: true, saved: true};
  } catch (error) {
    return {ok: false, appliedLive: false, error: error instanceof Error ? error.message : 'xrandr failed'};
  }
}

export async function getAudioState() {
  const caps = await probeCapabilities();
  if (!caps.audio) {
    return {supported: false, backend: null, volume: 75, muted: false};
  }
  try {
    if (caps.audio === 'wpctl') {
      const {stdout} = await execFileAsync('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@'], {timeout: 3000});
      const m = /Volume:\s+([\d.]+)/.exec(stdout);
      const muted = stdout.includes('[MUTED]');
      const volume = m ? Math.round(Number(m[1]) * 100) : 75;
      return {supported: true, backend: 'wpctl', volume, muted};
    }
    if (caps.audio === 'amixer') {
      const {stdout} = await execFileAsync('amixer', ['sget', 'Master'], {timeout: 3000});
      const m = /\[(\d+)%\]/.exec(stdout);
      const muted = /\[off\]/.test(stdout);
      return {supported: true, backend: 'amixer', volume: m ? Number(m[1]) : 75, muted};
    }
    return {supported: true, backend: caps.audio, volume: 75, muted: false};
  } catch {
    return {supported: false, backend: caps.audio, volume: 75, muted: false};
  }
}

export async function setAudioVolume(volume: number, muted?: boolean) {
  const clamped = Math.max(0, Math.min(100, Math.round(volume)));
  const caps = await probeCapabilities();
  if (!caps.audio) {
    return {ok: true, appliedLive: false, volume: clamped, muted: Boolean(muted)};
  }
  try {
    if (caps.audio === 'wpctl') {
      await execFileAsync('wpctl', ['set-volume', '@DEFAULT_AUDIO_SINK@', `${(clamped / 100).toFixed(2)}`], {timeout: 3000});
      if (typeof muted === 'boolean') {
        await execFileAsync('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', muted ? '1' : '0'], {timeout: 3000});
      }
      return {ok: true, appliedLive: true, volume: clamped, muted: Boolean(muted)};
    }
    if (caps.audio === 'amixer') {
      await execFileAsync('amixer', ['sset', 'Master', `${clamped}%`], {timeout: 3000});
      if (typeof muted === 'boolean') {
        await execFileAsync('amixer', ['sset', 'Master', muted ? 'mute' : 'unmute'], {timeout: 3000});
      }
      return {ok: true, appliedLive: true, volume: clamped, muted: Boolean(muted)};
    }
    return {ok: true, appliedLive: false, volume: clamped, muted: Boolean(muted)};
  } catch (error) {
    return {ok: false, appliedLive: false, error: error instanceof Error ? error.message : 'Audio command failed'};
  }
}

export async function listStorageDevices() {
  if (!(await commandExists('lsblk'))) {
    return {supported: false, devices: [] as Array<{name: string; size: string; mountpoint: string | null; label: string | null; transport: string | null}>};
  }
  try {
    const {stdout} = await execFileAsync('lsblk', ['-J', '-o', 'NAME,SIZE,MOUNTPOINT,LABEL,TRAN,RM'], {timeout: 4000});
    const parsed = JSON.parse(stdout) as {blockdevices?: Array<Record<string, unknown>>};
    const devices: Array<{name: string; size: string; mountpoint: string | null; label: string | null; transport: string | null}> = [];
    const walk = (nodes: Array<Record<string, unknown>>) => {
      for (const node of nodes) {
        devices.push({
          name: String(node.name ?? ''),
          size: String(node.size ?? ''),
          mountpoint: node.mountpoint ? String(node.mountpoint) : null,
          label: node.label ? String(node.label) : null,
          transport: node.tran ? String(node.tran) : null,
        });
        if (Array.isArray(node.children)) walk(node.children as Array<Record<string, unknown>>);
      }
    };
    if (Array.isArray(parsed.blockdevices)) walk(parsed.blockdevices);
    return {supported: true, devices};
  } catch {
    return {supported: false, devices: []};
  }
}

export function getAllowedMediaRoots(): string[] {
  const roots = [path.resolve(MEDIA_DIR)];
  for (const base of ['/media', '/mnt']) {
    if (fs.existsSync(base)) {
      roots.push(path.resolve(base));
    }
  }
  return roots;
}

export function isConfinedMediaPath(targetPath: string): string | null {
  const resolved = path.resolve(targetPath);
  for (const root of getAllowedMediaRoots()) {
    if (resolved === root || resolved.startsWith(root + path.sep)) {
      return resolved;
    }
  }
  return null;
}

export function listMediaDirectory(requestedDir?: string) {
  const target = requestedDir ? isConfinedMediaPath(requestedDir) : path.resolve(MEDIA_DIR);
  if (!target) {
    throw new Error('Access denied: path outside allowed media directories');
  }
  if (!fs.existsSync(target)) {
    return {currentPath: target, roots: getAllowedMediaRoots(), entries: []};
  }
  const entries = fs.readdirSync(target, {withFileTypes: true}).map((dirent) => {
    const full = path.join(target, dirent.name);
    let size = 0;
    let mtimeMs = 0;
    try {
      const st = fs.statSync(full);
      size = st.size;
      mtimeMs = st.mtimeMs;
    } catch {
      // ignore stat errors
    }
    const ext = path.extname(dirent.name).toLowerCase();
    const mediaType = dirent.isDirectory()
      ? 'directory'
      : ['.mp4', '.mkv', '.webm', '.avi', '.mov'].includes(ext)
        ? 'video'
        : ['.mp3', '.flac', '.wav', '.ogg', '.m4a'].includes(ext)
          ? 'audio'
          : ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)
            ? 'image'
            : 'file';
    return {
      name: dirent.name,
      path: full,
      isDirectory: dirent.isDirectory(),
      mediaType,
      size,
      mtimeMs,
    };
  });
  entries.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));
  return {
    currentPath: target,
    roots: getAllowedMediaRoots(),
    entries,
  };
}

export async function createConfigBackup(): Promise<{fileName: string; filePath: string; sha256: string; sizeBytes: number}> {
  fs.mkdirSync(BACKUP_DIR, {recursive: true});
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `novatv-backup-${stamp}.json`;
  const dest = path.resolve(BACKUP_DIR, fileName);
  if (!dest.startsWith(path.resolve(BACKUP_DIR) + path.sep)) {
    throw new Error('Invalid backup destination');
  }
  const raw = fs.readFileSync(STATE_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  // Strip private auth hashes & active remote tokens from portable config export
  delete parsed.adminAuth;
  delete parsed.pairedRemotes;
  const serialized = JSON.stringify(parsed, null, 2);
  fs.writeFileSync(dest, serialized, {encoding: 'utf8', mode: 0o600});
  const crypto = await import('node:crypto');
  const sha256 = crypto.createHash('sha256').update(serialized).digest('hex');
  return {fileName, filePath: dest, sha256, sizeBytes: Buffer.byteLength(serialized)};
}

export async function triggerSystemPower(action: 'reboot' | 'poweroff') {
  const caps = await probeCapabilities();
  if (!caps.systemctl && !caps.syshelper) {
    return {ok: false, error: 'Systemd power management is only active on the Raspberry Pi OS target.'};
  }
  try {
    await runPrivilegedOrDirect(action, [], 'systemctl', [action]);
    return {ok: true, action};
  } catch (error) {
    return {ok: false, error: error instanceof Error ? error.message : `Failed to execute ${action}`};
  }
}
