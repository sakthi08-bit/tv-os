#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS — Automated Raspberry Pi Zero 2 W Disk Image Builder
# Base: Official Raspberry Pi pi-gen (32-bit ARM Bookworm Lite)
# Outputs in deploy/:
#   - NovaTV-OS-PiZero2W.img.xz
#   - SHA256SUMS
#   - build-os.log

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_WORK="${ROOT_DIR}/.pigen-work"
DEPLOY_DIR="${ROOT_DIR}/deploy"
PIGEN_REPO="https://github.com/RPi-Distro/pi-gen.git"
PIGEN_BRANCH="${PIGEN_BRANCH:-bookworm}"
IMG_BASE_NAME="NovaTV-OS-PiZero2W"
LOG_FILE="${DEPLOY_DIR}/build-os.log"

mkdir -p "${DEPLOY_DIR}"
exec > >(tee -a "${LOG_FILE}") 2>&1

echo "=== NovaTV OS Build Start ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ==="

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "Error: pi-gen requires a Debian or Ubuntu Linux host." >&2
  exit 1
fi

if [[ "${EUID}" -ne 0 ]]; then
  echo "Error: Run as root (sudo ./build-image.sh) for debootstrap and loop mounts." >&2
  exit 1
fi

for cmd in git debootstrap qemu-arm-static xz losetup kpartx parted sha256sum npm; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo "Missing required build dependency: ${cmd}" >&2
    exit 1
  fi
done

echo "[1/5] Compiling static production frontend assets (no dev server on Raspberry Pi)..."
cd "${ROOT_DIR}"
npm ci
npm run build

echo "[2/5] Preparing Raspberry Pi pi-gen (${PIGEN_BRANCH})..."
if [[ ! -d "${BUILD_WORK}/pi-gen" ]]; then
  mkdir -p "${BUILD_WORK}"
  git clone --depth 1 --branch "${PIGEN_BRANCH}" "${PIGEN_REPO}" "${BUILD_WORK}/pi-gen"
else
  git -C "${BUILD_WORK}/pi-gen" pull --ff-only || true
fi

PIGEN_DIR="${BUILD_WORK}/pi-gen"

echo "[3/5] Installing NovaTV OS config, packages, systemd units, and Python backend..."
cp "${ROOT_DIR}/config" "${PIGEN_DIR}/config"
rm -rf "${PIGEN_DIR}/stage-novatv"
cp -r "${ROOT_DIR}/stage-novatv" "${PIGEN_DIR}/stage-novatv"
cp "${ROOT_DIR}/packages" "${PIGEN_DIR}/stage-novatv/00-packages/00-packages"

PAYLOAD_DIR="${PIGEN_DIR}/stage-novatv/02-novatv-app/files/opt/novatv-os"
mkdir -p "${PAYLOAD_DIR}/backend" "${PAYLOAD_DIR}/public-tv" "${PAYLOAD_DIR}/src/assets"
cp -r "${ROOT_DIR}/backend/." "${PAYLOAD_DIR}/backend/"
cp -r "${ROOT_DIR}/public-tv/." "${PAYLOAD_DIR}/public-tv/"
if [[ -d "${ROOT_DIR}/dist" ]]; then
  mkdir -p "${PAYLOAD_DIR}/dist"
  cp -r "${ROOT_DIR}/dist/." "${PAYLOAD_DIR}/dist/"
fi
if [[ -d "${ROOT_DIR}/src/assets" ]]; then
  cp -r "${ROOT_DIR}/src/assets/." "${PAYLOAD_DIR}/src/assets/"
fi

mkdir -p "${PIGEN_DIR}/stage-novatv/01-sys-tweaks/files"
cp "${ROOT_DIR}/os-build/boot/config.txt" "${PIGEN_DIR}/stage-novatv/01-sys-tweaks/files/config.txt"
cp "${ROOT_DIR}/os-build/boot/cmdline.txt" "${PIGEN_DIR}/stage-novatv/01-sys-tweaks/files/cmdline.txt"

mkdir -p "${PIGEN_DIR}/stage-novatv/02-novatv-app/files"
cp "${ROOT_DIR}/os-build/scripts/novatv-syshelper.sh" "${PIGEN_DIR}/stage-novatv/02-novatv-app/files/novatv-syshelper"
cp "${ROOT_DIR}/os-build/scripts/novatv-cec-bridge.py" "${PIGEN_DIR}/stage-novatv/02-novatv-app/files/novatv-cec-bridge.py"
cp "${ROOT_DIR}/first-boot.sh" "${PIGEN_DIR}/stage-novatv/02-novatv-app/files/first-boot.sh"
cp "${ROOT_DIR}/kiosk.sh" "${PIGEN_DIR}/stage-novatv/02-novatv-app/files/kiosk.sh"

mkdir -p "${PIGEN_DIR}/stage-novatv/03-kiosk-services/files"
cp "${ROOT_DIR}/novatv-backend.service" "${PIGEN_DIR}/stage-novatv/03-kiosk-services/files/novatv-backend.service"
cp "${ROOT_DIR}/novatv-kiosk.service" "${PIGEN_DIR}/stage-novatv/03-kiosk-services/files/novatv-kiosk.service"

# Export only Lite base + stage-novatv (no desktop stages 3-5)
rm -f "${PIGEN_DIR}/stage2/EXPORT_IMAGE" "${PIGEN_DIR}/stage3/EXPORT_IMAGE" "${PIGEN_DIR}/stage4/EXPORT_IMAGE" "${PIGEN_DIR}/stage5/EXPORT_IMAGE"
touch "${PIGEN_DIR}/stage-novatv/EXPORT_IMAGE"

chmod +x "${PIGEN_DIR}/stage-novatv/prerun.sh"
find "${PIGEN_DIR}/stage-novatv" -name "*.sh" -exec chmod +x {} +

echo "[4/5] Running pi-gen build..."
cd "${PIGEN_DIR}"
./build.sh

echo "[5/5] Exporting ${IMG_BASE_NAME}.img.xz and SHA256SUMS..."
RAW_XZ="$(find "${PIGEN_DIR}/deploy" -maxdepth 1 -name "*.img.xz" | head -n 1 || true)"
RAW_IMG="$(find "${PIGEN_DIR}/deploy" -maxdepth 1 -name "*.img" | head -n 1 || true)"

if [[ -n "${RAW_XZ}" ]]; then
  cp "${RAW_XZ}" "${DEPLOY_DIR}/${IMG_BASE_NAME}.img.xz"
elif [[ -n "${RAW_IMG}" ]]; then
  xz -T0 -6 -c "${RAW_IMG}" > "${DEPLOY_DIR}/${IMG_BASE_NAME}.img.xz"
else
  echo "Error: No image artifact found in ${PIGEN_DIR}/deploy" >&2
  exit 1
fi

cd "${DEPLOY_DIR}"
sha256sum "${IMG_BASE_NAME}.img.xz" > SHA256SUMS

echo "=== Build Complete ==="
ls -lh "${DEPLOY_DIR}"
