#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS — Standalone Performance Update Deployment Script
# Applies novatv-os-perf-update-v1.1.0.tar.gz to an existing NovaTV OS installation
# WITHOUT rebuilding or reflashing the SD card image.
#
# Usage:
#   1) Directly on the Raspberry Pi Zero 2 W:
#      sudo ./deploy-novatv-update.sh [path/to/novatv-os-perf-update-v1.1.0.tar.gz]
#
#   2) Remotely from your workstation via SSH:
#      ./deploy-novatv-update.sh novatv@<pi-ip-or-hostname> [path/to/novatv-os-perf-update-v1.1.0.tar.gz]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_ARCHIVE="${SCRIPT_DIR}/novatv-os-perf-update-v1.1.0.tar.gz"
INSTALL_DIR="/opt/novatv-os"
DATA_DIR="/var/lib/novatv"
STATE_FILE="${DATA_DIR}/novatv-state.json"

usage() {
  cat << 'EOF'
Usage:
  Local on Pi:   sudo ./deploy-novatv-update.sh [ARCHIVE_PATH]
  Remote SSH:    ./deploy-novatv-update.sh <user@host> [ARCHIVE_PATH]
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

# Remote SSH deployment mode when first arg looks like user@host or hostname (not an existing file)
if [[ $# -ge 1 && "${1}" != /* && ! -f "${1}" ]]; then
  TARGET_HOST="${1}"
  ARCHIVE_PATH="${2:-${DEFAULT_ARCHIVE}}"
  SHA_PATH="${ARCHIVE_PATH}.sha256"

  if [[ ! -f "${ARCHIVE_PATH}" ]]; then
    echo "ERROR: Update archive not found at ${ARCHIVE_PATH}" >&2
    exit 1
  fi

  REMOTE_TMP="/tmp/novatv-update-$$"
  echo "Deploying NovaTV OS v1.1.0 update remotely to ${TARGET_HOST}..."
  ssh "${TARGET_HOST}" "mkdir -p '${REMOTE_TMP}'"
  scp "${ARCHIVE_PATH}" "${SCRIPT_DIR}/deploy-novatv-update.sh" "${TARGET_HOST}:${REMOTE_TMP}/"
  if [[ -f "${SHA_PATH}" ]]; then
    scp "${SHA_PATH}" "${TARGET_HOST}:${REMOTE_TMP}/"
  fi
  ssh -t "${TARGET_HOST}" "chmod +x '${REMOTE_TMP}/deploy-novatv-update.sh' && sudo '${REMOTE_TMP}/deploy-novatv-update.sh' '${REMOTE_TMP}/$(basename "${ARCHIVE_PATH}")' && rm -rf '${REMOTE_TMP}'"
  exit 0
fi

# Local deployment mode on the Raspberry Pi
if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: Local deployment must run as root (use: sudo $0 $*)" >&2
  exit 1
fi

ARCHIVE_PATH="${1:-${DEFAULT_ARCHIVE}}"
SHA_PATH="${ARCHIVE_PATH}.sha256"

if [[ ! -f "${ARCHIVE_PATH}" ]]; then
  echo "ERROR: Update archive not found at ${ARCHIVE_PATH}" >&2
  exit 1
fi

if [[ -f "${SHA_PATH}" ]]; then
  echo "Verifying SHA-256 checksum..."
  (cd "$(dirname "${ARCHIVE_PATH}")" && sha256sum -c "$(basename "${SHA_PATH}")")
else
  echo "WARNING: Checksum file ${SHA_PATH} not found; skipping checksum verification."
fi

if [[ ! -d "${INSTALL_DIR}" ]]; then
  echo "ERROR: Existing NovaTV OS installation not found at ${INSTALL_DIR}" >&2
  exit 1
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_ROOT="${DATA_DIR}/backups/pre-v1.1.0-${STAMP}"
mkdir -p "${BACKUP_ROOT}"

echo "Backing up existing ${INSTALL_DIR} and state to ${BACKUP_ROOT}..."
tar -czf "${BACKUP_ROOT}/opt-novatv-os-backup.tar.gz" -C / opt/novatv-os
if [[ -f "${STATE_FILE}" ]]; then
  cp -a "${STATE_FILE}" "${BACKUP_ROOT}/novatv-state.json"
fi

EXTRACT_DIR="$(mktemp -d)"
trap 'rm -rf "${EXTRACT_DIR}"' EXIT

tar -xzf "${ARCHIVE_PATH}" -C "${EXTRACT_DIR}"
PAYLOAD_DIR="$(find "${EXTRACT_DIR}" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
if [[ -z "${PAYLOAD_DIR}" || ! -f "${PAYLOAD_DIR}/backend/server.py" ]]; then
  echo "ERROR: Invalid update archive structure." >&2
  exit 1
fi

echo "Installing updated NovaTV OS runtime files..."
mkdir -p "${INSTALL_DIR}/public-tv" "${INSTALL_DIR}/backend" "${INSTALL_DIR}/src/assets/images" "${INSTALL_DIR}/updates"

cp -a "${PAYLOAD_DIR}/public-tv/." "${INSTALL_DIR}/public-tv/"
cp -a "${PAYLOAD_DIR}/backend/server.py" "${INSTALL_DIR}/backend/server.py"

# Replace heavy 1376x768 JPEGs with 720p WebP assets
rm -f "${INSTALL_DIR}/src/assets/images/novatv_"*.jpg
cp -a "${PAYLOAD_DIR}/src/assets/images/"*.webp "${INSTALL_DIR}/src/assets/images/"

install -m 755 "${PAYLOAD_DIR}/kiosk.sh" "${INSTALL_DIR}/kiosk.sh"
install -m 755 "${PAYLOAD_DIR}/updates/measure-device-perf.sh" "${INSTALL_DIR}/updates/measure-device-perf.sh"

# Update systemd unit definitions if present
if [[ -f "${PAYLOAD_DIR}/novatv-backend.service" ]]; then
  install -m 644 "${PAYLOAD_DIR}/novatv-backend.service" /etc/systemd/system/novatv-backend.service
fi
if [[ -f "${PAYLOAD_DIR}/novatv-kiosk.service" ]]; then
  install -m 644 "${PAYLOAD_DIR}/novatv-kiosk.service" /etc/systemd/system/novatv-kiosk.service
fi

# Migrate persisted user state (enable Ultra Performance Mode, switch .jpg wallpaper to .webp)
if [[ -f "${STATE_FILE}" ]]; then
  python3 - "${STATE_FILE}" << 'PY'
import json
import sys
from pathlib import Path

p = Path(sys.argv[1])
st = json.loads(p.read_text(encoding="utf-8"))
st["version"] = "1.1.0"
st["lowMemoryMode"] = True
st["ultraPerformanceMode"] = True
wp = st.get("wallpaper", "")
if isinstance(wp, str) and wp.endswith(".jpg") and wp.startswith("/src/assets/images/novatv_"):
    st["wallpaper"] = wp[:-4] + ".webp"
tmp = p.with_suffix(".migrated.tmp")
tmp.write_text(json.dumps(st, indent=2), encoding="utf-8")
tmp.replace(p)
PY
fi

if id -u novatv >/dev/null 2>&1; then
  chown -R novatv:novatv "${INSTALL_DIR}" "${DATA_DIR}"
fi

# Clean Chromium disk cache so stale CSS/JS assets are never served
rm -rf /tmp/novatv-chromium-cache/* 2>/dev/null || true

echo "Reloading systemd and restarting NovaTV services..."
systemctl daemon-reload
systemctl restart novatv-backend.service
for _ in $(seq 1 20); do
  if curl -sf http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
systemctl restart novatv-kiosk.service || true

echo ""
echo "Update applied cleanly! Running on-device verification..."
bash "${INSTALL_DIR}/updates/measure-device-perf.sh" || true
