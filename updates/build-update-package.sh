#!/usr/bin/env bash
set -euo pipefail

# Builds a lightweight incremental update tarball (.tar.gz + .sha256)
# for already-flashed NovaTV OS Raspberry Pi Zero 2 W devices.
# Does NOT rebuild the full .img.xz disk image.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
VERSION="1.1.0"
PKG_NAME="novatv-os-perf-update-v${VERSION}"
STAGE_DIR="$(mktemp -d)"
ARCHIVE_PATH="${SCRIPT_DIR}/${PKG_NAME}.tar.gz"
SHA_PATH="${ARCHIVE_PATH}.sha256"

trap 'rm -rf "${STAGE_DIR}"' EXIT

echo "Staging lightweight NovaTV OS v${VERSION} performance update payload..."

mkdir -p "${STAGE_DIR}/${PKG_NAME}/public-tv"
mkdir -p "${STAGE_DIR}/${PKG_NAME}/backend"
mkdir -p "${STAGE_DIR}/${PKG_NAME}/src/assets/images"
mkdir -p "${STAGE_DIR}/${PKG_NAME}/updates"

cp -a "${REPO_ROOT}/public-tv/." "${STAGE_DIR}/${PKG_NAME}/public-tv/"
cp -a "${REPO_ROOT}/backend/server.py" "${STAGE_DIR}/${PKG_NAME}/backend/server.py"
cp -a "${REPO_ROOT}/src/assets/images/"*.webp "${STAGE_DIR}/${PKG_NAME}/src/assets/images/"
cp -a "${REPO_ROOT}/kiosk.sh" "${STAGE_DIR}/${PKG_NAME}/kiosk.sh"
cp -a "${REPO_ROOT}/novatv-backend.service" "${STAGE_DIR}/${PKG_NAME}/novatv-backend.service"
cp -a "${REPO_ROOT}/novatv-kiosk.service" "${STAGE_DIR}/${PKG_NAME}/novatv-kiosk.service"
cp -a "${SCRIPT_DIR}/measure-device-perf.sh" "${STAGE_DIR}/${PKG_NAME}/updates/measure-device-perf.sh"

chmod 755 "${STAGE_DIR}/${PKG_NAME}/kiosk.sh" "${STAGE_DIR}/${PKG_NAME}/updates/measure-device-perf.sh"

cat > "${STAGE_DIR}/${PKG_NAME}/MANIFEST.json" << EOF
{
  "package": "${PKG_NAME}",
  "version": "${VERSION}",
  "target": "Raspberry Pi Zero 2 W (armhf)",
  "notes": "Ultra Performance Mode, cached spatial focus, zero-blur CSS, 720p WebP assets, evdev/keydown dedup, Chromium memory tuning (sandbox preserved)"
}
EOF

tar -C "${STAGE_DIR}" -czf "${ARCHIVE_PATH}" "${PKG_NAME}"
(cd "${SCRIPT_DIR}" && sha256sum "$(basename "${ARCHIVE_PATH}")" > "$(basename "${SHA_PATH}")")

echo "Created update package:"
ls -lh "${ARCHIVE_PATH}" "${SHA_PATH}"
cat "${SHA_PATH}"
