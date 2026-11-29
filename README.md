# NovaTV OS — Raspberry Pi Zero 2 W Smart TV Operating System

NovaTV OS is a standalone, bootable Raspberry Pi operating system built on **Raspberry Pi OS Lite (32-bit ARM `armhf`, Debian Bookworm)** via the official [Raspberry Pi `pi-gen`](https://github.com/RPi-Distro/pi-gen) build framework.

## Repository Structure

| File / Directory | Purpose |
| :--- | :--- |
| `build-image.sh` | Automated OS image builder (`pi-gen` + `stage-novatv`) producing `NovaTV-OS-PiZero2W.img.xz`, `SHA256SUMS`, and `build-os.log` |
| `config` | `pi-gen` target configuration (`NovaTV-OS-PiZero2W`, 32-bit Bookworm Lite, `novatv` user, SSH disabled by default) |
| `packages` | Complete Debian ARM package list (`chromium`, `mpv`, `bluez`, `python3-aiohttp`, `python3-evdev`, `python3-dbus`, `python3-pyudev`, `cec-utils`, `zram-tools`, `xserver-xorg-core`, `openbox`) |
| `stage-novatv/` | Custom `pi-gen` stage installing ZRAM, BlueZ HOGP auto-reconnect config, `udev` input rules, `sudoers` helper, systemd units, and firewall hardening |
| `backend/server.py` | Native Python Linux backend (BlueZ D-Bus, Linux `evdev` + `udev` remote daemon, `nmcli` Wi-Fi, `xrandr` display, `wpctl`/`amixer` audio, `mpv` IPC, `lsblk`, `/proc` & `/sys` telemetry, static asset server) |
| `novatv-backend.service` | Systemd service running `backend/server.py` as unprivileged `novatv` user (`MemoryMax=110M`) |
| `novatv-kiosk.service` | Systemd service launching minimal Xorg + Openbox + `kiosk.sh` on `tty1` with crash recovery (`MemoryMax=340M`) |
| `first-boot.sh` | First-boot rootfs expansion, `uhid`/`uinput` module loading, and unique per-device SSH host key generation |
| `kiosk.sh` | Unprivileged Chromium kiosk launcher defaulting to **720p (`1280x720`)** with Ultra Performance & low-memory/crash suppression (sandbox preserved) |
| `.github/workflows/build-os.yml` | **Manual-only (`workflow_dispatch`)** full OS image workflow producing `NovaTV-OS-PiZero2W.img.xz` |
| `.github/workflows/build-update.yml` | Fast incremental CI workflow on `push`/`pull_request` exporting signed `NovaTV-Update.tar.gz`, `SHA256SUMS`, `Deploy-NovaTVUpdate.ps1`, and `install-novatv-update.sh` |

## Incremental Application Updates (Existing Pi — No Reflash)

Pushing to `main` runs **`.github/workflows/build-update.yml`** (under 2 minutes, no `pi-gen`/QEMU/Docker/kernel build) and exports the **`NovaTV-Update`** artifact.

### Option A: Windows PowerShell (SSH + SCP)

```powershell
.\Deploy-NovaTVUpdate.ps1 -PiHost novatv@novatv.local -PackagePath .\NovaTV-Update.tar.gz
```

Rollback from Windows:
```powershell
.\Deploy-NovaTVUpdate.ps1 -PiHost novatv@novatv.local -Rollback
```

### Option B: Directly on the Raspberry Pi

```bash
sudo bash install-novatv-update.sh ./NovaTV-Update.tar.gz
```

Rollback on the Pi:
```bash
sudo bash /opt/novatv-os/updates/install-novatv-update.sh --rollback latest
```

## Building the Full Bootable Disk Image (Manual Only)

### Option 1: Automated GitHub Actions Build (Manual `workflow_dispatch`)

1. Open GitHub **Actions -> Build NovaTV OS Image (Pi Zero 2 W) -> Run workflow**.
2. Download the **`NovaTV-OS-PiZero2W`** artifact containing:
   - `NovaTV-OS-PiZero2W.img.xz`
   - `SHA256SUMS`
   - `build-os.log`
3. Verify the checksum:
   ```bash
   sha256sum -c SHA256SUMS
   ```

### Option 2: Local Debian / Ubuntu Linux Build

```bash
sudo apt-get update
sudo apt-get install -y coreutils quilt parted qemu-user-static binfmt-support \
  debootstrap zerofree zip dosfstools libarchive-tools libcap2-bin grep rsync \
  xz-utils file git curl bc kpartx nodejs npm

sudo ./build-image.sh
```

> Note: Building a bootable ARM Raspberry Pi disk image requires kernel loop mounts (`losetup`), `debootstrap`, and `qemu-user-static`, which are unavailable inside unprivileged cloud preview containers. Use GitHub Actions or an Ubuntu/Debian Linux machine to generate `NovaTV-OS-PiZero2W.img.xz`.

## Flashing to MicroSD

1. Open **Raspberry Pi Imager** or **Balena Etcher**.
2. Choose **Use custom** and select `NovaTV-OS-PiZero2W.img.xz`.
3. Write to an 8 GB+ microSD card, insert into your Raspberry Pi Zero 2 W, connect Mini-HDMI to your TV, and power on.

## Jio Set-Top Box & Bluetooth Remote Setup

1. Open **System Settings -> Remote & Accessories**.
2. Ensure Bluetooth is enabled (`BlueZ` `AutoEnable=true`, `UserspaceHID=true`, `uhid` kernel module loaded).
3. Put your Jio set-top box remote into Bluetooth pairing mode (typically holding **Back + Home** or **Back + OK** depending on remote hardware revision) and select **Scan BLE / HID**.
4. Select **Pair** and **Connect**. BlueZ marks the remote as `Trusted=True` so it reconnects automatically on reboot, and displays battery percentage when the remote exposes `org.bluez.Battery1` or kernel HID `power_supply` sysfs.
5. Use **Linux evdev Button Learning** to press any physical remote button and map it to navigation, volume, media playback, number keys (`0–9`), or application shortcuts across multiple saved remote profiles.
6. **Hardware Honesty**: NovaTV OS detects real BlueZ HID/HOGP and ALSA capture capabilities on the connected remote. Proprietary vendor buttons or voice buttons on specific Jio remote revisions only work if the remote exposes standard Linux HID reports or an ALSA/Bluetooth audio interface; unsupported features are reported transparently rather than simulated.

## Additional Guides

- [Installation Guide](INSTALL.md)
- [Recovery & Backup Guide](RECOVERY.md)
- [Hardware Compatibility Report](HARDWARE_COMPATIBILITY.md)
