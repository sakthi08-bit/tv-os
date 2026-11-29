#!/usr/bin/env bash
set -euo pipefail

install -m 644 files/novatv-backend.service "${ROOTFS_DIR}/etc/systemd/system/novatv-backend.service"
install -m 644 files/novatv-kiosk.service "${ROOTFS_DIR}/etc/systemd/system/novatv-kiosk.service"

on_chroot << 'EOF'
set -e

mkdir -p /etc/X11
cat > /etc/X11/Xwrapper.config << 'XWRAP'
allowed_users=anybody
needs_root_rights=yes
XWRAP

mkdir -p /home/novatv/.config/openbox
cat > /home/novatv/.config/openbox/autostart << 'OB'
exec /opt/novatv-os/kiosk.sh
OB
chown -R novatv:novatv /home/novatv/.config

cat > /etc/systemd/system/novatv-firstboot.service << 'UNIT'
[Unit]
Description=NovaTV OS First Boot Provisioning
Before=novatv-backend.service
ConditionPathExists=!/var/lib/novatv/.firstboot-done

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/novatv-firstboot.sh
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/novatv-cec.service << 'UNIT'
[Unit]
Description=NovaTV OS HDMI-CEC Remote Bridge
After=novatv-backend.service
Wants=novatv-backend.service

[Service]
Type=simple
User=novatv
Group=novatv
ExecStart=/usr/local/bin/novatv-cec-bridge.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

cat > /usr/local/sbin/novatv-recovery-check.sh << 'REC'
#!/usr/bin/env bash
set -e
if [[ -f /boot/firmware/novatv-recovery ]]; then
  LATEST_BACKUP="$(ls -t /var/lib/novatv/backups/*.json 2>/dev/null | head -n 1 || true)"
  if [[ -n "${LATEST_BACKUP}" ]]; then
    cp "${LATEST_BACKUP}" /var/lib/novatv/novatv-state.json
    chown novatv:novatv /var/lib/novatv/novatv-state.json
  else
    rm -f /var/lib/novatv/novatv-state.json
  fi
  rm -f /boot/firmware/novatv-recovery
fi
REC
chmod 755 /usr/local/sbin/novatv-recovery-check.sh

cat > /etc/systemd/system/novatv-recovery.service << 'UNIT'
[Unit]
Description=NovaTV OS Boot Recovery Check
Before=novatv-backend.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/novatv-recovery-check.sh

[Install]
WantedBy=multi-user.target
UNIT

systemctl set-default graphical.target
systemctl enable novatv-firstboot.service
systemctl enable novatv-recovery.service
systemctl enable novatv-backend.service
systemctl enable novatv-kiosk.service
systemctl enable novatv-cec.service
EOF
