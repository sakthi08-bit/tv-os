# NovaTV OS Installation Guide

## Requirements

- Raspberry Pi Zero 2 W
- MicroSD card (8 GB minimum, 16 GB+ Class 10 / A1 recommended)
- Mini-HDMI to HDMI cable connected to a 720p or 1080p television
- Official 5V 2.5A micro-USB power supply
- Smartphone on the same Wi-Fi network (or USB keyboard for initial Wi-Fi setup)

## Step 1: Obtain `NovaTV-OS-v1.0-PiZero2W.img.xz`

### Option A: GitHub Actions (Zero Local Linux Setup)
1. Fork or push this repository to GitHub.
2. Open **Actions -> Build NovaTV OS Raspberry Pi Zero 2 W Image -> Run workflow**.
3. Download the `NovaTV-OS-v1.0-PiZero2W` artifact once the build completes.
4. Verify integrity:
   ```bash
   sha256sum -c NovaTV-OS-v1.0-PiZero2W.img.xz.sha256
   ```

### Option B: Build Locally on Ubuntu 24.04 / Debian 12
```bash
sudo apt-get update
sudo apt-get install -y coreutils quilt parted qemu-user-static binfmt-support \
  debootstrap zerofree zip dosfstools libarchive-tools libcap2-bin grep rsync \
  xz-utils file git curl bc kpartx nodejs npm

sudo ./build-image.sh
```
Artifacts are written to `deploy/NovaTV-OS-v1.0-PiZero2W.img`, `deploy/NovaTV-OS-v1.0-PiZero2W.img.xz`, and `deploy/*.sha256`.

## Step 2: Flash to MicroSD

1. Open **Raspberry Pi Imager** or **Balena Etcher**.
2. Select **Use custom** and choose `NovaTV-OS-v1.0-PiZero2W.img.xz`.
3. Select your microSD card and click **Write**.

## Step 3: First Boot Setup Wizard

1. Insert the microSD card into the Raspberry Pi Zero 2 W, connect HDMI to your TV, and plug in power.
2. On first boot, `novatv-firstboot.service` automatically expands the root filesystem to fill your microSD card and generates unique per-device SSH host keys.
3. The 8-step NovaTV Setup Wizard appears automatically:
   - Language selection
   - Wi-Fi scan and password entry via on-screen keyboard
   - HDMI resolution (1080p or 720p)
   - Timezone, Theme (Dark/Light), and Accent Color
   - Optional Smartphone Remote QR / 6-digit PIN pairing
4. After completing setup, you can control NovaTV OS entirely with your TV's HDMI-CEC remote, a Bluetooth remote, or your smartphone.

## Step 4: Configure Administrative Passcode

There are **no hardcoded default passwords** in NovaTV OS. Open **System Settings -> Power, Backup & Reset -> Set Admin Passcode** (or set `NOVATV_ADMIN_SECRET` in `/opt/novatv-os/.env`) to unlock configuration backups, factory reset, SSH toggle, and remote power controls.
