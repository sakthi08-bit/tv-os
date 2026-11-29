# NovaTV OS Recovery & Backup Guide

## Configuration Backups

1. Open **System Settings -> Power, Backup & Reset**.
2. Unlock your administrative session using your claimed passcode.
3. Select **Backup Config**.
4. NovaTV OS creates a timestamped portable backup in `/var/lib/novatv/backups/novatv-backup-*.json` (excluding private auth hashes and active pairing tokens) and prints its SHA-256 digest.

## Restoring from the UI

Use **System Settings -> Power, Backup & Reset -> Restore** (or `POST /api/admin/restore` with an authenticated admin Bearer token) to revert apps, themes, profiles, and network preferences.

## Boot-Time Recovery Mode (Unresponsive UI / Bad Display Config)

If a display resolution change or corrupted configuration prevents normal startup:

1. Power off the Raspberry Pi Zero 2 W and insert the microSD card into a computer.
2. Open the small FAT32 **boot** partition (`bootfs`).
3. Create an empty file named `novatv-recovery` in the root of the boot partition (`bootfs/novatv-recovery`).
4. Re-insert the microSD card and power on the Pi.
5. During boot, `novatv-recovery.service` detects `/boot/firmware/novatv-recovery`:
   - If a valid backup exists in `/var/lib/novatv/backups/`, it restores the most recent configuration automatically.
   - Otherwise, it resets `novatv-state.json` cleanly so the First-Boot Setup Wizard runs on launch.
   - It then deletes the `novatv-recovery` trigger file so subsequent boots proceed normally.

## Factory Reset

From **System Settings -> Power, Backup & Reset -> Factory Reset** (requires admin authentication):
- Clears custom apps, paired smartphone remotes, profiles, and admin passcode.
- Restores built-in NovaTV OS defaults and launches the First-Boot Setup Wizard.
