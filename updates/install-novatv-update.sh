#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS — On-Device Incremental Installer & Rollback Tool
# Runs on an existing Raspberry Pi Zero 2 W NovaTV OS installation without reflashing.
# - Cryptographically verifies NovaTV-Update.tar.gz (SHA-256 + ECDSA MANIFEST.json.sig + per-file hashes)
# - Creates rollback snapshot before touching any file
# - Installs ONLY changed runtime/config files
# - Preserves Wi-Fi credentials, Bluetooth pairings, Jio remote mappings, user settings & apps
# - Clears Chromium cache & restarts ONLY affected systemd services (auto-rollback if backend fails health check)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARCHIVE_PATH=""
ROLLBACK_MODE=0
ROLLBACK_TARGET="latest"
LIST_BACKUPS=0
ROOT_DIR="/"
SKIP_SYSTEMD=0
AUTO_ROLLBACK_ON_FAIL=1

usage() {
  cat << 'EOF'
NovaTV OS Incremental Installer & Rollback

Usage:
  Install / Update:
    sudo bash install-novatv-update.sh [PATH_TO_NovaTV-Update.tar.gz] [--root DIR] [--skip-systemd]

  Rollback to previous snapshot:
    sudo bash install-novatv-update.sh --rollback [latest|<snapshot-name>] [--root DIR] [--skip-systemd]

  List rollback snapshots:
    sudo bash install-novatv-update.sh --list-backups [--root DIR]
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --rollback)
      ROLLBACK_MODE=1
      if [[ $# -ge 2 && "${2}" != --* ]]; then
        ROLLBACK_TARGET="${2}"
        shift 2
      else
        shift 1
      fi
      ;;
    --list-backups)
      LIST_BACKUPS=1
      shift 1
      ;;
    --root)
      if [[ $# -lt 2 ]]; then
        echo "ERROR: --root requires a directory argument" >&2
        exit 1
      fi
      ROOT_DIR="${2}"
      shift 2
      ;;
    --skip-systemd)
      SKIP_SYSTEMD=1
      shift 1
      ;;
    --no-auto-rollback)
      AUTO_ROLLBACK_ON_FAIL=0
      shift 1
      ;;
    -*)
      echo "ERROR: Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -z "${ARCHIVE_PATH}" ]]; then
        ARCHIVE_PATH="$1"
      else
        echo "ERROR: Unexpected argument: $1" >&2
        exit 1
      fi
      shift 1
      ;;
  esac
done

if [[ "${ROOT_DIR}" == "/" ]]; then
  ROOT_PREFIX=""
  if [[ "$(id -u)" -ne 0 && "${LIST_BACKUPS}" -eq 0 ]]; then
    echo "ERROR: Must run as root on the Raspberry Pi (use: sudo bash $0 $*)" >&2
    exit 1
  fi
else
  ROOT_PREFIX="${ROOT_DIR%/}"
fi

INSTALL_DIR="${ROOT_PREFIX}/opt/novatv-os"
SYSTEMD_DIR="${ROOT_PREFIX}/etc/systemd/system"
DATA_DIR="${ROOT_PREFIX}/var/lib/novatv"
STATE_FILE="${DATA_DIR}/novatv-state.json"
REMOTE_PROFILES_FILE="${DATA_DIR}/remote-profiles.json"
BACKUP_BASE="${DATA_DIR}/backups"
PINNED_PUBKEY="${ROOT_PREFIX}/etc/novatv/update-signing-pub.pem"

list_backups() {
  if [[ ! -d "${BACKUP_BASE}" ]]; then
    echo "No rollback backups found in ${BACKUP_BASE}."
    return 0
  fi
  echo "Available NovaTV OS rollback snapshots in ${BACKUP_BASE}:"
  find "${BACKUP_BASE}" -mindepth 1 -maxdepth 1 -type d -name 'rollback-*' | sort -r | while read -r snap; do
    local name
    name="$(basename "${snap}")"
    if [[ -L "${BACKUP_BASE}/latest-rollback" && "$(readlink -f "${BACKUP_BASE}/latest-rollback")" == "$(readlink -f "${snap}")" ]]; then
      echo "  * ${name} (latest)"
    else
      echo "  - ${name}"
    fi
  done
}

restart_services_selective() {
  local need_daemon_reload="$1"
  local restart_backend="$2"
  local restart_kiosk="$3"

  if [[ "${SKIP_SYSTEMD}" -eq 1 ]]; then
    echo "[systemd] --skip-systemd set; would run: daemon-reload=${need_daemon_reload}, restart-backend=${restart_backend}, restart-kiosk=${restart_kiosk}"
    return 0
  fi

  if ! command -v systemctl >/dev/null 2>&1; then
    echo "WARNING: systemctl not found; skipping service restarts."
    return 0
  fi

  if [[ "${need_daemon_reload}" -eq 1 ]]; then
    echo "[systemd] Reloading unit definitions..."
    systemctl daemon-reload
  fi

  if [[ "${restart_backend}" -eq 1 ]]; then
    echo "[systemd] Restarting novatv-backend.service..."
    systemctl restart novatv-backend.service
    local healthy=0
    for _ in $(seq 1 30); do
      if curl -sf http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
        healthy=1
        break
      fi
      sleep 0.5
    done
    if [[ "${healthy}" -ne 1 ]]; then
      echo "ERROR: novatv-backend.service failed health check after restart!" >&2
      return 1
    fi
    echo "[systemd] novatv-backend.service healthy."
  else
    echo "[systemd] Backend unchanged; keeping novatv-backend.service running uninterrupted."
  fi

  if [[ "${restart_kiosk}" -eq 1 ]]; then
    echo "[systemd] Restarting novatv-kiosk.service..."
    systemctl restart novatv-kiosk.service || true
  else
    echo "[systemd] Kiosk/UI unchanged; keeping novatv-kiosk.service running uninterrupted."
  fi

  return 0
}

perform_rollback() {
  local target_spec="$1"
  local snap_dir=""

  if [[ "${target_spec}" == "latest" ]]; then
    if [[ -L "${BACKUP_BASE}/latest-rollback" || -d "${BACKUP_BASE}/latest-rollback" ]]; then
      snap_dir="$(readlink -f "${BACKUP_BASE}/latest-rollback")"
    else
      snap_dir="$(find "${BACKUP_BASE}" -mindepth 1 -maxdepth 1 -type d -name 'rollback-*' | sort -r | head -n 1 || true)"
    fi
  elif [[ -d "${target_spec}" ]]; then
    snap_dir="${target_spec}"
  else
    snap_dir="${BACKUP_BASE}/${target_spec}"
  fi

  if [[ -z "${snap_dir}" || ! -d "${snap_dir}" || ! -f "${snap_dir}/opt-novatv-os.tar.gz" ]]; then
    echo "ERROR: Rollback snapshot not found for '${target_spec}'." >&2
    list_backups >&2 || true
    exit 1
  fi

  echo "Rolling back NovaTV OS to snapshot: $(basename "${snap_dir}")"
  echo "(Preserving Wi-Fi credentials, Bluetooth pairings, and Jio remote profiles)"

  rm -rf "${INSTALL_DIR}"
  mkdir -p "${ROOT_PREFIX}/opt"
  tar -xzf "${snap_dir}/opt-novatv-os.tar.gz" -C "${ROOT_PREFIX}/opt"

  if [[ -f "${snap_dir}/novatv-state.json" ]]; then
    mkdir -p "${DATA_DIR}"
    cp -a "${snap_dir}/novatv-state.json" "${STATE_FILE}"
  fi

  local systemd_changed=0
  for unit in novatv-backend.service novatv-kiosk.service; do
    if [[ -f "${snap_dir}/systemd/${unit}" ]]; then
      mkdir -p "${SYSTEMD_DIR}"
      install -m 644 "${snap_dir}/systemd/${unit}" "${SYSTEMD_DIR}/${unit}"
      systemd_changed=1
    fi
  done

  if [[ "${ROOT_DIR}" == "/" ]] && id -u novatv >/dev/null 2>&1; then
    chown -R novatv:novatv "${INSTALL_DIR}" "${DATA_DIR}"
  fi

  if [[ "${ROOT_DIR}" == "/" ]]; then
    rm -rf /tmp/novatv-chromium-cache/* 2>/dev/null || true
  fi

  restart_services_selective "${systemd_changed}" 1 1
  echo "Rollback complete! Restored $(basename "${snap_dir}")."
}

if [[ "${LIST_BACKUPS}" -eq 1 ]]; then
  list_backups
  exit 0
fi

if [[ "${ROLLBACK_MODE}" -eq 1 ]]; then
  perform_rollback "${ROLLBACK_TARGET}"
  exit 0
fi

# Resolve default archive path
if [[ -z "${ARCHIVE_PATH}" ]]; then
  if [[ -f "${SCRIPT_DIR}/NovaTV-Update.tar.gz" ]]; then
    ARCHIVE_PATH="${SCRIPT_DIR}/NovaTV-Update.tar.gz"
  elif [[ -f "./NovaTV-Update.tar.gz" ]]; then
    ARCHIVE_PATH="./NovaTV-Update.tar.gz"
  else
    echo "ERROR: Could not locate NovaTV-Update.tar.gz. Pass path as first argument." >&2
    usage >&2
    exit 1
  fi
fi

if [[ ! -f "${ARCHIVE_PATH}" ]]; then
  echo "ERROR: Update archive not found at ${ARCHIVE_PATH}" >&2
  exit 1
fi

if [[ ! -d "${INSTALL_DIR}" ]]; then
  echo "ERROR: Existing NovaTV OS installation not found at ${INSTALL_DIR}" >&2
  exit 1
fi

# 1. Verify archive checksum if sidecar exists
ARCHIVE_DIR="$(cd "$(dirname "${ARCHIVE_PATH}")" && pwd)"
ARCHIVE_NAME="$(basename "${ARCHIVE_PATH}")"
if [[ -f "${ARCHIVE_PATH}.sha256" ]]; then
  echo "[1/6] Verifying archive SHA-256 checksum..."
  (cd "${ARCHIVE_DIR}" && sha256sum -c "$(basename "${ARCHIVE_PATH}.sha256")")
elif [[ -f "${ARCHIVE_DIR}/SHA256SUMS" ]]; then
  echo "[1/6] Verifying archive against SHA256SUMS..."
  (cd "${ARCHIVE_DIR}" && grep -F " ${ARCHIVE_NAME}" SHA256SUMS | sha256sum -c -)
else
  echo "[1/6] No external .sha256 sidecar found; verifying signed manifest inside bundle..."
fi

EXTRACT_DIR="$(mktemp -d)"
trap 'rm -rf "${EXTRACT_DIR}"' EXIT

tar -xzf "${ARCHIVE_PATH}" -C "${EXTRACT_DIR}"
BUNDLE_DIR="$(find "${EXTRACT_DIR}" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
if [[ -z "${BUNDLE_DIR}" || ! -f "${BUNDLE_DIR}/MANIFEST.json" || ! -f "${BUNDLE_DIR}/MANIFEST.json.sig" ]]; then
  echo "ERROR: Invalid NovaTV-Update archive (missing MANIFEST.json or MANIFEST.json.sig)." >&2
  exit 1
fi

# 2. Cryptographic signature & per-file manifest verification
echo "[2/6] Verifying signed MANIFEST.json and per-file SHA-256 digests..."
VERIFY_KEY=""
if [[ -f "${PINNED_PUBKEY}" ]]; then
  VERIFY_KEY="${PINNED_PUBKEY}"
  echo "  Using device-pinned public key: ${PINNED_PUBKEY}"
elif [[ -f "${BUNDLE_DIR}/MANIFEST.pub.pem" ]]; then
  VERIFY_KEY="${BUNDLE_DIR}/MANIFEST.pub.pem"
  echo "  Using bundle public key: MANIFEST.pub.pem"
else
  echo "ERROR: No public key available to verify MANIFEST.json.sig." >&2
  exit 1
fi

if ! openssl dgst -sha256 -verify "${VERIFY_KEY}" -signature "${BUNDLE_DIR}/MANIFEST.json.sig" "${BUNDLE_DIR}/MANIFEST.json" >/dev/null 2>&1; then
  echo "ERROR: Signature verification FAILED for MANIFEST.json! Aborting without modifying system." >&2
  exit 1
fi

TARGET_VERSION="$(python3 - "${BUNDLE_DIR}" << 'PY'
import hashlib
import json
import sys
from pathlib import Path

bundle = Path(sys.argv[1]).resolve()
manifest = json.loads((bundle / "MANIFEST.json").read_text(encoding="utf-8"))

if manifest.get("package") != "NovaTV-Update":
    raise SystemExit(f"ERROR: Unexpected package name: {manifest.get('package')}")

files = manifest.get("files")
if not isinstance(files, dict) or not files:
    raise SystemExit("ERROR: Manifest contains no file entries.")

for rel, expected_hash in files.items():
    target = (bundle / rel).resolve()
    if bundle not in target.parents or target.is_symlink() or not target.is_file():
        raise SystemExit(f"ERROR: Missing or unsafe file in update bundle: {rel}")
    actual_hash = hashlib.sha256(target.read_bytes()).hexdigest()
    if actual_hash != expected_hash:
        raise SystemExit(f"ERROR: Digest mismatch for {rel}: expected {expected_hash}, got {actual_hash}")

print(manifest.get("version", "1.1.0"))
PY
)"

echo "  Verified signed NovaTV-Update v${TARGET_VERSION}."

# 3. Pre-scan which files differ (read-only) so idempotent runs don't overwrite latest-rollback
echo "[3/6] Comparing update payload against existing installation..."
PAYLOAD_DIR="${BUNDLE_DIR}/payload"

file_sha256() {
  sha256sum "$1" | awk '{print $1}'
}

PLAN_ENTRIES=()
STALE_REMOVALS=()
NEED_STATE_MIGRATION=0

plan_file() {
  local src="$1"
  local dst="$2"
  local mode="$3"
  local category="$4"

  if [[ ! -f "${src}" ]]; then
    return 0
  fi

  local src_hash dst_hash=""
  src_hash="$(file_sha256 "${src}")"
  if [[ -f "${dst}" ]]; then
    dst_hash="$(file_sha256 "${dst}")"
  fi

  if [[ "${src_hash}" != "${dst_hash}" ]]; then
    PLAN_ENTRIES+=("${src}|${dst}|${mode}|${category}")
  fi
}

plan_dir() {
  local src_dir="$1"
  local dst_dir="$2"
  local category="$3"

  if [[ ! -d "${src_dir}" ]]; then
    return 0
  fi

  while IFS= read -r -d '' src_file; do
    local rel="${src_file#${src_dir}/}"
    local mode="644"
    [[ -x "${src_file}" ]] && mode="755"
    plan_file "${src_file}" "${dst_dir}/${rel}" "${mode}" "${category}"
  done < <(find "${src_dir}" -type f -print0 | sort -z)

  if [[ -d "${dst_dir}" ]]; then
    while IFS= read -r -d '' dst_file; do
      local rel="${dst_file#${dst_dir}/}"
      if [[ ! -f "${src_dir}/${rel}" ]]; then
        STALE_REMOVALS+=("${dst_file}|${category}")
      fi
    done < <(find "${dst_dir}" -type f -print0)
  fi
}

plan_dir "${PAYLOAD_DIR}/public-tv" "${INSTALL_DIR}/public-tv" "ui"
if [[ -d "${PAYLOAD_DIR}/dist" ]]; then
  plan_dir "${PAYLOAD_DIR}/dist" "${INSTALL_DIR}/dist" "ui"
fi
plan_dir "${PAYLOAD_DIR}/src/assets/images" "${INSTALL_DIR}/src/assets/images" "ui"
if [[ -d "${INSTALL_DIR}/src/assets/images" ]]; then
  while IFS= read -r -d '' old_jpg; do
    STALE_REMOVALS+=("${old_jpg}|ui")
  done < <(find "${INSTALL_DIR}/src/assets/images" -maxdepth 1 -type f -name 'novatv_*.jpg' -print0 2>/dev/null)
fi

plan_file "${PAYLOAD_DIR}/backend/server.py" "${INSTALL_DIR}/backend/server.py" "644" "backend"
plan_file "${PAYLOAD_DIR}/kiosk.sh" "${INSTALL_DIR}/kiosk.sh" "755" "kiosk"
plan_file "${BUNDLE_DIR}/updates/measure-device-perf.sh" "${INSTALL_DIR}/updates/measure-device-perf.sh" "755" "tools"
plan_file "${BUNDLE_DIR}/updates/install-novatv-update.sh" "${INSTALL_DIR}/updates/install-novatv-update.sh" "755" "tools"
plan_file "${PAYLOAD_DIR}/novatv-backend.service" "${SYSTEMD_DIR}/novatv-backend.service" "644" "systemd"
plan_file "${PAYLOAD_DIR}/novatv-kiosk.service" "${SYSTEMD_DIR}/novatv-kiosk.service" "644" "systemd"

if [[ -f "${STATE_FILE}" ]]; then
  NEED_STATE_MIGRATION="$(python3 - "${STATE_FILE}" "${TARGET_VERSION}" << 'PY'
import json, sys
from pathlib import Path
st = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
target_ver = sys.argv[2]
prev_ver = str(st.get("version") or "1.0.0")
wp = st.get("wallpaper", "")
needs = (
    st.get("version") != target_ver
    or st.get("lowMemoryMode") is not True
    or (("ultraPerformanceMode" not in st or prev_ver.startswith("1.0.")) and st.get("ultraPerformanceMode") is not True)
    or (isinstance(wp, str) and wp.endswith(".jpg") and wp.startswith("/src/assets/images/novatv_"))
)
print("1" if needs else "0")
PY
)"
fi

PLANNED_FILE_CHANGES=$(( ${#PLAN_ENTRIES[@]} + ${#STALE_REMOVALS[@]} ))
if [[ "${PLANNED_FILE_CHANGES}" -eq 0 && "${NEED_STATE_MIGRATION}" -eq 0 ]]; then
  echo "  Changed files: 0 (ui=0, backend=0, kiosk=0, systemd=0)"
  echo "[4/6] System already matches NovaTV-Update v${TARGET_VERSION}; no backup or file changes needed."
  echo "[5/6] State already at v${TARGET_VERSION}."
  echo "[6/6] Restarting affected services..."
  restart_services_selective 0 0 0
  echo ""
  echo "NovaTV OS is already up to date (v${TARGET_VERSION}); 0 services restarted."
  exit 0
fi

# 4. Create rollback snapshot before modifying files
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="${BACKUP_BASE}/rollback-${STAMP}"
mkdir -p "${BACKUP_DIR}/systemd"
echo "[4/6] Creating rollback snapshot at ${BACKUP_DIR}..."

tar -czf "${BACKUP_DIR}/opt-novatv-os.tar.gz" -C "${ROOT_PREFIX}/opt" novatv-os
if [[ -f "${STATE_FILE}" ]]; then
  cp -a "${STATE_FILE}" "${BACKUP_DIR}/novatv-state.json"
fi
if [[ -f "${REMOTE_PROFILES_FILE}" ]]; then
  cp -a "${REMOTE_PROFILES_FILE}" "${BACKUP_DIR}/remote-profiles.json"
fi
for unit in novatv-backend.service novatv-kiosk.service; do
  if [[ -f "${SYSTEMD_DIR}/${unit}" ]]; then
    cp -a "${SYSTEMD_DIR}/${unit}" "${BACKUP_DIR}/systemd/${unit}"
  fi
done

python3 - "${BACKUP_DIR}/rollback-meta.json" "${STATE_FILE}" "${TARGET_VERSION}" "${STAMP}" << 'PY'
import json
import sys
from pathlib import Path

meta_path = Path(sys.argv[1])
state_path = Path(sys.argv[2])
target_ver = sys.argv[3]
stamp = sys.argv[4]
prev_ver = "unknown"
if state_path.exists():
    try:
        prev_ver = json.loads(state_path.read_text(encoding="utf-8")).get("version", "unknown")
    except Exception:
        pass
meta_path.write_text(json.dumps({
    "snapshot": f"rollback-{stamp}",
    "timestamp": stamp,
    "previousVersion": prev_ver,
    "targetVersion": target_ver,
}, indent=2) + "\n", encoding="utf-8")
PY

ln -sfn "${BACKUP_DIR}" "${BACKUP_BASE}/latest-rollback"

# Prune older rollback snapshots, keeping newest 5
mapfile -t OLD_SNAPS < <(find "${BACKUP_BASE}" -mindepth 1 -maxdepth 1 -type d -name 'rollback-*' | sort -r | tail -n +6)
if [[ ${#OLD_SNAPS[@]} -gt 0 ]]; then
  rm -rf "${OLD_SNAPS[@]}"
fi

echo "  Installing ${PLANNED_FILE_CHANGES} changed file(s)..."
TOTAL_CHANGED=0
UI_CHANGED=0
BACKEND_CHANGED=0
KIOSK_CHANGED=0
SYSTEMD_CHANGED=0

bump_category() {
  local cat="$1"
  TOTAL_CHANGED=$((TOTAL_CHANGED + 1))
  case "${cat}" in
    ui) UI_CHANGED=$((UI_CHANGED + 1)) ;;
    backend) BACKEND_CHANGED=$((BACKEND_CHANGED + 1)) ;;
    kiosk) KIOSK_CHANGED=$((KIOSK_CHANGED + 1)) ;;
    systemd) SYSTEMD_CHANGED=$((SYSTEMD_CHANGED + 1)) ;;
  esac
}

for entry in "${PLAN_ENTRIES[@]}"; do
  IFS='|' read -r src dst mode category <<< "${entry}"
  mkdir -p "$(dirname "${dst}")"
  install -m "${mode}" "${src}" "${dst}"
  echo "  [UPDATED] ${dst#${ROOT_PREFIX}}"
  bump_category "${category}"
done

for entry in "${STALE_REMOVALS[@]}"; do
  IFS='|' read -r dst_file category <<< "${entry}"
  if [[ -f "${dst_file}" ]]; then
    rm -f "${dst_file}"
    echo "  [REMOVED] ${dst_file#${ROOT_PREFIX}}"
    bump_category "${category}"
  fi
done

echo "  Changed files: ${TOTAL_CHANGED} (ui=${UI_CHANGED}, backend=${BACKEND_CHANGED}, kiosk=${KIOSK_CHANGED}, systemd=${SYSTEMD_CHANGED})"

# 5. Non-destructive state migration (preserving user apps, settings, Wi-Fi, BT, Jio remote profiles)
echo "[5/6] Migrating persisted NovaTV state safely (preserving Wi-Fi, Bluetooth, Jio remote & user data)..."
if [[ -f "${STATE_FILE}" ]]; then
  python3 - "${STATE_FILE}" "${TARGET_VERSION}" "${INSTALL_DIR}" << 'PY'
import json
import sys
from pathlib import Path

state_path = Path(sys.argv[1])
target_version = sys.argv[2]
install_dir = Path(sys.argv[3])

st = json.loads(state_path.read_text(encoding="utf-8"))
prev_version = str(st.get("version") or "1.0.0")
changed = False

if st.get("version") != target_version:
    st["version"] = target_version
    changed = True

if st.get("lowMemoryMode") is not True:
    st["lowMemoryMode"] = True
    changed = True

# Enable Ultra Performance Mode when migrating from pre-1.1.0 or when key is unset;
# preserve explicit user choice if already on 1.1.0+.
if "ultraPerformanceMode" not in st or prev_version.startswith("1.0."):
    if st.get("ultraPerformanceMode") is not True:
        st["ultraPerformanceMode"] = True
        changed = True

wp = st.get("wallpaper", "")
if isinstance(wp, str) and wp.endswith(".jpg") and wp.startswith("/src/assets/images/novatv_"):
    candidate_rel = wp[:-4] + ".webp"
    if (install_dir / candidate_rel.lstrip("/")).is_file():
        st["wallpaper"] = candidate_rel
    else:
        st["wallpaper"] = "/src/assets/images/novatv_wallpaper_aurora_1795942572077.webp"
    changed = True

if changed:
    tmp = state_path.with_suffix(".migrated.tmp")
    tmp.write_text(json.dumps(st, indent=2) + "\n", encoding="utf-8")
    tmp.replace(state_path)
    print(f"  Migrated state from {prev_version} -> {target_version} (preserved {len(st.get('apps', []))} apps, profile & settings).")
else:
    print(f"  State already at {target_version}; no migration needed.")
PY
fi

if [[ "${ROOT_DIR}" == "/" ]] && id -u novatv >/dev/null 2>&1; then
  chown -R novatv:novatv "${INSTALL_DIR}" "${DATA_DIR}"
fi

if [[ "${ROOT_DIR}" == "/" && ( "${UI_CHANGED}" -gt 0 || "${KIOSK_CHANGED}" -gt 0 ) ]]; then
  rm -rf /tmp/novatv-chromium-cache/* 2>/dev/null || true
fi

# 6. Restart ONLY affected services (with automatic rollback if backend fails health check)
echo "[6/6] Restarting affected services..."
NEED_RELOAD=0
NEED_BACKEND=0
NEED_KIOSK=0
[[ "${SYSTEMD_CHANGED}" -gt 0 ]] && NEED_RELOAD=1
[[ "${BACKEND_CHANGED}" -gt 0 || "${SYSTEMD_CHANGED}" -gt 0 ]] && NEED_BACKEND=1
[[ "${KIOSK_CHANGED}" -gt 0 || "${UI_CHANGED}" -gt 0 || "${SYSTEMD_CHANGED}" -gt 0 ]] && NEED_KIOSK=1

if ! restart_services_selective "${NEED_RELOAD}" "${NEED_BACKEND}" "${NEED_KIOSK}"; then
  if [[ "${AUTO_ROLLBACK_ON_FAIL}" -eq 1 ]]; then
    echo "Attempting automatic rollback to ${BACKUP_DIR}..." >&2
    perform_rollback "${BACKUP_DIR}"
  fi
  exit 1
fi

echo ""
echo "NovaTV OS updated cleanly to v${TARGET_VERSION}!"
echo "Rollback snapshot saved: $(basename "${BACKUP_DIR}")"
echo "To undo this update: sudo bash ${INSTALL_DIR}/updates/install-novatv-update.sh --rollback latest"
