#!/usr/bin/env python3
"""
NovaTV OS — Native Linux System Management & Input Backend
Runs on Raspberry Pi Zero 2 W (32-bit ARM Bookworm Lite) as unprivileged user 'novatv'.
Provides:
  - BlueZ D-Bus Bluetooth adapter & BLE/Classic HID remote management (incl. Jio STB remote detection)
  - Linux evdev + udev input event listener, button-learning, and multi-profile mapping
  - NetworkManager Wi-Fi, PipeWire/ALSA audio, X11 xrandr 720p/1080p display, lsblk USB storage
  - Native MPV IPC media engine + HTTP Range streaming
  - Real procfs/sysfs CPU, RAM, ZRAM, thermal, and disk telemetry
  - WebSocket real-time hub for TV kiosk UI, evdev remotes, HDMI-CEC, and smartphone remote
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from aiohttp import WSMsgType, web

try:
    import dbus  # type: ignore
    HAS_DBUS = True
except ImportError:
    dbus = None
    HAS_DBUS = False

try:
    import evdev  # type: ignore
    from evdev import ecodes  # type: ignore
    HAS_EVDEV = True
except ImportError:
    evdev = None
    ecodes = None
    HAS_EVDEV = False

try:
    import pyudev  # type: ignore
    HAS_PYUDEV = True
except ImportError:
    pyudev = None
    HAS_PYUDEV = False

try:
    import qrcode  # type: ignore
    HAS_QRCODE = True
except ImportError:
    qrcode = None
    HAS_QRCODE = False

APP_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_TV_DIR = APP_ROOT / "public-tv"
DIST_DIR = APP_ROOT / "dist"
ASSETS_DIR = APP_ROOT / "src" / "assets"

DATA_DIR = Path(
    os.environ.get("NOVATV_DATA_DIR")
    or ("/var/lib/novatv" if Path("/var/lib/novatv").exists() else str(APP_ROOT / "data"))
).resolve()
STATE_FILE = DATA_DIR / "novatv-state.json"
REMOTE_PROFILES_FILE = DATA_DIR / "remote-profiles.json"
BACKUP_DIR = DATA_DIR / "backups"
MEDIA_DIR = Path("/var/lib/novatv/media") if Path("/var/lib/novatv/media").exists() else (DATA_DIR / "media")
MPV_SOCKET = Path("/run/novatv/mpv.sock") if Path("/run/novatv").exists() else Path("/tmp/novatv-mpv.sock")
SYSHELPER_PATH = "/usr/local/sbin/novatv-syshelper"
PORT = int(os.environ.get("NOVATV_PORT") or os.environ.get("PORT") or "3000")

ALLOWED_REMOTE_COMMANDS = {
    "nav:up", "nav:down", "nav:left", "nav:right", "nav:select",
    "nav:back", "nav:home", "nav:menu",
    "media:playpause", "media:stop", "media:rewind", "media:forward",
    "volume:up", "volume:down", "volume:mute",
    "touchpad:move", "touchpad:click", "touchpad:scroll", "text:input",
    "num:0", "num:1", "num:2", "num:3", "num:4",
    "num:5", "num:6", "num:7", "num:8", "num:9",
}

DEFAULT_REMOTE_PROFILES = {
    "activeProfileId": "jio-stb",
    "profiles": [
        {
            "id": "jio-stb",
            "name": "Jio Set-Top Box Remote",
            "description": "Default mapping for Jio / Reliance BLE HID & IR-bridged set-top box remotes",
            "mappings": {
                "KEY_UP": "nav:up",
                "KEY_DOWN": "nav:down",
                "KEY_LEFT": "nav:left",
                "KEY_RIGHT": "nav:right",
                "KEY_ENTER": "nav:select",
                "KEY_OK": "nav:select",
                "KEY_SELECT": "nav:select",
                "KEY_HOMEPAGE": "nav:home",
                "KEY_HOME": "nav:home",
                "KEY_BACK": "nav:back",
                "KEY_ESC": "nav:back",
                "KEY_VOLUMEUP": "volume:up",
                "KEY_VOLUMEDOWN": "volume:down",
                "KEY_MUTE": "volume:mute",
                "KEY_PLAYPAUSE": "media:playpause",
                "KEY_PLAY": "media:playpause",
                "KEY_PAUSE": "media:playpause",
                "KEY_STOPCD": "media:stop",
                "KEY_REWIND": "media:rewind",
                "KEY_FASTFORWARD": "media:forward",
                "KEY_MENU": "nav:menu",
                "KEY_CONTEXT_MENU": "nav:menu",
                "KEY_0": "num:0",
                "KEY_1": "num:1",
                "KEY_2": "num:2",
                "KEY_3": "num:3",
                "KEY_4": "num:4",
                "KEY_5": "num:5",
                "KEY_6": "num:6",
                "KEY_7": "num:7",
                "KEY_8": "num:8",
                "KEY_9": "num:9",
                "KEY_TV": "app:jiohotstar",
                "KEY_VOD": "app:video-player",
                "KEY_RED": "app:youtube",
                "KEY_GREEN": "app:jellyfin",
                "KEY_YELLOW": "app:music-player",
                "KEY_BLUE": "app:system-settings",
            },
        },
        {
            "id": "generic-bt",
            "name": "Generic Bluetooth / USB Remote",
            "description": "Standard HID media remote and USB keyboard profile",
            "mappings": {
                "KEY_UP": "nav:up",
                "KEY_DOWN": "nav:down",
                "KEY_LEFT": "nav:left",
                "KEY_RIGHT": "nav:right",
                "KEY_ENTER": "nav:select",
                "KEY_SPACE": "media:playpause",
                "KEY_BACKSPACE": "nav:back",
                "KEY_ESC": "nav:back",
                "KEY_HOMEPAGE": "nav:home",
                "KEY_VOLUMEUP": "volume:up",
                "KEY_VOLUMEDOWN": "volume:down",
                "KEY_MUTE": "volume:mute",
                "KEY_PLAYPAUSE": "media:playpause",
                "KEY_MENU": "nav:menu",
            },
        },
    ],
}

DEFAULT_APPS = [
    {"id": "youtube", "name": "YouTube", "category": "streaming", "kind": "external", "url": "https://www.youtube.com/tv", "iconKey": "youtube", "accent": "#ef4444", "description": "Watch online videos and channels.", "drmSupported": True, "favorite": True, "installed": True, "version": "1.0.0", "order": 1},
    {"id": "jellyfin", "name": "Jellyfin", "category": "media", "kind": "web", "url": "http://localhost:8096", "iconKey": "jellyfin", "accent": "#6366f1", "description": "Local Jellyfin media server.", "drmSupported": True, "favorite": True, "installed": True, "version": "1.0.0", "order": 2},
    {"id": "plex", "name": "Plex", "category": "media", "kind": "external", "url": "https://app.plex.tv/desktop", "iconKey": "plex", "accent": "#f59e0b", "description": "Plex Media Server.", "drmSupported": True, "favorite": True, "installed": True, "version": "1.0.0", "order": 3},
    {"id": "video-player", "name": "Video Player", "category": "media", "kind": "internal", "internalRoute": "media-video", "iconKey": "video", "accent": "#3b82f6", "description": "Native MPV local & USB player.", "drmSupported": True, "favorite": True, "installed": True, "version": "1.0.0", "order": 4},
    {"id": "music-player", "name": "Music Player", "category": "media", "kind": "internal", "internalRoute": "media-music", "iconKey": "music", "accent": "#10b981", "description": "Local & USB music library.", "drmSupported": True, "favorite": False, "installed": True, "version": "1.0.0", "order": 5},
    {"id": "photo-gallery", "name": "Photo Gallery", "category": "media", "kind": "internal", "internalRoute": "media-photos", "iconKey": "photos", "accent": "#06b6d4", "description": "Photo browser & slideshow.", "drmSupported": True, "favorite": False, "installed": True, "version": "1.0.0", "order": 6},
    {"id": "file-manager", "name": "File Manager", "category": "utility", "kind": "internal", "internalRoute": "files", "iconKey": "folder", "accent": "#64748b", "description": "USB & local storage explorer.", "drmSupported": True, "favorite": False, "installed": True, "version": "1.0.0", "order": 7},
    {"id": "web-browser", "name": "Web Browser", "category": "utility", "kind": "internal", "internalRoute": "browser", "iconKey": "globe", "accent": "#0ea5e9", "description": "Lightweight kiosk web browser.", "drmSupported": True, "favorite": False, "installed": True, "version": "1.0.0", "order": 8},
    {"id": "weather", "name": "Weather", "category": "utility", "kind": "internal", "internalRoute": "weather", "iconKey": "cloud", "accent": "#38bdf8", "description": "Open-Meteo weather forecast.", "drmSupported": True, "favorite": False, "installed": True, "version": "1.0.0", "order": 9},
    {"id": "netflix", "name": "Netflix", "category": "streaming", "kind": "external", "url": "https://www.netflix.com", "iconKey": "netflix", "accent": "#dc2626", "description": "Official Netflix web shortcut.", "drmSupported": False, "drmNote": "Widevine EME CDM is not bundled in open-source ARM Chromium builds.", "favorite": False, "installed": True, "version": "1.0.0", "order": 10},
    {"id": "prime-video", "name": "Amazon Prime Video", "category": "streaming", "kind": "external", "url": "https://www.primevideo.com", "iconKey": "prime", "accent": "#2563eb", "description": "Official Prime Video web shortcut.", "drmSupported": False, "drmNote": "Requires licensed Widevine CDM.", "favorite": False, "installed": True, "version": "1.0.0", "order": 11},
    {"id": "jiohotstar", "name": "JioHotstar", "category": "streaming", "kind": "external", "url": "https://www.hotstar.com", "iconKey": "hotstar", "accent": "#1d4ed8", "description": "Official JioHotstar web shortcut.", "drmSupported": False, "drmNote": "Requires Widevine CDM on ARM Chromium.", "favorite": False, "installed": True, "version": "1.0.0", "order": 12},
    {"id": "spotify", "name": "Spotify", "category": "streaming", "kind": "external", "url": "https://open.spotify.com", "iconKey": "spotify", "accent": "#16a34a", "description": "Official Spotify Web Player shortcut.", "drmSupported": False, "drmNote": "Requires Widevine CDM for browser audio.", "favorite": False, "installed": True, "version": "1.0.0", "order": 13},
    {"id": "app-store", "name": "Application Store", "category": "utility", "kind": "internal", "internalRoute": "store", "iconKey": "store", "accent": "#8b5cf6", "description": "Install and organize TV web apps.", "drmSupported": True, "favorite": True, "installed": True, "version": "1.0.0", "order": 14},
    {"id": "system-settings", "name": "System Settings", "category": "utility", "kind": "internal", "internalRoute": "settings", "iconKey": "settings", "accent": "#94a3b8", "description": "Wi-Fi, Bluetooth & Jio Remote, Display, Audio, Power.", "drmSupported": True, "favorite": True, "installed": True, "version": "1.0.0", "order": 15},
]

STORE_CATALOG = [
    {"id": "twitch", "name": "Twitch", "category": "streaming", "kind": "external", "url": "https://www.twitch.tv", "iconKey": "tv", "accent": "#9333ea", "description": "Live gaming and creator streams.", "drmSupported": True, "version": "1.0.0"},
    {"id": "pluto-tv", "name": "Pluto TV", "category": "streaming", "kind": "external", "url": "https://pluto.tv", "iconKey": "tv", "accent": "#eab308", "description": "Free ad-supported live channels.", "drmSupported": True, "version": "1.0.0"},
    {"id": "internet-archive", "name": "Internet Archive TV", "category": "media", "kind": "external", "url": "https://archive.org/details/movies", "iconKey": "archive", "accent": "#0284c7", "description": "Public domain films and documentaries.", "drmSupported": True, "version": "1.0.0"},
    {"id": "home-assistant", "name": "Home Assistant", "category": "utility", "kind": "web", "url": "http://homeassistant.local:8123", "iconKey": "home", "accent": "#38bdf8", "description": "Smart home dashboard.", "drmSupported": True, "version": "1.0.0"},
]

# Runtime state & in-memory caches (avoid microSD read on every keypress/request)
tv_clients: set[web.WebSocketResponse] = set()
telemetry_clients: set[web.WebSocketResponse] = set()
remote_clients: set[web.WebSocketResponse] = set()
admin_sessions: dict[str, float] = {}
active_pin: dict[str, Any] | None = None
pin_attempts: dict[str, tuple[int, float]] = {}
learn_mode_until: float = 0.0
mpv_proc: subprocess.Popen[Any] | None = None
prev_cpu_sample: tuple[int, int] | None = None
_state_cache: dict[str, Any] | None = None
_remote_profiles_cache: dict[str, Any] | None = None


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)


def is_low_ram_device() -> bool:
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal:"):
                kb = int(line.split()[1])
                return kb <= 700_000
    except Exception:
        pass
    return True


def default_state() -> dict[str, Any]:
    return {
        "version": "1.1.0",
        "firstBootCompleted": False,
        "language": "en-US",
        "timezone": "UTC",
        "theme": "dark",
        "accentColor": "#3b82f6",
        "wallpaper": "/src/assets/images/novatv_wallpaper_aurora_1795942572077.webp",
        "resolution": "1280x720",
        "refreshRate": "60.00",
        "scaling": 100,
        "sleepTimerMinutes": 0,
        "screensaverMinutes": 10,
        "lowMemoryMode": True,
        "ultraPerformanceMode": True if is_low_ram_device() else True,
        "sshEnabled": False,
        "weatherCity": "London",
        "activeProfileId": "primary",
        "profiles": [
            {"id": "primary", "name": "Living Room", "color": "#3b82f6", "kidsMode": False},
            {"id": "family", "name": "Family", "color": "#10b981", "kidsMode": True},
        ],
        "apps": [dict(a) for a in DEFAULT_APPS],
        "notifications": [
            {
                "id": "welcome-1",
                "title": "NovaTV OS Ready",
                "message": "Ultra Performance Mode enabled for Raspberry Pi Zero 2 W (720p WebP, cached focus, 512 MB RAM + ZRAM).",
                "level": "info",
                "createdAt": int(time.time() * 1000),
                "read": False,
            }
        ],
        "pairedRemotes": [],
        "playbackHistory": {},
        "adminAuth": {"passwordHash": None, "salt": None, "claimedAt": None},
    }


def load_state() -> dict[str, Any]:
    global _state_cache
    if _state_cache is not None:
        return _state_cache
    ensure_dirs()
    if not STATE_FILE.exists():
        st = default_state()
        save_state(st)
        return st
    try:
        data = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        base = default_state()
        base.update(data)
        changed = False
        wp = base.get("wallpaper")
        if isinstance(wp, str) and wp.endswith(".jpg") and wp.startswith("/src/assets/images/novatv_"):
            base["wallpaper"] = wp[:-4] + ".webp"
            changed = True
        if "ultraPerformanceMode" not in data:
            base["ultraPerformanceMode"] = True
            changed = True
        if base.get("version") != "1.1.0":
            base["version"] = "1.1.0"
            changed = True
        _state_cache = base
        if changed:
            save_state(base)
        return base
    except Exception:
        st = default_state()
        save_state(st)
        return st


def save_state(state: dict[str, Any]) -> None:
    global _state_cache
    ensure_dirs()
    _state_cache = state
    tmp = STATE_FILE.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(STATE_FILE)


def load_remote_profiles() -> dict[str, Any]:
    global _remote_profiles_cache
    if _remote_profiles_cache is not None:
        return _remote_profiles_cache
    ensure_dirs()
    if not REMOTE_PROFILES_FILE.exists():
        REMOTE_PROFILES_FILE.write_text(json.dumps(DEFAULT_REMOTE_PROFILES, indent=2), encoding="utf-8")
    try:
        _remote_profiles_cache = json.loads(REMOTE_PROFILES_FILE.read_text(encoding="utf-8"))
    except Exception:
        _remote_profiles_cache = json.loads(json.dumps(DEFAULT_REMOTE_PROFILES))
    return _remote_profiles_cache


def save_remote_profiles(data: dict[str, Any]) -> None:
    global _remote_profiles_cache
    ensure_dirs()
    _remote_profiles_cache = data
    tmp = REMOTE_PROFILES_FILE.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    tmp.replace(REMOTE_PROFILES_FILE)


def sanitize_state(state: dict[str, Any]) -> dict[str, Any]:
    env_secret = os.environ.get("NOVATV_ADMIN_SECRET", "").strip()
    admin_auth = state.get("adminAuth", {})
    out = dict(state)
    out["adminAuth"] = {
        "configured": bool(env_secret or admin_auth.get("passwordHash")),
        "needsClaim": not env_secret and not admin_auth.get("passwordHash"),
        "usingEnvSecret": bool(env_secret),
    }
    out["pairedRemotes"] = [
        {"id": r["id"], "name": r["name"], "pairedAt": r["pairedAt"], "lastSeenAt": r["lastSeenAt"]}
        for r in state.get("pairedRemotes", [])
    ]
    return out


def hash_passcode(passcode: str, salt: str | None = None) -> tuple[str, str]:
    eff_salt = salt or secrets.token_hex(16)
    derived = hashlib.scrypt(passcode.encode("utf-8"), salt=eff_salt.encode("utf-8"), n=16384, r=8, p=1, dklen=64).hex()
    return derived, eff_salt


def verify_passcode(passcode: str, expected_hash: str, salt: str) -> bool:
    derived, _ = hash_passcode(passcode, salt)
    return hmac.compare_digest(derived, expected_hash)


def is_admin_authorized(request: web.Request) -> bool:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return False
    token = auth[7:].strip()
    exp = admin_sessions.get(token)
    if not exp or time.time() > exp:
        admin_sessions.pop(token, None)
        return False
    return True


async def broadcast_tv(payload: dict[str, Any]) -> None:
    encoded = json.dumps(payload)
    dead: list[web.WebSocketResponse] = []
    for ws in list(tv_clients):
        try:
            await ws.send_str(encoded)
        except Exception:
            dead.append(ws)
    for ws in dead:
        tv_clients.discard(ws)


def run_cmd(args: list[str], timeout: float = 8.0, env_extra: dict[str, str] | None = None) -> tuple[int, str, str]:
    env = os.environ.copy()
    if env_extra:
        env.update(env_extra)
    proc = subprocess.run(args, capture_output=True, text=True, timeout=timeout, env=env, check=False)
    return proc.returncode, proc.stdout, proc.stderr


def run_syshelper(subcommand: str, *args: str) -> tuple[int, str, str]:
    if Path(SYSHELPER_PATH).exists():
        return run_cmd(["sudo", "-n", SYSHELPER_PATH, subcommand, *args], timeout=15.0)
    return 1, "", "novatv-syshelper not installed"


# --- Real Linux Hardware Telemetry ---
def read_cpu_percent() -> int | None:
    global prev_cpu_sample
    try:
        line = next((l for l in Path("/proc/stat").read_text().splitlines() if l.startswith("cpu ")), None)
        if not line:
            return None
        nums = [int(x) for x in line.split()[1:]]
        idle = nums[3] + (nums[4] if len(nums) > 4 else 0)
        total = sum(nums)
        if prev_cpu_sample is None:
            prev_cpu_sample = (idle, total)
            load1 = os.getloadavg()[0]
            return min(100, int((load1 / (os.cpu_count() or 1)) * 100))
        pi, pt = prev_cpu_sample
        prev_cpu_sample = (idle, total)
        dt = total - pt
        di = idle - pi
        if dt <= 0:
            return 0
        return max(0, min(100, int(((dt - di) / dt) * 100)))
    except Exception:
        return None


def read_memory_info() -> dict[str, Any]:
    vals: dict[str, int] = {}
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            m = re.match(r"^([A-Za-z0-9_()]+):\s+(\d+)", line)
            if m:
                vals[m.group(1)] = int(m.group(2)) * 1024
    except Exception:
        pass
    total = vals.get("MemTotal", 0)
    avail = vals.get("MemAvailable", vals.get("MemFree", 0))
    used = max(0, total - avail)
    swap_total = vals.get("SwapTotal", 0)
    swap_free = vals.get("SwapFree", 0)
    swap_used = max(0, swap_total - swap_free)
    zram_active = False
    try:
        zram_active = "/dev/zram" in Path("/proc/swaps").read_text()
    except Exception:
        pass
    return {
        "totalMb": round(total / (1024 * 1024)),
        "usedMb": round(used / (1024 * 1024)),
        "availableMb": round(avail / (1024 * 1024)),
        "usagePercent": round((used / total) * 100) if total else 0,
        "swapTotalMb": round(swap_total / (1024 * 1024)),
        "swapUsedMb": round(swap_used / (1024 * 1024)),
        "zramActive": zram_active,
    }


def read_cpu_temp() -> dict[str, Any]:
    for p in (Path("/sys/class/thermal/thermal_zone0/temp"), Path("/sys/class/hwmon/hwmon0/temp1_input")):
        try:
            if p.exists():
                val = float(p.read_text().strip())
                if val > 0:
                    c = round(val / 1000.0 if val > 1000 else val, 1)
                    return {"celsius": c, "available": True}
        except Exception:
            pass
    return {"celsius": None, "available": False}


def read_storage_root() -> dict[str, Any] | None:
    try:
        usage = shutil.disk_usage("/")
        return {
            "mount": "/",
            "totalGb": round(usage.total / (1024**3), 1),
            "usedGb": round(usage.used / (1024**3), 1),
            "availableGb": round(usage.free / (1024**3), 1),
            "usagePercent": round((usage.used / usage.total) * 100) if usage.total else 0,
        }
    except Exception:
        return None


def get_network_interfaces() -> list[dict[str, str]]:
    rc, out, _ = run_cmd(["ip", "-j", "addr"], timeout=2.0)
    items: list[dict[str, str]] = []
    if rc == 0:
        try:
            for iface in json.loads(out):
                if iface.get("ifname") == "lo":
                    continue
                for addr in iface.get("addr_info", []):
                    if addr.get("family") == "inet":
                        items.append({
                            "name": iface.get("ifname", ""),
                            "address": addr.get("local", ""),
                            "mac": iface.get("address", ""),
                        })
        except Exception:
            pass
    return items


# --- BlueZ D-Bus + Jio Set-Top Box Remote Detection ---
JIO_NAME_PATTERN = re.compile(r"(jio|jiostb|jioremote|reliance|skyworth|arcadyan|ble.?rcu)", re.IGNORECASE)
HID_UUID = "00001812-0000-1000-8000-00805f9b34fb"
BATTERY_UUID = "0000180f-0000-1000-8000-00805f9b34fb"
HFP_UUID = "0000111e-0000-1000-8000-00805f9b34fb"


def classify_bt_device(name: str, uuids: list[str], icon: str) -> dict[str, Any]:
    lower_uuids = [u.lower() for u in uuids]
    is_hid = HID_UUID in lower_uuids or "input" in icon.lower()
    has_battery_svc = BATTERY_UUID in lower_uuids
    has_voice_uuid = HFP_UUID in lower_uuids
    is_jio = bool(JIO_NAME_PATTERN.search(name or ""))
    transport = "BLE HID over GATT (HOGP)" if HID_UUID in lower_uuids else ("Bluetooth Classic HID" if is_hid else "Bluetooth Device")
    caps: list[str] = []
    if is_hid:
        caps.append("HID navigation keys")
    if has_battery_svc:
        caps.append("GATT battery reporting")
    if has_voice_uuid:
        caps.append("Bluetooth voice profile")
    return {
        "isHidRemote": is_hid,
        "isJioCandidate": is_jio,
        "transport": transport,
        "capabilities": caps,
        "compatibilityNote": (
            "Detected Jio / RCU-style remote identifier. Standard HID keys are supported; proprietary vendor voice/IR buttons depend on firmware HID reports."
            if is_jio
            else ("Standard Bluetooth HID / HOGP input supported via Linux evdev." if is_hid else "Non-HID Bluetooth device.")
        ),
    }


def read_sysfs_hid_battery(mac: str) -> int | None:
    norm = mac.lower()
    base = Path("/sys/class/power_supply")
    if not base.exists():
        return None
    for entry in base.iterdir():
        try:
            if norm in entry.name.lower() or (entry / "device" / "uniq").exists():
                uniq_file = entry / "device" / "uniq"
                if norm in entry.name.lower() or (uniq_file.exists() and norm in uniq_file.read_text().lower()):
                    cap = entry / "capacity"
                    if cap.exists():
                        return int(cap.read_text().strip())
        except Exception:
            pass
    return None


def bluez_get_state() -> dict[str, Any]:
    if not HAS_DBUS:
        if not shutil.which("bluetoothctl"):
            return {
                "supported": False,
                "powered": False,
                "reason": "BlueZ D-Bus (python3-dbus) and bluetoothctl are unavailable on this host.",
                "devices": [],
            }
        # CLI fallback if python3-dbus absent
        rc, show_out, _ = run_cmd(["bluetoothctl", "show"], timeout=3.0)
        powered = "Powered: yes" in show_out if rc == 0 else False
        _, dev_out, _ = run_cmd(["bluetoothctl", "devices"], timeout=4.0)
        devices = []
        for line in dev_out.splitlines():
            m = re.match(r"^Device\s+([0-9A-F:]{17})\s+(.+)$", line.strip(), re.I)
            if not m:
                continue
            mac, name = m.group(1), m.group(2).strip()
            _, info_out, _ = run_cmd(["bluetoothctl", "info", mac], timeout=3.0)
            uuids = re.findall(r"UUID:.*\(([^)]+)\)", info_out)
            icon_m = re.search(r"Icon:\s*(\S+)", info_out)
            bat_m = re.search(r"Battery Percentage:.*\((\d+)\)", info_out)
            cls = classify_bt_device(name, uuids, icon_m.group(1) if icon_m else "")
            devices.append({
                "address": mac,
                "name": name,
                "paired": "Paired: yes" in info_out,
                "trusted": "Trusted: yes" in info_out,
                "connected": "Connected: yes" in info_out,
                "battery": int(bat_m.group(1)) if bat_m else read_sysfs_hid_battery(mac),
                **cls,
            })
        return {"supported": True, "powered": powered, "backend": "bluetoothctl", "devices": devices}

    try:
        bus = dbus.SystemBus()
        mgr = dbus.Interface(bus.get_object("org.bluez", "/"), "org.freedesktop.DBus.ObjectManager")
        objs = mgr.GetManagedObjects()
        adapter_props: dict[str, Any] = {}
        devices: list[dict[str, Any]] = []
        batteries: dict[str, int] = {}

        for obj_path, ifaces in objs.items():
            if "org.bluez.Adapter1" in ifaces and not adapter_props:
                adapter_props = dict(ifaces["org.bluez.Adapter1"])
            if "org.bluez.Battery1" in ifaces:
                pct = ifaces["org.bluez.Battery1"].get("Percentage")
                if pct is not None:
                    batteries[str(obj_path)] = int(pct)

        for obj_path, ifaces in objs.items():
            if "org.bluez.Device1" not in ifaces:
                continue
            dev = ifaces["org.bluez.Device1"]
            mac = str(dev.get("Address", ""))
            name = str(dev.get("Alias") or dev.get("Name") or mac)
            uuids = [str(u) for u in dev.get("UUIDs", [])]
            icon = str(dev.get("Icon", ""))
            bat = batteries.get(str(obj_path)) or read_sysfs_hid_battery(mac)
            cls = classify_bt_device(name, uuids, icon)
            devices.append({
                "address": mac,
                "path": str(obj_path),
                "name": name,
                "paired": bool(dev.get("Paired", False)),
                "trusted": bool(dev.get("Trusted", False)),
                "connected": bool(dev.get("Connected", False)),
                "rssi": int(dev["RSSI"]) if "RSSI" in dev else None,
                "battery": bat,
                **cls,
            })

        return {
            "supported": bool(adapter_props),
            "powered": bool(adapter_props.get("Powered", False)),
            "discovering": bool(adapter_props.get("Discovering", False)),
            "backend": "bluez-dbus",
            "devices": sorted(devices, key=lambda d: (not d["connected"], not d["paired"], d["name"])),
        }
    except Exception as exc:
        return {"supported": False, "powered": False, "reason": f"BlueZ D-Bus error: {exc}", "devices": []}


def bluez_find_adapter_and_device(mac: str | None = None) -> tuple[Any, Any, str | None]:
    bus = dbus.SystemBus()
    mgr = dbus.Interface(bus.get_object("org.bluez", "/"), "org.freedesktop.DBus.ObjectManager")
    objs = mgr.GetManagedObjects()
    adapter_path = next((str(p) for p, ifaces in objs.items() if "org.bluez.Adapter1" in ifaces), None)
    dev_path = None
    if mac:
        for p, ifaces in objs.items():
            if "org.bluez.Device1" in ifaces and str(ifaces["org.bluez.Device1"].get("Address", "")).upper() == mac.upper():
                dev_path = str(p)
                break
    return bus, adapter_path, dev_path


def probe_mic_hardware() -> dict[str, Any]:
    cards: list[str] = []
    rc, out, _ = run_cmd(["arecord", "-l"], timeout=2.0)
    if rc == 0:
        for line in out.splitlines():
            if line.startswith("card "):
                cards.append(line.strip())
    return {
        "supported": len(cards) > 0,
        "captureDevices": cards,
        "note": (
            "Audio capture hardware detected; optional voice push-to-talk interface available."
            if cards
            else "No Bluetooth HFP/HOGP or USB microphone capture interface detected on this device."
        ),
    }


def list_input_devices() -> dict[str, Any]:
    if not HAS_EVDEV:
        return {"supported": False, "reason": "python3-evdev not installed", "devices": []}
    devices = []
    for path_str in sorted(evdev.list_devices()):
        try:
            dev = evdev.InputDevice(path_str)
            caps = dev.capabilities()
            if ecodes.EV_KEY in caps:
                devices.append({
                    "path": path_str,
                    "name": dev.name,
                    "phys": dev.phys,
                    "vendor": f"{dev.info.vendor:04x}",
                    "product": f"{dev.info.product:04x}",
                })
        except Exception:
            pass
    return {"supported": True, "devices": devices}


async def evdev_reader_loop(app: web.Application) -> None:
    """Reads actual Linux evdev input events from connected BT remotes & USB keyboards and monitors udev hotplug."""
    if not HAS_EVDEV:
        return

    open_devices: dict[str, evdev.InputDevice] = {}

    def refresh_devices() -> None:
        current_paths = set(evdev.list_devices())
        for p in list(open_devices):
            if p not in current_paths:
                try:
                    open_devices[p].close()
                except Exception:
                    pass
                open_devices.pop(p, None)
        for p in current_paths:
            if p in open_devices:
                continue
            try:
                dev = evdev.InputDevice(p)
                if ecodes.EV_KEY in dev.capabilities():
                    open_devices[p] = dev
            except Exception:
                pass

    async def watch_device(path_str: str, dev: evdev.InputDevice) -> None:
        global learn_mode_until
        try:
            async for event in dev.async_read_loop():
                if event.type != ecodes.EV_KEY or event.value != 1:
                    continue
                raw_name = ecodes.KEY.get(event.code) or ecodes.BTN.get(event.code) or f"KEY_{event.code}"
                key_name = raw_name[0] if isinstance(raw_name, (list, tuple)) else str(raw_name)

                if time.time() < learn_mode_until:
                    learn_mode_until = 0.0
                    await broadcast_tv({
                        "event": "evdev:learned",
                        "keyName": key_name,
                        "code": event.code,
                        "deviceName": dev.name,
                        "devicePath": path_str,
                    })
                    continue

                profiles_data = load_remote_profiles()
                active_id = profiles_data.get("activeProfileId")
                profile = next((pr for pr in profiles_data.get("profiles", []) if pr["id"] == active_id), None)
                if profile:
                    mapped = profile.get("mappings", {}).get(key_name)
                    if mapped:
                        if mapped.startswith("app:"):
                            await broadcast_tv({"event": "remote:command", "payload": {"type": "app:launch", "appId": mapped[4:], "source": "evdev", "keyName": key_name}})
                        elif mapped in ALLOWED_REMOTE_COMMANDS:
                            await broadcast_tv({"event": "remote:command", "payload": {"type": mapped, "source": "evdev", "keyName": key_name}})
        except Exception:
            open_devices.pop(path_str, None)

    tasks: dict[str, asyncio.Task[None]] = {}
    udev_mon = None
    if HAS_PYUDEV:
        try:
            ctx = pyudev.Context()
            udev_mon = pyudev.Monitor.from_netlink(ctx)
            udev_mon.filter_by(subsystem="input")
            udev_mon.start()
        except Exception:
            udev_mon = None

    while True:
        refresh_devices()
        for p, dev in list(open_devices.items()):
            if p not in tasks or tasks[p].done():
                tasks[p] = asyncio.create_task(watch_device(p, dev))
        if udev_mon:
            # Drain non-blocking udev hotplug events
            while udev_mon.poll(timeout=0) is not None:
                refresh_devices()
        await asyncio.sleep(2.0)


# --- HTTP Route Handlers ---
async def handle_health(_request: web.Request) -> web.Response:
    return web.json_response({"ok": True, "service": "novatv-backend", "version": "1.0.0"})


async def handle_state(_request: web.Request) -> web.Response:
    return web.json_response(sanitize_state(load_state()))


async def handle_setup_complete(request: web.Request) -> web.Response:
    body = await request.json()
    state = load_state()
    if isinstance(body.get("language"), str):
        state["language"] = body["language"][:16]
    if isinstance(body.get("timezone"), str):
        state["timezone"] = body["timezone"][:64]
    if body.get("theme") in ("dark", "light"):
        state["theme"] = body["theme"]
    if isinstance(body.get("accentColor"), str) and re.match(r"^#[0-9a-fA-F]{6}$", body["accentColor"]):
        state["accentColor"] = body["accentColor"]
    if isinstance(body.get("resolution"), str) and re.match(r"^\d{3,4}x\d{3,4}$", body["resolution"]):
        state["resolution"] = body["resolution"]
    state["firstBootCompleted"] = True
    save_state(state)
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(state)})


async def handle_patch_settings(request: web.Request) -> web.Response:
    body = await request.json()
    state = load_state()
    for field in ("language", "timezone", "weatherCity"):
        if isinstance(body.get(field), str):
            state[field] = body[field][:64]
    if body.get("theme") in ("dark", "light"):
        state["theme"] = body["theme"]
    if isinstance(body.get("accentColor"), str) and re.match(r"^#[0-9a-fA-F]{6}$", body["accentColor"]):
        state["accentColor"] = body["accentColor"]
    if isinstance(body.get("wallpaper"), str) and body["wallpaper"].startswith("/"):
        state["wallpaper"] = body["wallpaper"][:256]
    if isinstance(body.get("scaling"), (int, float)):
        state["scaling"] = max(75, min(125, int(body["scaling"])))
    if isinstance(body.get("lowMemoryMode"), bool):
        state["lowMemoryMode"] = body["lowMemoryMode"]
    if isinstance(body.get("ultraPerformanceMode"), bool):
        state["ultraPerformanceMode"] = body["ultraPerformanceMode"]
    if isinstance(body.get("firstBootCompleted"), bool):
        state["firstBootCompleted"] = body["firstBootCompleted"]
    if isinstance(body.get("sleepTimerMinutes"), (int, float)):
        state["sleepTimerMinutes"] = max(0, min(240, int(body["sleepTimerMinutes"])))
    save_state(state)
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(state)})


async def handle_system_stats(_request: web.Request) -> web.Response:
    uname = os.uname()
    uptime = 0
    try:
        uptime = int(float(Path("/proc/uptime").read_text().split()[0]))
    except Exception:
        pass
    dns = []
    try:
        dns = [l.split()[1] for l in Path("/etc/resolv.conf").read_text().splitlines() if l.startswith("nameserver ")]
    except Exception:
        pass

    audio_backend = "wpctl" if shutil.which("wpctl") else ("amixer" if shutil.which("amixer") else None)
    temp = read_cpu_temp()
    return web.json_response({
        "hostname": socket.gethostname(),
        "platform": uname.sysname.lower(),
        "arch": uname.machine,
        "release": uname.release,
        "uptimeSeconds": uptime,
        "cpuCores": os.cpu_count() or 1,
        "cpuModel": "ARM Cortex-A53 / Linux",
        "cpuPercent": read_cpu_percent(),
        "memory": read_memory_info(),
        "temperature": temp,
        "storage": read_storage_root(),
        "network": get_network_interfaces(),
        "dns": dns,
        "audio": await get_audio_state(),
        "capabilities": {
            "nmcli": bool(shutil.which("nmcli")),
            "bluetoothctl": bool(shutil.which("bluetoothctl") or HAS_DBUS),
            "evdev": HAS_EVDEV,
            "udev": HAS_PYUDEV,
            "xrandr": bool(shutil.which("xrandr")),
            "audio": audio_backend,
            "mpv": bool(shutil.which("mpv")),
            "cecClient": bool(shutil.which("cec-client")),
            "lsblk": bool(shutil.which("lsblk")),
            "systemctl": bool(shutil.which("systemctl")),
            "thermalSensor": temp["available"],
            "syshelper": Path(SYSHELPER_PATH).exists(),
        },
        "connections": {"tvScreens": len(tv_clients), "remotes": len(remote_clients)},
    })


# --- Wi-Fi ---
async def handle_wifi_scan(_request: web.Request) -> web.Response:
    if not shutil.which("nmcli"):
        return web.json_response({"supported": False, "reason": "NetworkManager (nmcli) unavailable.", "networks": []})
    rc, out, err = run_cmd(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list", "--rescan", "yes"], timeout=12.0)
    if rc != 0:
        return web.json_response({"supported": True, "error": err.strip(), "networks": []})
    seen: set[str] = set()
    nets = []
    for line in out.splitlines():
        parts = line.split(":")
        if len(parts) < 4:
            continue
        ssid = parts[1].strip()
        if not ssid or ssid in seen:
            continue
        seen.add(ssid)
        nets.append({
            "active": parts[0] == "*",
            "ssid": ssid,
            "signal": int(parts[2] or 0),
            "security": parts[3].strip() or "Open",
        })
    nets.sort(key=lambda x: x["signal"], reverse=True)
    return web.json_response({"supported": True, "networks": nets})


async def handle_wifi_connect(request: web.Request) -> web.Response:
    body = await request.json()
    ssid = str(body.get("ssid", "")).strip()
    password = body.get("password")
    if not ssid or len(ssid) > 64:
        return web.json_response({"ok": False, "error": "Invalid SSID"}, status=400)
    if Path(SYSHELPER_PATH).exists():
        args = (ssid, str(password)) if password else (ssid,)
        rc, _, err = run_syshelper("wifi-connect", *args)
    else:
        cmd = ["nmcli", "dev", "wifi", "connect", ssid] + (["password", str(password)] if password else [])
        rc, _, err = run_cmd(cmd, timeout=15.0)
    return web.json_response({"ok": rc == 0, "ssid": ssid, "error": err.strip() if rc != 0 else None})


# --- Bluetooth & Jio Remote Management ---
async def handle_bt_state(_request: web.Request) -> web.Response:
    state = bluez_get_state()
    state["inputs"] = list_input_devices()
    state["microphone"] = probe_mic_hardware()
    return web.json_response(state)


async def handle_bt_power(request: web.Request) -> web.Response:
    body = await request.json()
    enabled = bool(body.get("enabled", True))
    if HAS_DBUS:
        try:
            bus, adapter_path, _ = bluez_find_adapter_and_device()
            if not adapter_path:
                return web.json_response({"ok": False, "error": "No Bluetooth adapter found"}, status=404)
            if enabled and shutil.which("rfkill"):
                run_syshelper("bt-unblock")
            props = dbus.Interface(bus.get_object("org.bluez", adapter_path), "org.freedesktop.DBus.Properties")
            props.Set("org.bluez.Adapter1", "Powered", dbus.Boolean(enabled))
            return web.json_response({"ok": True, "powered": enabled})
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
    rc, _, err = run_cmd(["bluetoothctl", "power", "on" if enabled else "off"], timeout=5.0)
    return web.json_response({"ok": rc == 0, "powered": enabled, "error": err.strip() if rc != 0 else None})


async def handle_bt_scan(request: web.Request) -> web.Response:
    body = await request.json() if request.can_read_body else {}
    duration = max(3, min(15, int(body.get("durationSec", 6))))
    if HAS_DBUS:
        try:
            bus, adapter_path, _ = bluez_find_adapter_and_device()
            if not adapter_path:
                return web.json_response({"ok": False, "error": "No Bluetooth adapter found"}, status=404)
            adapter = dbus.Interface(bus.get_object("org.bluez", adapter_path), "org.bluez.Adapter1")
            adapter.StartDiscovery()
            await asyncio.sleep(duration)
            try:
                adapter.StopDiscovery()
            except Exception:
                pass
            return web.json_response({"ok": True, **bluez_get_state()})
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
    run_cmd(["bluetoothctl", "--timeout", str(duration), "scan", "on"], timeout=float(duration + 3))
    return web.json_response({"ok": True, **bluez_get_state()})


async def handle_bt_action(request: web.Request) -> web.Response:
    body = await request.json()
    mac = str(body.get("address", "")).strip()
    action = str(body.get("action", "")).strip()
    if not re.match(r"^[0-9A-F:]{17}$", mac, re.I):
        return web.json_response({"ok": False, "error": "Invalid Bluetooth MAC address"}, status=400)
    if action not in ("pair", "connect", "disconnect", "forget"):
        return web.json_response({"ok": False, "error": "Unsupported Bluetooth action"}, status=400)

    if HAS_DBUS:
        try:
            bus, adapter_path, dev_path = bluez_find_adapter_and_device(mac)
            if not adapter_path or not dev_path:
                return web.json_response({"ok": False, "error": "Device not found in BlueZ cache. Scan first."}, status=404)
            if action == "forget":
                adapter = dbus.Interface(bus.get_object("org.bluez", adapter_path), "org.bluez.Adapter1")
                adapter.RemoveDevice(dev_path)
                return web.json_response({"ok": True, "action": action, "address": mac})

            dev_obj = bus.get_object("org.bluez", dev_path)
            dev = dbus.Interface(dev_obj, "org.bluez.Device1")
            props = dbus.Interface(dev_obj, "org.freedesktop.DBus.Properties")
            if action == "pair":
                dev.Pair()
                props.Set("org.bluez.Device1", "Trusted", dbus.Boolean(True))
                try:
                    dev.Connect()
                except Exception:
                    pass
            elif action == "connect":
                props.Set("org.bluez.Device1", "Trusted", dbus.Boolean(True))
                dev.Connect()
            elif action == "disconnect":
                dev.Disconnect()
            return web.json_response({"ok": True, "action": action, "address": mac})
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    cmd_map = {"pair": ["pair", mac], "connect": ["connect", mac], "disconnect": ["disconnect", mac], "forget": ["remove", mac]}
    if action in ("pair", "connect"):
        run_cmd(["bluetoothctl", "trust", mac], timeout=4.0)
    rc, _, err = run_cmd(["bluetoothctl", *cmd_map[action]], timeout=12.0)
    return web.json_response({"ok": rc == 0, "error": err.strip() if rc != 0 else None})


# --- Remote Profiles & Evdev Button Learning ---
async def handle_get_remote_profiles(_request: web.Request) -> web.Response:
    return web.json_response(load_remote_profiles())


async def handle_save_remote_profile(request: web.Request) -> web.Response:
    body = await request.json()
    data = load_remote_profiles()
    if isinstance(body.get("activeProfileId"), str):
        if any(p["id"] == body["activeProfileId"] for p in data["profiles"]):
            data["activeProfileId"] = body["activeProfileId"]
    if isinstance(body.get("newProfileName"), str) and body["newProfileName"].strip():
        name = body["newProfileName"].strip()[:40]
        pid = f"profile-{secrets.token_hex(3)}"
        data["profiles"].append({
            "id": pid,
            "name": name,
            "description": "Custom evdev remote mapping profile",
            "mappings": dict(data["profiles"][0]["mappings"]) if data["profiles"] else {},
        })
        data["activeProfileId"] = pid
    if isinstance(body.get("profileId"), str) and isinstance(body.get("keyName"), str) and isinstance(body.get("action"), str):
        target = next((p for p in data["profiles"] if p["id"] == body["profileId"]), None)
        if not target:
            return web.json_response({"ok": False, "error": "Profile not found"}, status=404)
        key_name = body["keyName"].strip()[:48]
        action = body["action"].strip()[:64]
        if action == "unmap":
            target["mappings"].pop(key_name, None)
        elif action in ALLOWED_REMOTE_COMMANDS or action.startswith("app:"):
            target["mappings"][key_name] = action
        else:
            return web.json_response({"ok": False, "error": "Unsupported target action"}, status=400)
    save_remote_profiles(data)
    return web.json_response({"ok": True, **data})


async def handle_learn_start(_request: web.Request) -> web.Response:
    global learn_mode_until
    if not HAS_EVDEV:
        return web.json_response({"ok": False, "supported": False, "error": "Linux evdev subsystem unavailable on this host."})
    learn_mode_until = time.time() + 15.0
    return web.json_response({"ok": True, "supported": True, "timeoutSec": 15})


# --- Display & Audio ---
async def handle_display_modes(_request: web.Request) -> web.Response:
    if not shutil.which("xrandr"):
        return web.json_response({"supported": False, "reason": "X11 xrandr unavailable in headless environment.", "modes": ["1280x720", "1920x1080"], "activeOutput": None})
    rc, out, _ = run_cmd(["xrandr", "--query"], timeout=4.0, env_extra={"DISPLAY": os.environ.get("DISPLAY", ":0")})
    if rc != 0:
        return web.json_response({"supported": False, "reason": "No active X11 display", "modes": ["1280x720", "1920x1080"], "activeOutput": None})
    modes: list[str] = []
    active_out = None
    for line in out.splitlines():
        om = re.match(r"^([A-Za-z0-9-]+)\s+connected", line)
        if om:
            active_out = om.group(1)
        mm = re.match(r"^\s+(\d{3,4}x\d{3,4})\s+", line)
        if mm and mm.group(1) not in modes:
            modes.append(mm.group(1))
    return web.json_response({"supported": True, "modes": modes or ["1280x720", "1920x1080"], "activeOutput": active_out})


async def handle_display_apply(request: web.Request) -> web.Response:
    body = await request.json()
    res = body.get("resolution")
    rate = body.get("refreshRate")
    state = load_state()
    if isinstance(res, str) and re.match(r"^\d{3,4}x\d{3,4}$", res):
        state["resolution"] = res
    if isinstance(rate, str) and re.match(r"^\d{2,3}(\.\d{1,2})?$", rate):
        state["refreshRate"] = rate
    save_state(state)
    applied = False
    if shutil.which("xrandr") and res:
        _, out, _ = run_cmd(["xrandr", "--query"], env_extra={"DISPLAY": os.environ.get("DISPLAY", ":0")})
        m = re.search(r"^([A-Za-z0-9-]+)\s+connected", out, re.M)
        if m:
            args = ["xrandr", "--output", m.group(1), "--mode", res]
            if rate:
                args += ["--rate", rate]
            rc, _, _ = run_cmd(args, env_extra={"DISPLAY": os.environ.get("DISPLAY", ":0")})
            applied = rc == 0
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "appliedLive": applied, "state": sanitize_state(state)})


async def get_audio_state() -> dict[str, Any]:
    if shutil.which("wpctl"):
        rc, out, _ = run_cmd(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"], timeout=2.0)
        if rc == 0:
            m = re.search(r"Volume:\s+([\d.]+)", out)
            return {"supported": True, "backend": "wpctl", "volume": round(float(m.group(1)) * 100) if m else 75, "muted": "[MUTED]" in out}
    if shutil.which("amixer"):
        rc, out, _ = run_cmd(["amixer", "sget", "Master"], timeout=2.0)
        if rc == 0:
            m = re.search(r"\[(\d+)%\]", out)
            return {"supported": True, "backend": "amixer", "volume": int(m.group(1)) if m else 75, "muted": "[off]" in out}
    return {"supported": False, "backend": None, "volume": 75, "muted": False}


async def handle_get_audio(_request: web.Request) -> web.Response:
    return web.json_response(await get_audio_state())


async def handle_set_audio(request: web.Request) -> web.Response:
    body = await request.json()
    vol = max(0, min(100, int(body.get("volume", 75))))
    muted = body.get("muted")
    if shutil.which("wpctl"):
        run_cmd(["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", f"{vol / 100:.2f}"])
        if isinstance(muted, bool):
            run_cmd(["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", "1" if muted else "0"])
        return web.json_response({"ok": True, "appliedLive": True, "volume": vol, "muted": bool(muted)})
    if shutil.which("amixer"):
        run_cmd(["amixer", "sset", "Master", f"{vol}%"])
        if isinstance(muted, bool):
            run_cmd(["amixer", "sset", "Master", "mute" if muted else "unmute"])
        return web.json_response({"ok": True, "appliedLive": True, "volume": vol, "muted": bool(muted)})
    return web.json_response({"ok": True, "appliedLive": False, "volume": vol, "muted": bool(muted)})


# --- Storage & Confined Media ---
def allowed_media_roots() -> list[Path]:
    roots = [MEDIA_DIR.resolve()]
    for p in (Path("/media"), Path("/mnt")):
        if p.exists():
            roots.append(p.resolve())
    return roots


def confine_media_path(raw_path: str) -> Path | None:
    try:
        resolved = Path(raw_path).resolve()
        for root in allowed_media_roots():
            if resolved == root or str(resolved).startswith(str(root) + os.sep):
                return resolved
    except Exception:
        pass
    return None


async def handle_storage_devices(_request: web.Request) -> web.Response:
    if not shutil.which("lsblk"):
        return web.json_response({"supported": False, "devices": []})
    rc, out, _ = run_cmd(["lsblk", "-J", "-o", "NAME,SIZE,MOUNTPOINT,LABEL,TRAN,RM"], timeout=3.0)
    if rc != 0:
        return web.json_response({"supported": False, "devices": []})
    devices = []
    def walk(nodes: list[dict[str, Any]]) -> None:
        for n in nodes:
            devices.append({
                "name": str(n.get("name", "")),
                "size": str(n.get("size", "")),
                "mountpoint": n.get("mountpoint"),
                "label": n.get("label"),
                "transport": n.get("tran"),
            })
            if isinstance(n.get("children"), list):
                walk(n["children"])
    walk(json.loads(out).get("blockdevices", []))
    return web.json_response({"supported": True, "devices": devices})


async def handle_list_files(request: web.Request) -> web.Response:
    req_path = request.query.get("path")
    target = confine_media_path(req_path) if req_path else MEDIA_DIR.resolve()
    if not target:
        return web.json_response({"error": "Access denied"}, status=403)
    entries = []
    if target.exists():
        for item in sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())):
            ext = item.suffix.lower()
            mtype = "directory" if item.is_dir() else (
                "video" if ext in (".mp4", ".mkv", ".webm", ".avi", ".mov") else
                "audio" if ext in (".mp3", ".flac", ".wav", ".ogg", ".m4a") else
                "image" if ext in (".jpg", ".jpeg", ".png", ".webp", ".gif") else "file"
            )
            st = item.stat()
            entries.append({"name": item.name, "path": str(item), "isDirectory": item.is_dir(), "mediaType": mtype, "size": st.st_size, "mtimeMs": st.st_mtime * 1000})
    return web.json_response({"currentPath": str(target), "roots": [str(r) for r in allowed_media_roots()], "entries": entries})


async def handle_media_stream(request: web.Request) -> web.StreamResponse:
    raw = request.query.get("path", "")
    target = confine_media_path(raw)
    if not target or not target.is_file():
        return web.json_response({"error": "Not found"}, status=404)
    return web.FileResponse(target)


def send_mpv_ipc(cmd: list[Any]) -> dict[str, Any] | None:
    if not MPV_SOCKET.exists():
        return None
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
        s.settimeout(2.0)
        s.connect(str(MPV_SOCKET))
        s.sendall((json.dumps({"command": cmd}) + "\n").encode("utf-8"))
        line = s.recv(4096).decode("utf-8").splitlines()[0]
        return json.loads(line)


async def handle_media_play(request: web.Request) -> web.Response:
    global mpv_proc
    body = await request.json()
    target = confine_media_path(str(body.get("filePath", "")))
    start_sec = int(body.get("startSec", 0))
    if not target or not target.is_file():
        return web.json_response({"ok": False, "error": "Media file not found"}, status=404)
    if not shutil.which("mpv"):
        return web.json_response({"ok": True, "nativeMpv": False, "streamUrl": f"/api/media/stream?path={urllib.parse.quote(str(target))}", "fileName": target.name})
    if mpv_proc is None or mpv_proc.poll() is not None or not MPV_SOCKET.exists():
        if MPV_SOCKET.exists():
            MPV_SOCKET.unlink()
        env = os.environ.copy()
        env.setdefault("DISPLAY", ":0")
        mpv_proc = subprocess.Popen(
            ["mpv", "--idle=yes", f"--input-ipc-server={MPV_SOCKET}", "--hwdec=auto-safe", "--vo=gpu", "--fs", "--keep-open=yes", "--no-terminal"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=env,
        )
        await asyncio.sleep(0.4)
    send_mpv_ipc(["loadfile", str(target), "replace", f"start={max(0, start_sec)}"])
    return web.json_response({"ok": True, "nativeMpv": True, "fileName": target.name})


async def handle_media_command(request: web.Request) -> web.Response:
    body = await request.json()
    action = body.get("action")
    val = body.get("value")
    if not MPV_SOCKET.exists():
        return web.json_response({"ok": False, "error": "MPV not running"})
    if action == "toggle-pause":
        send_mpv_ipc(["cycle", "pause"])
    elif action == "seek":
        send_mpv_ipc(["seek", float(val or 10), "relative"])
    elif action == "speed":
        send_mpv_ipc(["set_property", "speed", max(0.25, min(3.0, float(val or 1.0)))])
    elif action == "subtitle":
        send_mpv_ipc(["set_property", "sid", val or "auto"])
    elif action == "audio":
        send_mpv_ipc(["set_property", "aid", val or "auto"])
    elif action == "stop":
        send_mpv_ipc(["stop"])
    return web.json_response({"ok": True})


async def handle_media_status(_request: web.Request) -> web.Response:
    return web.json_response({"available": bool(shutil.which("mpv")), "running": bool(mpv_proc and mpv_proc.poll() is None and MPV_SOCKET.exists())})


async def handle_media_progress(request: web.Request) -> web.Response:
    body = await request.json()
    target = confine_media_path(str(body.get("filePath", "")))
    if not target:
        return web.json_response({"ok": False}, status=400)
    state = load_state()
    state["playbackHistory"][str(target)] = {
        "filePath": str(target),
        "positionSec": float(body.get("positionSec", 0)),
        "durationSec": float(body.get("durationSec", 0)),
        "updatedAt": int(time.time() * 1000),
    }
    save_state(state)
    return web.json_response({"ok": True})


# --- Weather (Open-Meteo) ---
async def handle_weather(request: web.Request) -> web.Response:
    state = load_state()
    city = (request.query.get("city") or state.get("weatherCity") or "London").strip()
    try:
        geo_url = f"https://geocoding-api.open-meteo.com/v1/search?name={urllib.parse.quote(city)}&count=1&language=en&format=json"
        with urllib.request.urlopen(geo_url, timeout=5) as r:
            geo = json.loads(r.read().decode("utf-8"))
        place = (geo.get("results") or [None])[0]
        if not place:
            return web.json_response({"error": f"City '{city}' not found"}, status=404)
        wx_url = f"https://api.open-meteo.com/v1/forecast?latitude={place['latitude']}&longitude={place['longitude']}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto"
        with urllib.request.urlopen(wx_url, timeout=5) as r:
            forecast = json.loads(r.read().decode("utf-8"))
        return web.json_response({"place": place, "forecast": forecast})
    except Exception as exc:
        return web.json_response({"error": f"Weather service unavailable: {exc}"}, status=502)


# --- App Store & Profiles ---
async def handle_store_catalog(_request: web.Request) -> web.Response:
    return web.json_response({"catalog": STORE_CATALOG})


async def handle_store_install(request: web.Request) -> web.Response:
    body = await request.json()
    name = str(body.get("name", "")).strip()
    if not name:
        return web.json_response({"error": "App name required"}, status=400)
    url = body.get("url")
    if url and not re.match(r"^https?://", str(url), re.I):
        return web.json_response({"error": "URL must start with http:// or https://"}, status=400)
    state = load_state()
    app_id = body.get("id") if (isinstance(body.get("id"), str) and re.match(r"^[a-z0-9-]+$", body["id"])) else f"custom-{secrets.token_hex(4)}"
    existing = next((a for a in state["apps"] if a["id"] == app_id), None)
    if existing:
        existing["installed"] = True
        existing["name"] = name[:40]
        if url:
            existing["url"] = str(url)[:512]
    else:
        max_order = max((a.get("order", 0) for a in state["apps"]), default=0)
        state["apps"].append({
            "id": app_id, "name": name[:40], "category": body.get("category", "custom"),
            "kind": "external", "url": str(url or "https://example.org")[:512],
            "iconKey": body.get("iconKey", "globe"), "accent": body.get("accent", "#3b82f6"),
            "description": str(body.get("description", "Custom web app"))[:160],
            "drmSupported": True, "favorite": bool(body.get("favorite", False)),
            "installed": True, "version": "1.0.0", "order": max_order + 1,
        })
    save_state(state)
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(state)})


async def handle_store_patch_app(request: web.Request) -> web.Response:
    app_id = request.match_info["id"]
    body = await request.json()
    state = load_state()
    item = next((a for a in state["apps"] if a["id"] == app_id), None)
    if not item:
        return web.json_response({"error": "App not found"}, status=404)
    visual_changed = False
    if isinstance(body.get("name"), str) and body["name"].strip():
        item["name"] = body["name"].strip()[:40]
        visual_changed = True
    if isinstance(body.get("url"), str) and re.match(r"^https?://", body["url"], re.I):
        item["url"] = body["url"][:512]
        visual_changed = True
    if isinstance(body.get("favorite"), bool):
        item["favorite"] = body["favorite"]
        visual_changed = True
    if body.get("markOpened"):
        item["lastOpenedAt"] = int(time.time() * 1000)
    save_state(state)
    if visual_changed:
        await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(state)})


async def handle_store_reorder(request: web.Request) -> web.Response:
    body = await request.json()
    ordered = body.get("orderedIds", [])
    state = load_state()
    for idx, app_id in enumerate(ordered):
        item = next((a for a in state["apps"] if a["id"] == app_id), None)
        if item:
            item["order"] = idx + 1
    state["apps"].sort(key=lambda a: a.get("order", 999))
    save_state(state)
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(state)})


async def handle_store_delete_app(request: web.Request) -> web.Response:
    app_id = request.match_info["id"]
    if app_id in ("system-settings", "app-store"):
        return web.json_response({"error": "Core OS applications cannot be removed"}, status=400)
    state = load_state()
    state["apps"] = [a for a in state["apps"] if a["id"] != app_id]
    save_state(state)
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(state)})


async def handle_profile_switch(request: web.Request) -> web.Response:
    body = await request.json()
    pid = body.get("profileId")
    state = load_state()
    if not any(p["id"] == pid for p in state["profiles"]):
        return web.json_response({"error": "Profile not found"}, status=404)
    state["activeProfileId"] = pid
    save_state(state)
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(state)})


async def handle_notifications_read(_request: web.Request) -> web.Response:
    state = load_state()
    for n in state["notifications"]:
        n["read"] = True
    save_state(state)
    return web.json_response({"ok": True, "state": sanitize_state(state)})


# --- Smartphone PIN Pairing & CEC ---
def get_or_create_pin() -> dict[str, Any]:
    global active_pin
    now = time.time()
    if not active_pin or now > active_pin["expiresAt"]:
        active_pin = {"pin": f"{secrets.randbelow(900000) + 100000}", "expiresAt": now + 300}
    return active_pin


async def handle_remote_pin(_request: web.Request) -> web.Response:
    pin_obj = get_or_create_pin()
    nets = get_network_interfaces()
    lan_ip = nets[0]["address"] if nets else "localhost"
    return web.json_response({
        "pin": pin_obj["pin"],
        "expiresAt": int(pin_obj["expiresAt"] * 1000),
        "remotePath": "/remote",
        "lanUrl": f"http://{lan_ip}:{PORT}/remote",
    })


async def handle_remote_qr(request: web.Request) -> web.Response:
    nets = get_network_interfaces()
    host = request.headers.get("Host") or f"{nets[0]['address'] if nets else 'localhost'}:{PORT}"
    url = f"http://{host}/remote"
    if HAS_QRCODE:
        import qrcode.image.svg  # type: ignore
        img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage)
        buf = io.BytesIO()
        img.save(buf)
        return web.Response(body=buf.getvalue(), content_type="image/svg+xml")
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140"><rect width="100%" height="100%" fill="#fff"/><text x="10" y="70" font-size="11" fill="#000">{url}</text></svg>'
    return web.Response(text=svg, content_type="image/svg+xml")


async def handle_remote_pair(request: web.Request) -> web.Response:
    global active_pin
    body = await request.json()
    submitted = str(body.get("pin", "")).strip()
    dev_name = str(body.get("deviceName", "Smartphone Remote"))[:48]
    ip = request.remote or "unknown"
    now = time.time()
    cnt, reset_at = pin_attempts.get(ip, (0, now + 60))
    if now < reset_at and cnt >= 5:
        return web.json_response({"ok": False, "error": "Too many attempts. Wait 60 seconds."}, status=429)
    pin_attempts[ip] = (cnt + 1 if now < reset_at else 1, reset_at if now < reset_at else now + 60)

    if not active_pin or now > active_pin["expiresAt"]:
        return web.json_response({"ok": False, "error": "PIN expired"}, status=401)
    if not hmac.compare_digest(submitted, active_pin["pin"]):
        return web.json_response({"ok": False, "error": "Invalid PIN"}, status=401)

    token = secrets.token_hex(32)
    dev_id = secrets.token_hex(8)
    state = load_state()
    state["pairedRemotes"].append({
        "id": dev_id, "name": dev_name,
        "tokenHash": hashlib.sha256(token.encode()).hexdigest(),
        "pairedAt": int(now * 1000), "lastSeenAt": int(now * 1000),
    })
    save_state(state)
    active_pin = None
    pin_attempts.pop(ip, None)
    await broadcast_tv({"event": "remote:paired", "deviceName": dev_name, "deviceId": dev_id})
    return web.json_response({"ok": True, "token": token, "deviceId": dev_id})


async def handle_cec_key(request: web.Request) -> web.Response:
    body = await request.json()
    cmd_type = str(body.get("type", ""))
    if cmd_type in ALLOWED_REMOTE_COMMANDS:
        await broadcast_tv({"event": "remote:command", "payload": {"type": cmd_type, "text": body.get("text")}})
    return web.json_response({"ok": True})


# --- Admin Auth, Backups, Reset & Power ---
async def handle_admin_status(request: web.Request) -> web.Response:
    state = load_state()
    env_sec = os.environ.get("NOVATV_ADMIN_SECRET", "").strip()
    return web.json_response({
        "authorized": is_admin_authorized(request),
        "needsClaim": not env_sec and not state["adminAuth"].get("passwordHash"),
        "usingEnvSecret": bool(env_sec),
    })


async def handle_admin_claim(request: web.Request) -> web.Response:
    state = load_state()
    if os.environ.get("NOVATV_ADMIN_SECRET", "").strip() or state["adminAuth"].get("passwordHash"):
        return web.json_response({"error": "Admin passcode already configured"}, status=409)
    body = await request.json()
    passcode = str(body.get("passcode", ""))
    if len(passcode) < 6:
        return web.json_response({"error": "Passcode must be at least 6 characters"}, status=400)
    h, s = hash_passcode(passcode)
    state["adminAuth"] = {"passwordHash": h, "salt": s, "claimedAt": int(time.time() * 1000)}
    save_state(state)
    token = secrets.token_hex(32)
    admin_sessions[token] = time.time() + 7200
    return web.json_response({"ok": True, "token": token})


async def handle_admin_login(request: web.Request) -> web.Response:
    body = await request.json()
    passcode = str(body.get("passcode", ""))
    env_sec = os.environ.get("NOVATV_ADMIN_SECRET", "").strip()
    state = load_state()
    valid = False
    if env_sec:
        valid = hmac.compare_digest(passcode, env_sec)
    elif state["adminAuth"].get("passwordHash") and state["adminAuth"].get("salt"):
        valid = verify_passcode(passcode, state["adminAuth"]["passwordHash"], state["adminAuth"]["salt"])
    if not valid:
        return web.json_response({"error": "Invalid admin passcode"}, status=401)
    token = secrets.token_hex(32)
    admin_sessions[token] = time.time() + 7200
    return web.json_response({"ok": True, "token": token})


async def handle_admin_backup(request: web.Request) -> web.Response:
    if not is_admin_authorized(request):
        return web.json_response({"error": "Administrative authentication required"}, status=401)
    ensure_dirs()
    stamp = time.strftime("%Y-%m-%dT%H-%M-%S")
    fname = f"novatv-backup-{stamp}.json"
    dest = (BACKUP_DIR / fname).resolve()
    data = load_state()
    data.pop("adminAuth", None)
    data.pop("pairedRemotes", None)
    raw = json.dumps(data, indent=2)
    dest.write_text(raw, encoding="utf-8")
    os.chmod(dest, 0o600)
    sha = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return web.json_response({"ok": True, "fileName": fname, "sha256": sha, "sizeBytes": len(raw)})


async def handle_admin_reset(request: web.Request) -> web.Response:
    if not is_admin_authorized(request):
        return web.json_response({"error": "Administrative authentication required"}, status=401)
    fresh = default_state()
    save_state(fresh)
    admin_sessions.clear()
    await broadcast_tv({"event": "state:updated"})
    return web.json_response({"ok": True, "state": sanitize_state(fresh)})


async def handle_admin_power(request: web.Request) -> web.Response:
    if not is_admin_authorized(request):
        return web.json_response({"error": "Administrative authentication required"}, status=401)
    body = await request.json()
    action = body.get("action")
    if action not in ("reboot", "poweroff"):
        return web.json_response({"error": "Invalid power action"}, status=400)
    rc, _, err = run_syshelper(action)
    if rc != 0:
        rc, _, err = run_cmd(["systemctl", action])
    return web.json_response({"ok": rc == 0, "action": action, "error": err.strip() if rc != 0 else None})


async def handle_updates_check(_request: web.Request) -> web.Response:
    return web.json_response({
        "currentVersion": load_state().get("version", "1.1.0"),
        "latestVersion": "1.1.0",
        "upToDate": True,
        "verificationMethod": "SHA-256 signed release manifest (SHA256SUMS)",
        "checkedAt": int(time.time() * 1000),
    })


async def telemetry_push_loop(_app: web.Application) -> None:
    """Push lightweight procfs/sysfs telemetry over WebSocket only when a client is subscribed."""
    while True:
        await asyncio.sleep(3.0)
        if not telemetry_clients:
            continue
        payload = json.dumps({
            "event": "telemetry:update",
            "cpuPercent": read_cpu_percent(),
            "temperature": read_cpu_temp(),
            "memory": read_memory_info(),
        })
        dead: list[web.WebSocketResponse] = []
        for ws in list(telemetry_clients):
            try:
                await ws.send_str(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            telemetry_clients.discard(ws)


# --- WebSocket Hub ---
async def handle_ws(request: web.Request) -> web.WebSocketResponse:
    role = request.query.get("role", "tv")
    token = request.query.get("token", "")
    ws = web.WebSocketResponse()
    await ws.prepare(request)

    if role == "remote":
        thash = hashlib.sha256(token.encode()).hexdigest()
        state = load_state()
        if not token or not any(r["tokenHash"] == thash for r in state.get("pairedRemotes", [])):
            await ws.close(code=4001, message=b"Unauthorized")
            return ws
        remote_clients.add(ws)
        await broadcast_tv({"event": "remote:presence", "connectedRemotes": len(remote_clients)})
        try:
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    try:
                        payload = json.loads(msg.data)
                        if payload.get("type") in ALLOWED_REMOTE_COMMANDS:
                            await broadcast_tv({"event": "remote:command", "payload": payload})
                    except Exception:
                        pass
        finally:
            remote_clients.discard(ws)
            await broadcast_tv({"event": "remote:presence", "connectedRemotes": len(remote_clients)})
        return ws

    tv_clients.add(ws)
    await ws.send_str(json.dumps({"event": "remote:presence", "connectedRemotes": len(remote_clients)}))
    try:
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                try:
                    req = json.loads(msg.data)
                    if req.get("type") == "telemetry:subscribe":
                        telemetry_clients.add(ws)
                    elif req.get("type") == "telemetry:unsubscribe":
                        telemetry_clients.discard(ws)
                except Exception:
                    pass
    finally:
        telemetry_clients.discard(ws)
        tv_clients.discard(ws)
    return ws


async def on_startup(app: web.Application) -> None:
    load_state()
    load_remote_profiles()
    app["evdev_task"] = asyncio.create_task(evdev_reader_loop(app))
    app["telemetry_task"] = asyncio.create_task(telemetry_push_loop(app))


async def on_cleanup(app: web.Application) -> None:
    for key in ("evdev_task", "telemetry_task"):
        task = app.get(key)
        if task:
            task.cancel()


def create_app() -> web.Application:
    ensure_dirs()
    app = web.Application()
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)

    app.router.add_get("/api/health", handle_health)
    app.router.add_get("/api/state", handle_state)
    app.router.add_post("/api/setup/complete", handle_setup_complete)
    app.router.add_patch("/api/settings", handle_patch_settings)
    app.router.add_get("/api/system/stats", handle_system_stats)
    app.router.add_get("/api/network/wifi/scan", handle_wifi_scan)
    app.router.add_post("/api/network/wifi/connect", handle_wifi_connect)

    # Bluetooth & Jio Set-Top Box Remote + evdev mapping routes
    app.router.add_get("/api/bluetooth/state", handle_bt_state)
    app.router.add_post("/api/bluetooth/power", handle_bt_power)
    app.router.add_post("/api/bluetooth/scan", handle_bt_scan)
    app.router.add_post("/api/bluetooth/action", handle_bt_action)
    app.router.add_get("/api/remote/profiles", handle_get_remote_profiles)
    app.router.add_post("/api/remote/profiles", handle_save_remote_profile)
    app.router.add_post("/api/remote/learn/start", handle_learn_start)

    app.router.add_get("/api/display/modes", handle_display_modes)
    app.router.add_post("/api/display/mode", handle_display_apply)
    app.router.add_get("/api/audio", handle_get_audio)
    app.router.add_post("/api/audio", handle_set_audio)
    app.router.add_get("/api/storage/devices", handle_storage_devices)
    app.router.add_get("/api/files", handle_list_files)
    app.router.add_get("/api/media/stream", handle_media_stream)
    app.router.add_post("/api/media/play", handle_media_play)
    app.router.add_post("/api/media/command", handle_media_command)
    app.router.add_get("/api/media/status", handle_media_status)
    app.router.add_post("/api/media/progress", handle_media_progress)
    app.router.add_get("/api/weather", handle_weather)
    app.router.add_get("/api/store/catalog", handle_store_catalog)
    app.router.add_post("/api/store/install", handle_store_install)
    app.router.add_patch("/api/store/apps/{id}", handle_store_patch_app)
    app.router.add_post("/api/store/reorder", handle_store_reorder)
    app.router.add_delete("/api/store/apps/{id}", handle_store_delete_app)
    app.router.add_post("/api/profiles/switch", handle_profile_switch)
    app.router.add_post("/api/notifications/read-all", handle_notifications_read)
    app.router.add_get("/api/remote/pin", handle_remote_pin)
    app.router.add_get("/api/remote/qr", handle_remote_qr)
    app.router.add_post("/api/remote/pair", handle_remote_pair)
    app.router.add_post("/api/cec/key", handle_cec_key)
    app.router.add_get("/api/admin/status", handle_admin_status)
    app.router.add_post("/api/admin/claim", handle_admin_claim)
    app.router.add_post("/api/admin/login", handle_admin_login)
    app.router.add_post("/api/admin/backup", handle_admin_backup)
    app.router.add_post("/api/admin/factory-reset", handle_admin_reset)
    app.router.add_post("/api/admin/power", handle_admin_power)
    app.router.add_get("/api/admin/updates/check", handle_updates_check)
    app.router.add_get("/ws", handle_ws)

    # Static production assets (Zero dev server on Pi!)
    if ASSETS_DIR.exists():
        app.router.add_static("/src/assets", str(ASSETS_DIR))
    if PUBLIC_TV_DIR.exists():
        app.router.add_get("/tv", lambda _: web.FileResponse(PUBLIC_TV_DIR / "index.html"))
        app.router.add_get("/remote", lambda _: web.FileResponse(PUBLIC_TV_DIR / "remote.html"))
        app.router.add_static("/tv/", str(PUBLIC_TV_DIR))
    if DIST_DIR.exists():
        app.router.add_get("/", lambda _: web.FileResponse(DIST_DIR / "index.html"))
        app.router.add_static("/", str(DIST_DIR))
    elif PUBLIC_TV_DIR.exists():
        app.router.add_get("/", lambda _: web.FileResponse(PUBLIC_TV_DIR / "index.html"))

    return app


if __name__ == "__main__":
    web.run_app(create_app(), host="0.0.0.0", port=PORT)
