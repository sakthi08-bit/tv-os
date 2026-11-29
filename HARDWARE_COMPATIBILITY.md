# Raspberry Pi Zero 2 W Hardware Compatibility Report

## Target Platform Specifications

| Subsystem | Raspberry Pi Zero 2 W Hardware | NovaTV OS Driver / Integration | Status |
| :--- | :--- | :--- | :--- |
| SoC & CPU | Broadcom BCM2710A1 (Quad ARM Cortex-A53 @ 1 GHz) | `armhf` Bookworm Lite kernel + `initial_turbo=30` | Supported |
| Memory | 512 MB LPDDR2 SDRAM | `gpu_mem=128`, 384 MB LZ4 ZRAM (`zramswap`), Low-Memory UI mode | Supported |
| GPU / Display | VideoCore IV | `dtoverlay=vc4-kms-v3d`, Xorg + Openbox + GLES ANGLE Chromium | Supported |
| HDMI Output | Mini-HDMI (720p60 / 1080p60) + Audio + CEC | `xrandr` mode switching, PipeWire/ALSA HDMI sink, `cec-client` bridge | Supported |
| Wi-Fi & BT | Infineon CYW43436S (2.4 GHz 802.11n + BT 4.2 BLE) | `NetworkManager` (`nmcli`) + `BlueZ` (`bluetoothctl`) | Supported |
| Storage | MicroSD + USB OTG Mass Storage | `tmpfs` `/tmp` & `/var/log`, volatile journald, `lsblk` USB browsing | Supported |

## Streaming & DRM Compatibility Matrix

NovaTV OS does **not** bypass DRM or copyright protections. Compatibility on open-source Raspberry Pi ARM builds is reported transparently:

| Service / App | Support Status | Notes |
| :--- | :--- | :--- |
| YouTube | Supported | Runs via Chromium kiosk web interface (`youtube.com/tv` / web) |
| Jellyfin & Plex | Supported | Direct LAN/web playback and native MPV offloading for local media |
| Local & USB Video/Audio | Supported | Native `mpv` (`--hwdec=auto-safe`) for H.264 1080p MP4/MKV, MP3, FLAC, SRT/VTT |
| Netflix / Prime Video / JioHotstar / Spotify Web | Restricted (Widevine CDM required) | Standard Debian/Raspbian open-source ARM Chromium does not bundle Google Widevine EME CDM; official DRM apps require a licensed Widevine CDM binary (`libwidevinecdm.so` on armhf). |

## Memory Budget & Performance Targets (Unverified Until Run on Physical Pi Zero 2 W)

- **Design Targets**: Boot time under 30 seconds (`systemd-analyze`) and idle RAM usage under 300 MB (`free -m`).
- **Why `armhf` is selected over `arm64`**: On 512 MB RAM devices, 32-bit pointers reduce Chromium and Node.js heap overhead compared to 64-bit `arm64`.
- **Important**: Because this repository was authored in a cloud container environment rather than booted on physical Raspberry Pi Zero 2 W hardware, actual boot seconds and idle RSS megabytes must be measured on-device with `systemd-analyze` and `free -m` after flashing `NovaTV-OS-v1.0-PiZero2W.img.xz`.
