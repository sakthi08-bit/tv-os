#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS — Fast Incremental Update Packager
# Packages compiled frontend assets, Python backend, and service/kiosk configs
# into NovaTV-Update.tar.gz with an OpenSSL ECDSA-signed MANIFEST.json and SHA256SUMS.
# Does NOT invoke pi-gen, QEMU, debootstrap, Docker, or kernel compilation.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
VERSION="${NOVATV_VERSION:-1.1.0}"
OUTPUT_DIR="${OUTPUT_DIR:-${SCRIPT_DIR}}"
BUILD_FRONTEND="${BUILD_FRONTEND:-0}"
PKG_NAME="NovaTV-Update"

START_EPOCH="$(date +%s)"
STAGE_DIR="$(mktemp -d)"
EPHEMERAL_KEY=""

cleanup() {
  if [[ -n "${EPHEMERAL_KEY}" && -f "${EPHEMERAL_KEY}" ]]; then
    rm -f "${EPHEMERAL_KEY}"
  fi
  rm -rf "${STAGE_DIR}"
}
trap cleanup EXIT

mkdir -p "${OUTPUT_DIR}"

if [[ "${BUILD_FRONTEND}" == "1" || ! -d "${REPO_ROOT}/dist" ]]; then
  echo "[1/4] Building Vite production frontend assets..."
  (cd "${REPO_ROOT}" && npm run build)
else
  echo "[1/4] Using compiled Vite production assets in dist/..."
fi

BUNDLE_DIR="${STAGE_DIR}/${PKG_NAME}"
PAYLOAD_DIR="${BUNDLE_DIR}/payload"
mkdir -p \
  "${PAYLOAD_DIR}/public-tv" \
  "${PAYLOAD_DIR}/dist" \
  "${PAYLOAD_DIR}/backend" \
  "${PAYLOAD_DIR}/src/assets/images" \
  "${BUNDLE_DIR}/updates"

echo "[2/4] Staging incremental update payload..."
cp -a "${REPO_ROOT}/public-tv/." "${PAYLOAD_DIR}/public-tv/"
if [[ -d "${REPO_ROOT}/dist" ]]; then
  cp -a "${REPO_ROOT}/dist/." "${PAYLOAD_DIR}/dist/"
fi
cp -a "${REPO_ROOT}/backend/server.py" "${PAYLOAD_DIR}/backend/server.py"
cp -a "${REPO_ROOT}/src/assets/images/"*.webp "${PAYLOAD_DIR}/src/assets/images/"
cp -a "${REPO_ROOT}/kiosk.sh" "${PAYLOAD_DIR}/kiosk.sh"
cp -a "${REPO_ROOT}/novatv-backend.service" "${PAYLOAD_DIR}/novatv-backend.service"
cp -a "${REPO_ROOT}/novatv-kiosk.service" "${PAYLOAD_DIR}/novatv-kiosk.service"

cp -a "${SCRIPT_DIR}/install-novatv-update.sh" "${BUNDLE_DIR}/updates/install-novatv-update.sh"
cp -a "${SCRIPT_DIR}/measure-device-perf.sh" "${BUNDLE_DIR}/updates/measure-device-perf.sh"

chmod 755 \
  "${PAYLOAD_DIR}/kiosk.sh" \
  "${BUNDLE_DIR}/updates/install-novatv-update.sh" \
  "${BUNDLE_DIR}/updates/measure-device-perf.sh"

GIT_COMMIT="${GITHUB_SHA:-}"
if [[ -z "${GIT_COMMIT}" ]] && command -v git >/dev/null 2>&1 && git -C "${REPO_ROOT}" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  GIT_COMMIT="$(git -C "${REPO_ROOT}" rev-parse --short HEAD)"
fi
GIT_COMMIT="${GIT_COMMIT:-local}"

echo "[3/4] Generating MANIFEST.json and ECDSA-P256-SHA256 signatures..."
SIGN_MODE="ephemeral-ci-key"
SIGN_KEY=""
if [[ -n "${NOVATV_SIGNING_PRIVATE_KEY:-}" ]]; then
  EPHEMERAL_KEY="${STAGE_DIR}/signing-priv.pem"
  printf '%s\n' "${NOVATV_SIGNING_PRIVATE_KEY}" > "${EPHEMERAL_KEY}"
  chmod 600 "${EPHEMERAL_KEY}"
  SIGN_KEY="${EPHEMERAL_KEY}"
  SIGN_MODE="configured-secret-key"
elif [[ -n "${NOVATV_SIGNING_KEY_FILE:-}" && -f "${NOVATV_SIGNING_KEY_FILE}" ]]; then
  SIGN_KEY="${NOVATV_SIGNING_KEY_FILE}"
  SIGN_MODE="configured-key-file"
else
  EPHEMERAL_KEY="${STAGE_DIR}/ephemeral-priv.pem"
  openssl ecparam -name prime256v1 -genkey -noout -out "${EPHEMERAL_KEY}"
  chmod 600 "${EPHEMERAL_KEY}"
  SIGN_KEY="${EPHEMERAL_KEY}"
fi

openssl pkey -in "${SIGN_KEY}" -pubout -out "${BUNDLE_DIR}/MANIFEST.pub.pem"

python3 - "${BUNDLE_DIR}" "${VERSION}" "${GIT_COMMIT}" "${SIGN_MODE}" << 'PY'
import datetime
import hashlib
import json
import sys
from pathlib import Path

bundle = Path(sys.argv[1])
version = sys.argv[2]
git_commit = sys.argv[3]
sign_mode = sys.argv[4]

files_map = {}
for target_sub in ("payload", "updates"):
    base = bundle / target_sub
    for fp in sorted(p for p in base.rglob("*") if p.is_file()):
        rel = fp.relative_to(bundle).as_posix()
        files_map[rel] = hashlib.sha256(fp.read_bytes()).hexdigest()

manifest = {
    "package": "NovaTV-Update",
    "version": version,
    "target": "Raspberry Pi Zero 2 W (armhf)",
    "gitCommit": git_commit,
    "builtAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "ultraPerformanceMode": True,
    "chromiumLowMemoryFix": True,
    "chromiumSandbox": "enabled",
    "signatureAlgorithm": "ECDSA-P256-SHA256",
    "signatureMode": sign_mode,
    "preservedPaths": [
        "/etc/NetworkManager/system-connections/*",
        "/etc/wpa_supplicant/*",
        "/var/lib/bluetooth/*",
        "/var/lib/novatv/remote-profiles.json",
        "/var/lib/novatv/novatv-state.json",
        "/var/lib/novatv/media/*",
    ],
    "notes": (
        "Incremental application update: Ultra Performance Mode, cached spatial focus, "
        "zero-blur CSS, 720p WebP wallpapers, evdev/keydown dedup, Chromium low-memory/crash "
        "warning suppression (sandbox preserved), and cgroup MemoryMax=340M tuning."
    ),
    "files": files_map,
}

(bundle / "MANIFEST.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
PY

openssl dgst -sha256 -sign "${SIGN_KEY}" -out "${BUNDLE_DIR}/MANIFEST.json.sig" "${BUNDLE_DIR}/MANIFEST.json"
openssl dgst -sha256 -verify "${BUNDLE_DIR}/MANIFEST.pub.pem" -signature "${BUNDLE_DIR}/MANIFEST.json.sig" "${BUNDLE_DIR}/MANIFEST.json" >/dev/null

ARCHIVE_PATH="${OUTPUT_DIR}/${PKG_NAME}.tar.gz"
SHA_PATH="${ARCHIVE_PATH}.sha256"

echo "[4/4] Archiving ${ARCHIVE_PATH} and writing signed checksums..."
tar -C "${STAGE_DIR}" -czf "${ARCHIVE_PATH}" "${PKG_NAME}"

cp -a "${BUNDLE_DIR}/MANIFEST.json" "${OUTPUT_DIR}/NovaTV-Update.manifest.json"
cp -a "${BUNDLE_DIR}/MANIFEST.json.sig" "${OUTPUT_DIR}/NovaTV-Update.manifest.sig"
cp -a "${BUNDLE_DIR}/MANIFEST.pub.pem" "${OUTPUT_DIR}/NovaTV-Update.pub.pem"

(
  cd "${OUTPUT_DIR}"
  sha256sum "${PKG_NAME}.tar.gz" > "${PKG_NAME}.tar.gz.sha256"
  sha256sum \
    "${PKG_NAME}.tar.gz" \
    "NovaTV-Update.manifest.json" \
    "NovaTV-Update.manifest.sig" \
    "NovaTV-Update.pub.pem" > SHA256SUMS
)

openssl dgst -sha256 -sign "${SIGN_KEY}" -out "${OUTPUT_DIR}/SHA256SUMS.sig" "${OUTPUT_DIR}/SHA256SUMS"
openssl dgst -sha256 -verify "${OUTPUT_DIR}/NovaTV-Update.pub.pem" -signature "${OUTPUT_DIR}/SHA256SUMS.sig" "${OUTPUT_DIR}/SHA256SUMS" >/dev/null

# Immediately remove ephemeral signing key if created
if [[ -n "${EPHEMERAL_KEY}" && -f "${EPHEMERAL_KEY}" ]]; then
  rm -f "${EPHEMERAL_KEY}"
  EPHEMERAL_KEY=""
fi

ELAPSED="$(( $(date +%s) - START_EPOCH ))"
echo ""
echo "Built incremental update bundle in ${ELAPSED}s (${SIGN_MODE}):"
ls -lh "${ARCHIVE_PATH}" "${SHA_PATH}" "${OUTPUT_DIR}/NovaTV-Update.manifest.json" "${OUTPUT_DIR}/NovaTV-Update.manifest.sig" "${OUTPUT_DIR}/SHA256SUMS" "${OUTPUT_DIR}/SHA256SUMS.sig"
cat "${SHA_PATH}"
