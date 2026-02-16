---
title: Raspberry Pi Setup
description: Setting up Raspberry Pi devices as LIGHTMAN display kiosks with the agent.
---

# Raspberry Pi Setup

Raspberry Pi 4 and 5 are supported as LIGHTMAN display devices. The
`install-rpi.sh` script sets up the full stack: Node.js agent, Chromium
kiosk mode, systemd service, hardware watchdog, and SD card optimizations.

## Supported Models

| Model | RAM | Notes |
|-------|-----|-------|
| Raspberry Pi 4 Model B | 2GB / 4GB / 8GB | Recommended minimum 4GB |
| Raspberry Pi 5 | 4GB / 8GB | Best performance |

::: tip RPi 5 Preferred
The RPi 5 has significantly better CPU and GPU performance, which helps with
video-heavy templates and smooth CSS transitions.
:::

## Prerequisites

- Raspberry Pi OS (64-bit recommended, Bookworm or later)
- Node.js 20+ installed
- Network connectivity to the LIGHTMAN server
- Root access (the installer must run as root)

## Installation Walkthrough

The `install-rpi.sh` script extends the standard Linux installer with
RPi-specific hardware optimizations. Run it as root:

```bash
sudo bash install-rpi.sh
```

### Step-by-Step Breakdown

The installer runs 6 RPi-specific steps after completing the standard Linux
install:

#### RPi 1/6: Standard Linux Install

Runs `install-linux.sh` which performs:

| Step | Action |
|------|--------|
| 1/7 | Creates `lightman` system user and group |
| 2/7 | Creates directories: `/opt/lightman/agent` (install), `/var/log/lightman` (logs) |
| 3/7 | Copies agent files (`dist/`, `package.json`, `package-lock.json`) |
| 4/7 | Installs production npm dependencies |
| 5/7 | Sets permissions (`lightman:lightman`, mode `750`) |
| 6/7 | Installs and enables `lightman-agent` systemd service |
| 7/7 | Installs logrotate configuration |

#### RPi 2/6: GPU Memory Split

Allocates 128MB to the GPU for video playback and hardware-accelerated
rendering:

```ini
# Added to /boot/config.txt (or /boot/firmware/config.txt on newer Pi OS)
gpu_mem=128
```

This is critical for smooth video playback in the Chromium kiosk.

#### RPi 3/6: Disable Screen Blanking

Prevents the screen from going blank due to console or X11 screensaver
timeouts:

- Adds `consoleblank=0` to `/boot/cmdline.txt` (disables console blanking)
- Configures `lightdm` with `xserver-command=X -s 0 -dpms` (disables DPMS
  and X11 screensaver)

#### RPi 4/6: Hardware Watchdog

Enables the BCM2835 hardware watchdog timer:

```ini
# Added to /boot/config.txt
dtparam=watchdog=on
```

- Loads the `bcm2835_wdt` kernel module
- Adds it to `/etc/modules` for persistence across reboots
- Sets `/dev/watchdog` permissions for the `lightman` group

The LIGHTMAN agent "pets" the watchdog every 10 seconds by writing to
`/dev/watchdog`. If the agent crashes or the system hangs, the watchdog
triggers a hardware reboot after ~15 seconds.

#### RPi 5/6: tmpfs for Logs

Mounts `/var/log/lightman` as a 50MB tmpfs ramdisk to reduce SD card write
wear:

```
tmpfs /var/log/lightman tmpfs defaults,noatime,nosuid,nodev,noexec,mode=0750,size=50M,uid=lightman,gid=lightman 0 0
```

::: warning Log Persistence
Logs stored in tmpfs are lost on reboot. The agent's log forwarder sends logs
to the server in batches (every 30 seconds, up to 100 entries), so important
logs are preserved server-side even if the Pi reboots.
:::

#### RPi 6/6: Sudoers Configuration

Grants the `lightman` user passwordless sudo access to specific commands:

```
lightman ALL=(ALL) NOPASSWD: /sbin/shutdown
lightman ALL=(ALL) NOPASSWD: /sbin/reboot
lightman ALL=(ALL) NOPASSWD: /usr/bin/vcgencmd
```

This allows the agent to:
- Execute power commands (shutdown, reboot)
- Read GPU temperature and throttle status via `vcgencmd`

### Reboot Required

After installation, a reboot is required for:
- GPU memory allocation change
- Hardware watchdog activation
- Screen blanking changes

```bash
sudo reboot
```

## Post-Install Configuration

Edit the agent's `.env` file:

```ini
# /opt/lightman/agent/.env
LIGHTMAN_SERVER_URL=ws://192.168.1.10:3001/ws/agent
LIGHTMAN_DEVICE_ID=<uuid from admin UI>
LIGHTMAN_API_KEY=<api key from admin UI>
```

Start the agent:

```bash
sudo systemctl start lightman-agent
sudo systemctl status lightman-agent
```

## Chromium Kiosk Mode

Set up Chromium to launch in kiosk mode on boot. Create an autostart entry:

```bash
mkdir -p /home/lightman/.config/autostart
```

Create `/home/lightman/.config/autostart/lightman-kiosk.desktop`:

```ini
[Desktop Entry]
Type=Application
Name=LIGHTMAN Kiosk
Exec=chromium-browser --kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble --autoplay-policy=no-user-gesture-required http://192.168.1.10:3001/display?deviceId=<uuid>&apiKey=<key>
X-GNOME-Autostart-enabled=true
```

Alternatively, the LIGHTMAN agent's kiosk manager can launch and manage the
Chromium process, providing crash detection and automatic restart.

## GPU Temperature Monitoring

The LIGHTMAN agent reads GPU temperature via `vcgencmd`:

```bash
# Manual check
vcgencmd measure_temp
# Output: temp=42.8'C
```

The agent calls this every health report cycle and includes `gpuTemp` in the
health data sent to the server. The value is parsed from the `vcgencmd` output
and rounded to one decimal place.

### Temperature Thresholds

| Temperature | Status |
|-------------|--------|
| Below 70 C | Normal |
| 70-80 C | Elevated -- check ventilation |
| Above 80 C | Throttling likely -- alert generated |

## Throttle Detection

The agent reads the throttle status register via `vcgencmd get_throttled`:

```bash
vcgencmd get_throttled
# Output: throttled=0x0
```

The returned value is a hex bitmask with the following bits:

| Bit | Meaning |
|-----|---------|
| 0 | Under-voltage detected (currently) |
| 1 | ARM frequency capped (currently) |
| 2 | Currently throttled |
| 3 | Soft temperature limit active |
| 16 | Under-voltage has occurred (since boot) |
| 17 | ARM frequency capping has occurred |
| 18 | Throttling has occurred |
| 19 | Soft temperature limit has occurred |

::: danger Under-Voltage Warning
Bit 0 or 16 set means the Pi's power supply is insufficient. Use the official
5V 3A (RPi 4) or 5V 5A (RPi 5) power supply. Under-voltage causes
instability, SD card corruption, and unreliable operation.
:::

The agent includes the `throttled` value in each health report. The admin UI
displays a warning badge when any throttle bits are set.

## SD Card Read-Only Detection

The agent checks whether the root filesystem is mounted read-only by parsing
`/proc/mounts`:

```
/dev/mmcblk0p2 / ext4 rw,noatime 0 0
```

If the mount options include `ro` instead of `rw`, the SD card has switched to
read-only mode (a sign of SD card failure or corruption). The agent reports
`sdCardReadOnly: true` in its health data, and the server generates a
high-severity alert.

### Preventing SD Card Wear

The installer already configures tmpfs for logs (step 5/6). Additional
recommendations:

- Use a high-endurance SD card (Samsung PRO Endurance, SanDisk MAX Endurance)
- Minimize writes: avoid caching large files on the SD card
- Consider a read-only root filesystem with overlayfs for production
  deployments

## Hardware Watchdog

The BCM2835 hardware watchdog is a kernel-level timer that reboots the Pi if
it is not "petted" regularly. The LIGHTMAN agent manages the watchdog:

### How It Works

1. On startup, the agent opens `/dev/watchdog` for writing
2. Every 10 seconds, it writes `'1'` to the device (petting the watchdog)
3. If the agent crashes or the system hangs, no pet occurs
4. After ~15 seconds without a pet, the kernel triggers a hardware reboot
5. On graceful shutdown, the agent writes `'V'` (magic close character) to
   disable the watchdog before closing the file descriptor

### Watchdog Status

```bash
# Check if watchdog module is loaded
lsmod | grep bcm2835_wdt

# Check if watchdog device exists
ls -la /dev/watchdog
```

## Agent Service Management

```bash
# Start the agent
sudo systemctl start lightman-agent

# Stop the agent
sudo systemctl stop lightman-agent

# Restart the agent
sudo systemctl restart lightman-agent

# View status
sudo systemctl status lightman-agent

# View live logs
sudo journalctl -u lightman-agent -f

# View logs from last boot
sudo journalctl -u lightman-agent -b
```

## RPi-Specific Health Report Fields

The agent's health report includes additional fields when running on a
Raspberry Pi:

```json
{
  "cpu": 23.5,
  "memory": 62.1,
  "disk": 45.0,
  "uptime": 86400,
  "gpuTemp": 42.8,
  "throttled": 0,
  "sdCardReadOnly": false
}
```

| Field | Type | Description |
|-------|------|-------------|
| `gpuTemp` | `number \| null` | GPU temperature in Celsius (via `vcgencmd`) |
| `throttled` | `number \| null` | Throttle status bitmask (via `vcgencmd`) |
| `sdCardReadOnly` | `boolean` | Whether root filesystem is mounted read-only |

## Uninstalling

Run the standard Linux uninstall script:

```bash
sudo bash uninstall-linux.sh
```

Additionally, manually revert RPi-specific changes:

- Remove `gpu_mem=128` from `/boot/config.txt`
- Remove `dtparam=watchdog=on` from `/boot/config.txt`
- Remove `consoleblank=0` from `/boot/cmdline.txt`
- Remove the tmpfs line from `/etc/fstab`
- Remove `/etc/sudoers.d/lightman-agent`

## Troubleshooting

### Agent fails to start

- Check Node.js version: `node -v` (must be 20+)
- Verify `.env` file exists at `/opt/lightman/agent/.env`
- Check systemd logs: `sudo journalctl -u lightman-agent -n 50`

### GPU temperature shows null

- Verify `vcgencmd` is accessible: `vcgencmd measure_temp`
- Check sudoers: `sudo -u lightman sudo vcgencmd measure_temp`
- Ensure the `lightman` user is in the `video` group: `sudo usermod -aG video lightman`

### Screen goes blank after idle

- Verify `consoleblank=0` is in `/boot/cmdline.txt`
- Verify lightdm config has `-s 0 -dpms`
- Check: `xset q` should show DPMS disabled

### SD card goes read-only

- Replace the SD card (likely failing)
- Use a high-endurance card rated for continuous write workloads
- Check `dmesg` for I/O errors: `dmesg | grep -i "error\|readonly"`
