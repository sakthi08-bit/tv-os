#!/usr/bin/env bash
set -euo pipefail

# Audited root helper for NovaTV OS backend (invoked via /etc/sudoers.d/novatv)
CMD="${1:-}"
shift || true

case "${CMD}" in
  reboot)
    exec /bin/systemctl reboot
    ;;
  poweroff)
    exec /bin/systemctl poweroff
    ;;
  bt-unblock)
    exec /usr/sbin/rfkill unblock bluetooth
    ;;
  wifi-connect)
    SSID="${1:-}"
    PASS="${2:-}"
    if [[ -z "${SSID}" ]]; then
      echo "SSID required" >&2
      exit 1
    fi
    if [[ -n "${PASS}" ]]; then
      exec /usr/bin/nmcli dev wifi connect "${SSID}" password "${PASS}"
    else
      exec /usr/bin/nmcli dev wifi connect "${SSID}"
    fi
    ;;
  ssh-enable)
    exec /bin/systemctl enable --now ssh.service
    ;;
  ssh-disable)
    exec /bin/systemctl disable --now ssh.service
    ;;
  *)
    echo "Unsupported syshelper action: ${CMD}" >&2
    exit 2
    ;;
esac
