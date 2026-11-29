#!/usr/bin/env bash
set -e

mkdir -p "${ROOTFS_DIR}/opt/novatv-os"
rsync -a files/opt/novatv-os/ "${ROOTFS_DIR}/opt/novatv-os/"

install -m 750 files/novatv-syshelper "${ROOTFS_DIR}/usr/local/sbin/novatv-syshelper"
install -m 755 files/novatv-cec-bridge.py "${ROOTFS_DIR}/usr/local/bin/novatv-cec-bridge.py"
install -m 755 files/first-boot.sh "${ROOTFS_DIR}/usr/local/sbin/novatv-firstboot.sh"
install -m 755 files/kiosk.sh "${ROOTFS_DIR}/opt/novatv-os/kiosk.sh"

on_chroot << 'EOF'
set -e

if ! id -u novatv >/dev/null 2>&1; then
  useradd -m -s /bin/bash -G video,audio,input,render,netdev,bluetooth,tty novatv
else
  usermod -aG video,audio,input,render,netdev,bluetooth,tty novatv || true
fi

mkdir -p /var/lib/novatv/media /var/lib/novatv/backups /run/novatv
chown -R novatv:novatv /var/lib/novatv /run/novatv /opt/novatv-os

# Udev rule allowing unprivileged 'input' group (novatv user) to read evdev remotes & uhid safely
cat > /etc/udev/rules.d/99-novatv-input.rules << 'UDEV'
KERNEL=="event*", SUBSYSTEM=="input", GROUP="input", MODE="0660"
KERNEL=="uhid", GROUP="bluetooth", MODE="0660"
UDEV

# Least-privilege sudoers wrapper for scoped hardware/power operations
cat > /etc/sudoers.d/novatv << 'SUDO'
novatv ALL=(root) NOPASSWD: /usr/local/sbin/novatv-syshelper *
SUDO
chmod 0440 /etc/sudoers.d/novatv
EOF
