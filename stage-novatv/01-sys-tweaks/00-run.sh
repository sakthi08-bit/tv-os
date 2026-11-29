#!/usr/bin/env bash
set -euo pipefail

install -m 644 files/config.txt "${ROOTFS_DIR}/boot/firmware/config.txt"

ROOT_PARTUUID="$(grep -oE 'root=PARTUUID=[a-zA-Z0-9-]+' "${ROOTFS_DIR}/boot/firmware/cmdline.txt" || echo 'root=/dev/mmcblk0p2')"
sed "s|root=ROOTDEV|${ROOT_PARTUUID}|g" files/cmdline.txt > "${ROOTFS_DIR}/boot/firmware/cmdline.txt"

on_chroot << 'EOF'
set -e

# ZRAM swap (75% of 512 MB RAM with LZ4 compression)
cat > /etc/default/zramswap << 'ZRAM'
ALGO=lz4
PERCENT=75
PRIORITY=100
ZRAM

systemctl disable dphys-swapfile.service || true
rm -f /var/swap

# Volatile RAM journald logs to protect microSD endurance
mkdir -p /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/novatv.conf << 'JRN'
[Journal]
Storage=volatile
RuntimeMaxUse=16M
SystemMaxUse=16M
JRN

# tmpfs for /tmp and /var/log
if ! grep -q "/tmp tmpfs" /etc/fstab; then
  cat >> /etc/fstab << 'FSTAB'
tmpfs /tmp tmpfs defaults,noatime,nosuid,nodev,size=96M 0 0
tmpfs /var/log tmpfs defaults,noatime,nosuid,nodev,mode=0755,size=32M 0 0
FSTAB
fi

# Kernel modules for Bluetooth HID over GATT (Jio STB / BLE remotes)
mkdir -p /etc/modules-load.d
cat > /etc/modules-load.d/novatv.conf << 'MODS'
uhid
uinput
MODS

# BlueZ tuning for Raspberry Pi Zero 2 W (512 MB RAM + automatic remote reconnect)
mkdir -p /etc/bluetooth
cat > /etc/bluetooth/main.conf << 'BTMAIN'
[General]
Name = NovaTV
Class = 0x200414
FastConnectable = true
ReconnectAttempts = 7
ReconnectIntervals = 1,2,4,8,16,32,64

[Policy]
AutoEnable = true
BTMAIN

cat > /etc/bluetooth/input.conf << 'BTINPUT'
[General]
IdleTimeout = 0
UserspaceHID = true
ClassicBondedOnly = false
LEAutoSecurity = true
BTINPUT

# Disable unnecessary services for fast boot and <300 MB idle RAM
for svc in apt-daily.timer apt-daily-upgrade.timer ModemManager.service triggerhappy.service man-db.timer; do
  systemctl disable "${svc}" || true
done

systemctl enable zramswap.service
systemctl enable NetworkManager.service
systemctl enable bluetooth.service
EOF
