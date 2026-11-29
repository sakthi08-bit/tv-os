#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS — Lightweight Chromium Kiosk Launcher
# Runs strictly as unprivileged user 'novatv' on Raspberry Pi Zero 2 W (512 MB RAM).
# Defaults to 720p (1280x720) to keep VideoCore IV framebuffer and Chromium heap lean.

export DISPLAY="${DISPLAY:-:0}"
export HOME="/home/novatv"

# Disable X11 DPMS blanking; NovaTV OS manages its own screensaver
xset s off || true
xset -dpms || true
xset s noblank || true

# Apply saved resolution & Ultra Performance preference (default 720p + Ultra Performance on Pi Zero 2 W)
TARGET_MODE="1280x720"
ULTRA_PERF="true"
STATE_FILE="/var/lib/novatv/novatv-state.json"
if [[ -f "${STATE_FILE}" ]] && command -v jq >/dev/null 2>&1; then
  SAVED_RES="$(jq -r '.resolution // "1280x720"' "${STATE_FILE}" 2>/dev/null || echo "1280x720")"
  if [[ "${SAVED_RES}" =~ ^[0-9]{3,4}x[0-9]{3,4}$ ]]; then
    TARGET_MODE="${SAVED_RES}"
  fi
  ULTRA_PERF="$(jq -r 'if .ultraPerformanceMode == false then "false" else "true" end' "${STATE_FILE}" 2>/dev/null || echo "true")"
fi

HDMI_OUT="$(xrandr --query 2>/dev/null | awk '/ connected/{print $1; exit}' || true)"
if [[ -n "${HDMI_OUT}" ]]; then
  xrandr --output "${HDMI_OUT}" --mode "${TARGET_MODE}" || xrandr --output "${HDMI_OUT}" --auto || true
fi

# Hide mouse cursor unless moved by touchpad
unclutter -idle 2 -root &

# Wait briefly for local Python backend on port 3000
for _ in $(seq 1 30); do
  if curl -sf http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

mkdir -p /tmp/novatv-chromium-cache "${HOME}/.config/chromium/Default"

# Prevent Chromium "Restore pages?" / unclean-shutdown warning infobars after power cuts
PREFS_FILE="${HOME}/.config/chromium/Default/Preferences"
if [[ -f "${PREFS_FILE}" ]] && command -v python3 >/dev/null 2>&1; then
  python3 - "${PREFS_FILE}" << 'PY' || true
import json
import sys
from pathlib import Path

p = Path(sys.argv[1])
try:
    data = json.loads(p.read_text(encoding="utf-8"))
    prof = data.setdefault("profile", {})
    prof["exit_type"] = "Normal"
    prof["exited_cleanly"] = True
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    tmp.replace(p)
except Exception:
    pass
PY
fi

CHROMIUM_FLAGS=(
  --kiosk
  --no-first-run
  --no-default-browser-check
  --noerrdialogs
  --disable-infobars
  --disable-session-crashed-bubble
  --hide-crash-restore-bubble
  --disable-notifications
  --overscroll-history-navigation=0
  --check-for-update-interval=31536000
  --enable-low-end-device-mode
  --renderer-process-limit=1
  --process-per-site
  --js-flags=--max-old-space-size=160
  --disable-smooth-scrolling
  --force-device-scale-factor=1
  --disable-background-networking
  --disable-component-update
  --disable-sync
  --disable-translate
  --disable-extensions
  --disable-default-apps
  --disable-features=TranslateUI,BackForwardCache,AcceptCHFrame,OptimizationHints,MediaRouter
  --disable-dev-shm-usage
  --num-raster-threads=2
  --disk-cache-dir=/tmp/novatv-chromium-cache
  --disk-cache-size=16777216
  --media-cache-size=8388608
)

# Avoid VC4 ANGLE/GLES tile shader stalls in Ultra Performance Mode; keep sandbox strictly intact
if [[ "${ULTRA_PERF}" != "true" ]]; then
  CHROMIUM_FLAGS+=(
    --enable-gpu-rasterization
    --ignore-gpu-blocklist
    --use-gl=angle
    --use-angle=gles
  )
fi

exec chromium "${CHROMIUM_FLAGS[@]}" http://127.0.0.1:3000/tv
