#!/usr/bin/env bash
set -euo pipefail

on_chroot << 'EOF'
set -e

passwd -l root || true
passwd -l novatv || true

if [[ -f /etc/ssh/sshd_config ]]; then
  sed -i 's/^#*PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config
  sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
fi
systemctl disable ssh.service || true

ufw default deny incoming
ufw default allow outgoing
ufw allow 3000/tcp comment 'NovaTV OS Web & Remote'
ufw allow 22/tcp comment 'Optional SSH (disabled by default)'
ufw --force enable
EOF
