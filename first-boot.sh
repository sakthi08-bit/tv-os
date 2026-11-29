#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS — First-Boot Hardware & Filesystem Initialization
# Executed once by novatv-firstboot.service before backend & kiosk startup.

MARKER="/var/lib/novatv/.firstboot-done"
if [[ -f "${MARKER}" ]]; then
  exit 0
fi

# 1. Expand root ext4 filesystem to utilize full microSD capacity
if command -v raspi-config >/dev/null 2>&1; then
  raspi-config --expand-rootfs nonint || true
fi

# 2. Ensure UHID kernel module is loaded for Bluetooth HID over GATT (HOGP / Jio STB remotes)
modprobe uhid || true
modprobe uinput || true

# 3. Generate unique per-device SSH host keys (never embed shared keys in OS image)
rm -f /etc/ssh/ssh_host_*
if command -v ssh-keygen >/dev/null 2>&1; then
  ssh-keygen -A || true
fi

# 4. Prepare persistent state, media, and runtime directories owned by unprivileged novatv user
mkdir -p /var/lib/novatv/media /var/lib/novatv/backups /run/novatv
chown -R novatv:novatv /var/lib/novatv /run/novatv

# 5. Record completion marker
touch "${MARKER}"
chown novatv:novatv "${MARKER}"
