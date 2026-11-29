import crypto from 'node:crypto';
import type {Server as HttpServer} from 'node:http';
import {WebSocket, WebSocketServer} from 'ws';
import {hashToken, loadState, saveState} from './store.ts';

export interface ActivePinSession {
  pin: string;
  expiresAt: number;
}

export interface RemoteCommandPayload {
  type:
    | 'nav:up'
    | 'nav:down'
    | 'nav:left'
    | 'nav:right'
    | 'nav:select'
    | 'nav:back'
    | 'nav:home'
    | 'nav:menu'
    | 'media:playpause'
    | 'media:stop'
    | 'media:rewind'
    | 'media:forward'
    | 'volume:up'
    | 'volume:down'
    | 'volume:mute'
    | 'touchpad:move'
    | 'touchpad:click'
    | 'touchpad:scroll'
    | 'text:input'
    | 'app:launch'
    | 'num:0'
    | 'num:1'
    | 'num:2'
    | 'num:3'
    | 'num:4'
    | 'num:5'
    | 'num:6'
    | 'num:7'
    | 'num:8'
    | 'num:9';
  dx?: number;
  dy?: number;
  text?: string;
  appId?: string;
}

const ALLOWED_COMMANDS = new Set<string>([
  'nav:up',
  'nav:down',
  'nav:left',
  'nav:right',
  'nav:select',
  'nav:back',
  'nav:home',
  'nav:menu',
  'media:playpause',
  'media:stop',
  'media:rewind',
  'media:forward',
  'volume:up',
  'volume:down',
  'volume:mute',
  'touchpad:move',
  'touchpad:click',
  'touchpad:scroll',
  'text:input',
  'app:launch',
  'num:0',
  'num:1',
  'num:2',
  'num:3',
  'num:4',
  'num:5',
  'num:6',
  'num:7',
  'num:8',
  'num:9',
]);

export class RemoteHub {
  private wss: WebSocketServer | null = null;
  private tvClients = new Set<WebSocket>();
  private remoteClients = new Set<WebSocket>();
  private currentPin: ActivePinSession | null = null;
  private pinAttempts = new Map<string, {count: number; resetAt: number}>();

  attach(server: HttpServer) {
    this.wss = new WebSocketServer({server, path: '/ws'});
    this.wss.on('connection', (ws, req) => {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const role = url.searchParams.get('role') || 'tv';
      const token = url.searchParams.get('token') || '';

      if (role === 'tv') {
        this.tvClients.add(ws);
        ws.send(JSON.stringify({event: 'remote:presence', connectedRemotes: this.remoteClients.size}));
        ws.on('close', () => {
          this.tvClients.delete(ws);
        });
        return;
      }

      if (role === 'remote') {
        if (!this.verifyRemoteToken(token)) {
          ws.close(4001, 'Unauthorized remote token');
          return;
        }
        this.remoteClients.add(ws);
        this.broadcastToTv({event: 'remote:presence', connectedRemotes: this.remoteClients.size});

        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(raw.toString()) as RemoteCommandPayload;
            if (!msg || typeof msg.type !== 'string' || !ALLOWED_COMMANDS.has(msg.type)) {
              return;
            }
            const cleanPayload: RemoteCommandPayload = {type: msg.type};
            if (typeof msg.dx === 'number' && Number.isFinite(msg.dx)) cleanPayload.dx = Math.max(-200, Math.min(200, msg.dx));
            if (typeof msg.dy === 'number' && Number.isFinite(msg.dy)) cleanPayload.dy = Math.max(-200, Math.min(200, msg.dy));
            if (typeof msg.text === 'string') cleanPayload.text = msg.text.slice(0, 256);
            if (typeof msg.appId === 'string') cleanPayload.appId = msg.appId.slice(0, 64);

            this.broadcastToTv({event: 'remote:command', payload: cleanPayload});
          } catch {
            // ignore malformed JSON
          }
        });

        ws.on('close', () => {
          this.remoteClients.delete(ws);
          this.broadcastToTv({event: 'remote:presence', connectedRemotes: this.remoteClients.size});
        });
      }
    });
  }

  generatePin(): ActivePinSession {
    const pin = String(crypto.randomInt(100000, 999999));
    this.currentPin = {
      pin,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    return this.currentPin;
  }

  getActivePin(): ActivePinSession {
    if (!this.currentPin || Date.now() > this.currentPin.expiresAt) {
      return this.generatePin();
    }
    return this.currentPin;
  }

  pairWithPin(clientIp: string, submittedPin: string, deviceName: string): {ok: boolean; token?: string; deviceId?: string; error?: string} {
    const now = Date.now();
    const bucket = this.pinAttempts.get(clientIp);
    if (bucket && now < bucket.resetAt && bucket.count >= 5) {
      return {ok: false, error: 'Too many PIN attempts. Wait 60 seconds.'};
    }
    if (!bucket || now >= bucket.resetAt) {
      this.pinAttempts.set(clientIp, {count: 1, resetAt: now + 60_000});
    } else {
      bucket.count += 1;
    }

    if (!this.currentPin || now > this.currentPin.expiresAt) {
      return {ok: false, error: 'Pairing PIN expired. Generate a new PIN on the TV.'};
    }

    const a = Buffer.from(submittedPin.trim());
    const b = Buffer.from(this.currentPin.pin);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return {ok: false, error: 'Invalid pairing PIN.'};
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const deviceId = crypto.randomUUID();
    const state = loadState();
    state.pairedRemotes.push({
      id: deviceId,
      name: (deviceName || 'Smartphone Remote').slice(0, 48),
      tokenHash: hashToken(rawToken),
      pairedAt: now,
      lastSeenAt: now,
    });
    saveState(state);
    this.currentPin = null;
    this.pinAttempts.delete(clientIp);

    this.broadcastToTv({
      event: 'remote:paired',
      deviceName: deviceName || 'Smartphone Remote',
      deviceId,
    });

    return {ok: true, token: rawToken, deviceId};
  }

  verifyRemoteToken(token: string): boolean {
    if (!token || token.length < 16) return false;
    const h = hashToken(token);
    const state = loadState();
    const found = state.pairedRemotes.find((d) => d.tokenHash === h);
    if (!found) return false;
    found.lastSeenAt = Date.now();
    saveState(state);
    return true;
  }

  injectCommand(cmd: RemoteCommandPayload) {
    if (!ALLOWED_COMMANDS.has(cmd.type)) return;
    this.broadcastToTv({event: 'remote:command', payload: cmd});
  }

  broadcastToTv(message: Record<string, unknown>) {
    const encoded = JSON.stringify(message);
    for (const client of this.tvClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(encoded);
      }
    }
  }

  getConnectedCounts() {
    return {
      tvScreens: this.tvClients.size,
      remotes: this.remoteClients.size,
    };
  }
}

export const remoteHub = new RemoteHub();
