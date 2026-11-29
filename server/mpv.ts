import {ChildProcess, execFile, spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {promisify} from 'node:util';
import {isConfinedMediaPath} from './hardware.ts';

const execFileAsync = promisify(execFile);

const MPV_SOCKET = fs.existsSync('/run/novatv') ? '/run/novatv/mpv.sock' : '/tmp/novatv-mpv.sock';

export interface MpvStatus {
  available: boolean;
  running: boolean;
  currentFile: string | null;
  paused: boolean;
  positionSec: number;
  durationSec: number;
  speed: number;
  subtitleTrack: number | string;
  audioTrack: number | string;
}

class MpvController {
  private proc: ChildProcess | null = null;
  private status: MpvStatus = {
    available: false,
    running: false,
    currentFile: null,
    paused: false,
    positionSec: 0,
    durationSec: 0,
    speed: 1,
    subtitleTrack: 'auto',
    audioTrack: 'auto',
  };

  async isAvailable(): Promise<boolean> {
    try {
      await execFileAsync('which', ['mpv'], {timeout: 1500});
      this.status.available = true;
      return true;
    } catch {
      this.status.available = false;
      return false;
    }
  }

  private async sendIpc(command: unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(MPV_SOCKET)) {
        reject(new Error('MPV IPC socket not active'));
        return;
      }
      const client = net.createConnection(MPV_SOCKET);
      let buf = '';
      client.setTimeout(2000);
      client.on('connect', () => {
        client.write(JSON.stringify({command}) + '\n');
      });
      client.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const nl = buf.indexOf('\n');
        if (nl !== -1) {
          const line = buf.slice(0, nl);
          client.end();
          try {
            resolve(JSON.parse(line));
          } catch (err) {
            reject(err);
          }
        }
      });
      client.on('timeout', () => {
        client.destroy();
        reject(new Error('MPV IPC timeout'));
      });
      client.on('error', (err) => reject(err));
    });
  }

  async ensureRunning(): Promise<boolean> {
    if (!(await this.isAvailable())) return false;
    if (this.proc && !this.proc.killed && fs.existsSync(MPV_SOCKET)) return true;
    try {
      if (fs.existsSync(MPV_SOCKET)) fs.unlinkSync(MPV_SOCKET);
    } catch {
      // ignore
    }
    this.proc = spawn(
      'mpv',
      [
        '--idle=yes',
        `--input-ipc-server=${MPV_SOCKET}`,
        '--hwdec=auto-safe',
        '--vo=gpu',
        '--fs',
        '--keep-open=yes',
        '--no-terminal',
      ],
      {
        stdio: 'ignore',
        detached: false,
        env: {...process.env, DISPLAY: process.env.DISPLAY || ':0'},
      }
    );
    this.proc.on('exit', () => {
      this.status.running = false;
      this.proc = null;
    });
    this.status.running = true;
    await new Promise((r) => setTimeout(r, 350));
    return fs.existsSync(MPV_SOCKET);
  }

  async play(filePath: string, startSec = 0) {
    const confined = isConfinedMediaPath(filePath);
    if (!confined || !fs.existsSync(confined)) {
      return {ok: false, nativeMpv: false, error: 'Media file not found or outside permitted media storage'};
    }
    const ok = await this.ensureRunning();
    this.status.currentFile = confined;
    this.status.paused = false;
    if (!ok) {
      return {
        ok: true,
        nativeMpv: false,
        streamUrl: `/api/media/stream?path=${encodeURIComponent(confined)}`,
        fileName: path.basename(confined),
      };
    }
    await this.sendIpc(['loadfile', confined, 'replace', startSec > 0 ? `start=${startSec}` : 'start=0']);
    return {
      ok: true,
      nativeMpv: true,
      fileName: path.basename(confined),
    };
  }

  async command(action: string, value?: number | string) {
    if (!this.status.running || !fs.existsSync(MPV_SOCKET)) {
      return {ok: false, error: 'Native MPV is not currently active'};
    }
    switch (action) {
      case 'toggle-pause':
        this.status.paused = !this.status.paused;
        await this.sendIpc(['cycle', 'pause']);
        break;
      case 'seek':
        await this.sendIpc(['seek', Number(value ?? 10), 'relative']);
        break;
      case 'speed': {
        const spd = Math.max(0.25, Math.min(3, Number(value ?? 1)));
        this.status.speed = spd;
        await this.sendIpc(['set_property', 'speed', spd]);
        break;
      }
      case 'subtitle':
        this.status.subtitleTrack = value ?? 'auto';
        await this.sendIpc(['set_property', 'sid', value ?? 'auto']);
        break;
      case 'audio':
        this.status.audioTrack = value ?? 'auto';
        await this.sendIpc(['set_property', 'aid', value ?? 'auto']);
        break;
      case 'stop':
        this.status.currentFile = null;
        await this.sendIpc(['stop']);
        break;
      default:
        return {ok: false, error: 'Unsupported MPV command'};
    }
    return {ok: true, status: await this.getStatus()};
  }

  async getStatus(): Promise<MpvStatus> {
    await this.isAvailable();
    if (this.status.running && fs.existsSync(MPV_SOCKET)) {
      try {
        const pos = (await this.sendIpc(['get_property', 'time-pos'])) as {data?: number};
        const dur = (await this.sendIpc(['get_property', 'duration'])) as {data?: number};
        if (typeof pos?.data === 'number') this.status.positionSec = pos.data;
        if (typeof dur?.data === 'number') this.status.durationSec = dur.data;
      } catch {
        // ignore idle property errors
      }
    }
    return {...this.status};
  }
}

export const mpvController = new MpvController();
