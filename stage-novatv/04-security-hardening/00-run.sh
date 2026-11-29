#!/usr/bin/env bash
set -e

on_chroot << 'EOF'
set -e

passwd -l root 2>/dev/null || true
passwd -l novatv 2>/dev/null || true
rm -f /etc/sudoers.d/010_pi-nopasswd

if [[ -f /etc/ssh/sshd_config ]]; then
  sed -i 's/^#*PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
  sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
fi
systemctl disable ssh.service 2>/dev/null || true

# Configure UFW rules offline (avoid kernel netfilter probe failure inside QEMU chroot)
if command -v ufw >/dev/null 2>&1; then
  ufw default deny incoming || true
  ufw default allow outgoing || true
  ufw allow 3000/tcp comment 'NovaTV OS Web & Remote' || true
  ufw allow 22/tcp comment 'Optional SSH (disabled by default)' || true
  if [[ -f /etc/ufw/ufw.conf ]]; then
    sed -i 's/^ENABLED=no/ENABLED=yes/' /etc/ufw/ufw.conf
  fi
  systemctl enable ufw.service 2>/dev/null || true
fi
EOF
