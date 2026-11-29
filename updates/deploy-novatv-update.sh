#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS — Cross-Platform Bash Wrapper for Incremental Deployment & Rollback
# Uses NovaTV-Update.tar.gz and delegates on-device installation to install-novatv-update.sh.
#
# Usage:
#   1) Directly on Raspberry Pi Zero 2 W:
#      sudo ./deploy-novatv-update.sh [path/to/NovaTV-Update.tar.gz]
#      sudo ./deploy-novatv-update.sh --rollback [latest|<snapshot>]
#
#   2) Remotely via SSH from Linux/macOS/WSL:
#      ./deploy-novatv-update.sh novatv@novatv.local [path/to/NovaTV-Update.tar.gz]
#      ./deploy-novatv-update.sh novatv@novatv.local --rollback [latest|<snapshot>]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_ARCHIVE="${SCRIPT_DIR}/NovaTV-Update.tar.gz"
INSTALLER="${SCRIPT_DIR}/install-novatv-update.sh"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  cat << 'EOF'
Usage:
  Local on Pi:
    sudo ./deploy-novatv-update.sh [PATH_TO_NovaTV-Update.tar.gz]
    sudo ./deploy-novatv-update.sh --rollback [latest|<snapshot>]
    sudo ./deploy-novatv-update.sh --list-backups

  Remote SSH:
    ./deploy-novatv-update.sh <user@host> [PATH_TO_NovaTV-Update.tar.gz]
    ./deploy-novatv-update.sh <user@host> --rollback [latest|<snapshot>]
    ./deploy-novatv-update.sh <user@host> --list-backups
EOF
  exit 0
fi

# Remote SSH mode if $1 looks like host / user@host (not a flag and not a local file)
if [[ $# -ge 1 && "${1}" != -* && "${1}" != /* && ! -f "${1}" ]]; then
  TARGET_HOST="${1}"
  shift

  if [[ "${1:-}" == "--list-backups" ]]; then
    exec ssh -t "${TARGET_HOST}" "sudo bash /opt/novatv-os/updates/install-novatv-update.sh --list-backups"
  fi
  if [[ "${1:-}" == "--rollback" ]]; then
    SNAP="${2:-latest}"
    exec ssh -t "${TARGET_HOST}" "sudo bash /opt/novatv-os/updates/install-novatv-update.sh --rollback '${SNAP}'"
  fi

  ARCHIVE_PATH="${1:-${DEFAULT_ARCHIVE}}"
  SHA_PATH="${ARCHIVE_PATH}.sha256"
  if [[ ! -f "${ARCHIVE_PATH}" ]]; then
    echo "ERROR: Update archive not found at ${ARCHIVE_PATH}" >&2
    exit 1
  fi

  REMOTE_TMP="/tmp/novatv-update-$$"
  ARCHIVE_NAME="$(basename "${ARCHIVE_PATH}")"
  echo "Deploying ${ARCHIVE_NAME} remotely to ${TARGET_HOST}..."
  ssh "${TARGET_HOST}" "mkdir -p '${REMOTE_TMP}'"
  FILES=("${ARCHIVE_PATH}")
  [[ -f "${SHA_PATH}" ]] && FILES+=("${SHA_PATH}")
  scp "${FILES[@]}" "${TARGET_HOST}:${REMOTE_TMP}/"
  ssh -t "${TARGET_HOST}" "tar -xzf '${REMOTE_TMP}/${ARCHIVE_NAME}' -C '${REMOTE_TMP}' NovaTV-Update/updates/install-novatv-update.sh && sudo bash '${REMOTE_TMP}/NovaTV-Update/updates/install-novatv-update.sh' '${REMOTE_TMP}/${ARCHIVE_NAME}'; STATUS=\$?; rm -rf '${REMOTE_TMP}'; exit \$STATUS"
  exit $?
fi

exec bash "${INSTALLER}" "$@"
