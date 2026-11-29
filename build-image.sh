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
IMG_BASE_NAME="NovaTV-OS-PiZero2W"
LOG_FILE="${DEPLOY_DIR}/build-os.log"
USE_DOCKER="${USE_DOCKER:-auto}"
SKIP_NPM_BUILD="${SKIP_NPM_BUILD:-0}"

mkdir -p "${DEPLOY_DIR}"
: > "${LOG_FILE}"
exec > >(tee -a "${LOG_FILE}") 2>&1

log_section() {
  echo ""
  echo "========================================================================"
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $*"
  echo "========================================================================"
}

log_section "NovaTV OS Build Start"
echo "Host OS: $(uname -srm)"
df -h "${ROOT_DIR}"

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "Error: pi-gen requires a Linux host." >&2
  exit 1
fi

if [[ "${USE_DOCKER}" == "auto" ]]; then
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    USE_DOCKER="1"
  else
    USE_DOCKER="0"
  fi
fi

echo "Build Mode: USE_DOCKER=${USE_DOCKER}"

if [[ "${USE_DOCKER}" != "1" ]] && [[ "${EUID}" -ne 0 ]]; then
  echo "Error: Native pi-gen builds require root (sudo ./build-image.sh)." >&2
  exit 1
fi

if [[ "${USE_DOCKER}" == "1" ]]; then
  for cmd in git docker xz sha256sum qemu-arm-static; do
    if ! command -v "${cmd}" >/dev/null 2>&1; then
      echo "Missing required Docker build dependency: ${cmd}" >&2
      exit 1
    fi
  done
  if ! docker info >/dev/null 2>&1; then
    echo "Error: Docker daemon is not accessible. Run with sudo or add user to docker group." >&2
    exit 1
  fi
else
  for cmd in git debootstrap qemu-arm-static xz losetup kpartx parted sha256sum; do
    if ! command -v "${cmd}" >/dev/null 2>&1; then
      echo "Missing required native build dependency: ${cmd}" >&2
      exit 1
    fi
  done
fi

log_section "[1/5] Preparing static production frontend assets"
cd "${ROOT_DIR}"
if [[ "${SKIP_NPM_BUILD}" == "1" ]] && [[ -d "${ROOT_DIR}/dist" ]]; then
  echo "Using pre-built dist/ frontend bundle (SKIP_NPM_BUILD=1)."
else
  if ! command -v npm >/dev/null 2>&1; then
    echo "Missing required dependency: npm" >&2
    exit 1
  fi
  if [[ -f "${ROOT_DIR}/package-lock.json" ]]; then
    npm ci
  else
    npm install --no-audit --no-fund
  fi
  npm run build
fi

if [[ ! -d "${ROOT_DIR}/public-tv" ]] || [[ ! -f "${ROOT_DIR}/backend/server.py" ]]; then
  echo "Error: Missing required NovaTV OS UI (/public-tv) or backend (/backend/server.py)." >&2
  exit 1
fi

log_section "[2/5] Preparing Raspberry Pi pi-gen (Debian Bookworm ARM32)"
PIGEN_BRANCH="${PIGEN_BRANCH:-bookworm}"
if [[ "${PIGEN_BRANCH}" == "master" ]]; then
  echo "Error: Refusing to use pi-gen 'master' branch for Debian Bookworm ARM32 build. Use PIGEN_BRANCH=bookworm." >&2
  exit 1
fi
if ! git ls-remote --exit-code --heads "${PIGEN_REPO}" "${PIGEN_BRANCH}" >/dev/null 2>&1; then
  echo "Error: Required pi-gen Debian Bookworm ARM32 branch '${PIGEN_BRANCH}' not found on ${PIGEN_REPO}." >&2
  exit 1
fi
echo "Selected pi-gen branch: ${PIGEN_BRANCH} (verified upstream Debian Bookworm ARM32)"

if [[ ! -d "${BUILD_WORK}/pi-gen/.git" ]]; then
  rm -rf "${BUILD_WORK}/pi-gen"
  mkdir -p "${BUILD_WORK}"
  git clone --depth 1 --branch "${PIGEN_BRANCH}" "${PIGEN_REPO}" "${BUILD_WORK}/pi-gen"
else
  git -C "${BUILD_WORK}/pi-gen" fetch --depth 1 origin "${PIGEN_BRANCH}"
  git -C "${BUILD_WORK}/pi-gen" checkout -B "${PIGEN_BRANCH}" FETCH_HEAD
fi

PIGEN_DIR="${BUILD_WORK}/pi-gen"
echo "pi-gen HEAD commit: $(git -C "${PIGEN_DIR}" rev-parse --short HEAD)"

log_section "[3/5] Installing NovaTV OS config, packages, systemd units, and Python backend"
cp "${ROOT_DIR}/config" "${PIGEN_DIR}/config"
EPHEMERAL_BUILD_PASS="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)"
sed -i "s|^FIRST_USER_PASS=.*|FIRST_USER_PASS=\"${EPHEMERAL_BUILD_PASS}\"|" "${PIGEN_DIR}/config"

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
cat > "${PIGEN_DIR}/stage-novatv/EXPORT_IMAGE" << 'EXP'
IMG_SUFFIX=""
EXP

chmod +x "${PIGEN_DIR}/stage-novatv/prerun.sh"
find "${PIGEN_DIR}/stage-novatv" -name "*.sh" -exec chmod +x {} +
chmod +x "${PIGEN_DIR}/stage-novatv/02-novatv-app/files/novatv-syshelper"
chmod +x "${PIGEN_DIR}/stage-novatv/02-novatv-app/files/novatv-cec-bridge.py"

if [[ "${PREPARE_ONLY:-0}" == "1" ]]; then
  log_section "Preparation Complete (PREPARE_ONLY=1)"
  ls -la "${PIGEN_DIR}"
  ls -laR "${PIGEN_DIR}/stage-novatv"
  exit 0
fi

echo "Registered binfmt handlers:"
ls -la /proc/sys/fs/binfmt_misc/ 2>/dev/null || true

mkdir -p "${BUILD_WORK}/work" "${PIGEN_DIR}/deploy"
CONTAINER_NAME="${CONTAINER_NAME:-novatv_pigen_work}"

capture_container_logs_on_err() {
  local rc=$?
  if [[ ${rc} -ne 0 ]]; then
    echo "=== Build failed with exit code ${rc} ==="
    if [[ "${USE_DOCKER}" == "1" ]] && command -v docker >/dev/null 2>&1; then
      docker logs "${CONTAINER_NAME}" 2>&1 | tail -n 200 || true
    fi
    if [[ -f "${BUILD_WORK}/work/${IMG_BASE_NAME}/build.log" ]]; then
      echo "=== Tail of pi-gen work/${IMG_BASE_NAME}/build.log ==="
      tail -n 150 "${BUILD_WORK}/work/${IMG_BASE_NAME}/build.log" || true
      cp -f "${BUILD_WORK}/work/${IMG_BASE_NAME}/build.log" "${DEPLOY_DIR}/pigen-internal-build.log" || true
    fi
  fi
  if [[ "${USE_DOCKER}" == "1" ]] && command -v docker >/dev/null 2>&1 && [[ "${PRESERVE_CONTAINER:-0}" != "1" ]]; then
    docker rm -f "${CONTAINER_NAME}" >/dev/null 2>&1 || true
  fi
  return "${rc}"
}
trap capture_container_logs_on_err EXIT

log_section "[4/5] Running official Debian-based pi-gen build"
cd "${PIGEN_DIR}"
rm -rf "${PIGEN_DIR}/deploy"
mkdir -p "${PIGEN_DIR}/deploy"

if [[ "${USE_DOCKER}" == "1" ]]; then
  docker rm -f "${CONTAINER_NAME}" >/dev/null 2>&1 || true

  QEMU_ARM_PATH="$(command -v qemu-arm-static)"
  if [[ ! -f /proc/sys/fs/binfmt_misc/register ]]; then
    mount binfmt_misc -t binfmt_misc /proc/sys/fs/binfmt_misc || true
  fi
  if ! grep -q "^interpreter ${QEMU_ARM_PATH}" /proc/sys/fs/binfmt_misc/qemu-arm* 2>/dev/null; then
    echo ":qemu-arm-rpi:M::\x7fELF\x01\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\x28\x00:\xff\xff\xff\xff\xff\xff\xff\x00\xff\xff\xff\xff\xff\xff\xff\xff\xfe\xff\xff\xff:${QEMU_ARM_PATH}:F" > /proc/sys/fs/binfmt_misc/register 2>/dev/null || true
  fi

  case "$(uname -m)" in
    x86_64|aarch64) BASE_IMAGE="i386/debian:bookworm" ;;
    *) BASE_IMAGE="debian:bookworm" ;;
  esac

  echo "Building official pi-gen container image (BASE_IMAGE=${BASE_IMAGE})..."
  docker build --build-arg "BASE_IMAGE=${BASE_IMAGE}" -t novatv-pigen "${PIGEN_DIR}"

  GIT_HASH="$(git -C "${PIGEN_DIR}" rev-parse HEAD)"
  echo "Running novatv-pigen container with mounted deploy and work volumes..."
  docker run \
    --name "${CONTAINER_NAME}" \
    --privileged \
    -v "${PIGEN_DIR}/deploy:/pi-gen/deploy" \
    -v "${BUILD_WORK}/work:/pi-gen/work" \
    -v "${PIGEN_DIR}/config:/config:ro" \
    -e "GIT_HASH=${GIT_HASH}" \
    novatv-pigen \
    bash -e -o pipefail -c "
      dpkg-reconfigure qemu-user-static
      (mount binfmt_misc -t binfmt_misc /proc/sys/fs/binfmt_misc || true)
      cd /pi-gen
      ./build.sh -c /config
      rsync -av work/*/build.log /pi-gen/deploy/ || true
    "
else
  chmod +x ./build.sh
  ./build.sh
fi

log_section "[5/5] Exporting ${IMG_BASE_NAME}.img.xz and SHA256SUMS"
echo "pi-gen deploy directory contents:"
ls -lh "${PIGEN_DIR}/deploy" || true

RAW_XZ="$(find "${PIGEN_DIR}/deploy" -maxdepth 2 -type f -name "*.img.xz" | head -n 1 || true)"
RAW_IMG="$(find "${PIGEN_DIR}/deploy" -maxdepth 2 -type f -name "*.img" | head -n 1 || true)"
RAW_ZIP="$(find "${PIGEN_DIR}/deploy" -maxdepth 2 -type f -name "*.zip" | head -n 1 || true)"

if [[ -n "${RAW_XZ}" ]]; then
  echo "Copying pre-compressed image: ${RAW_XZ}"
  cp -f "${RAW_XZ}" "${DEPLOY_DIR}/${IMG_BASE_NAME}.img.xz"
elif [[ -n "${RAW_IMG}" ]]; then
  echo "Compressing raw image with xz: ${RAW_IMG}"
  xz -T0 -6 -c "${RAW_IMG}" > "${DEPLOY_DIR}/${IMG_BASE_NAME}.img.xz"
elif [[ -n "${RAW_ZIP}" ]]; then
  echo "Re-compressing zip archive to .img.xz: ${RAW_ZIP}"
  TMP_UNZIP="$(mktemp -d)"
  unzip -o "${RAW_ZIP}" -d "${TMP_UNZIP}"
  EXTRACTED_IMG="$(find "${TMP_UNZIP}" -type f -name "*.img" | head -n 1 || true)"
  if [[ -z "${EXTRACTED_IMG}" ]]; then
    echo "Error: Zip archive ${RAW_ZIP} did not contain a .img file." >&2
    rm -rf "${TMP_UNZIP}"
    exit 1
  fi
  xz -T0 -6 -c "${EXTRACTED_IMG}" > "${DEPLOY_DIR}/${IMG_BASE_NAME}.img.xz"
  rm -rf "${TMP_UNZIP}"
else
  echo "Error: No image artifact (.img.xz, .img, or .zip) found in ${PIGEN_DIR}/deploy" >&2
  exit 1
fi

echo "Verifying compressed image integrity (xz -t)..."
xz -t "${DEPLOY_DIR}/${IMG_BASE_NAME}.img.xz"

cd "${DEPLOY_DIR}"
sha256sum "${IMG_BASE_NAME}.img.xz" > SHA256SUMS

log_section "Build Complete"
df -h "${ROOT_DIR}"
ls -lh "${DEPLOY_DIR}"
cat "${DEPLOY_DIR}/SHA256SUMS"
