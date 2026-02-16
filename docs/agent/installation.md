---
title: Installation
description: Install the LIGHTMAN Agent on Linux, Windows, and Raspberry Pi.
---

# Installation

The LIGHTMAN Agent runs as a system service on display devices. Installation scripts are provided for Linux (systemd), Windows (node-windows service), and Raspberry Pi (extended Linux with hardware optimizations).

## Prerequisites

- **Node.js 20+** installed and available on `PATH`
- Network access to the CMS server (default port 3001)
- Root/Administrator privileges for service installation

## Linux

The Linux installer creates a `lightman` system user, copies agent files to `/opt/lightman/agent`, and registers a systemd service.

### Install

```bash
# Build the agent first
cd agent && npm ci && npm run build

# Run installer as root
sudo bash agent/scripts/install-linux.sh
```

### What the installer does

| Step | Action |
|------|--------|
| 1 | Creates `lightman` system user and group |
| 2 | Creates `/opt/lightman/agent` and `/var/log/lightman` directories |
| 3 | Copies `dist/`, `package.json`, and `package-lock.json` to install dir |
| 4 | Runs `npm ci --omit=dev` for production dependencies |
| 5 | Sets ownership to `lightman:lightman` with 750 permissions |
| 6 | Installs `lightman-agent.service` to systemd and enables it |
| 7 | Installs logrotate configuration |

### Service Management

```bash
# Start the agent
sudo systemctl start lightman-agent

# Check status
sudo systemctl status lightman-agent

# View logs (follow mode)
sudo journalctl -u lightman-agent -f

# Stop the agent
sudo systemctl stop lightman-agent

# Restart the agent
sudo systemctl restart lightman-agent

# Disable auto-start on boot
sudo systemctl disable lightman-agent
```

### Uninstall

```bash
sudo bash agent/scripts/uninstall-linux.sh
```

### Configuration

After installation, create or edit the config file:

```bash
sudo -u lightman nano /opt/lightman/agent/agent.config.json
```

See [Configuration](./configuration) for all available options.

---

## Windows

The Windows installer copies files to `C:\Program Files\Lightman\Agent`, installs `node-windows` for service management, and creates a firewall rule for outbound WebSocket traffic.

### Install

```powershell
# Build the agent first
cd agent; npm ci; npm run build

# Run installer as Administrator
powershell -ExecutionPolicy Bypass -File agent\scripts\install-windows.ps1
```

### What the installer does

| Step | Action |
|------|--------|
| 1 | Verifies Node.js 20+ is installed |
| 2 | Creates `C:\Program Files\Lightman\Agent` and `C:\ProgramData\Lightman\logs` |
| 3 | Copies `dist\`, `package.json`, `package-lock.json` |
| 4 | Installs production dependencies + `node-windows` |
| 5 | Registers as a Windows service via `node-windows` |
| 6 | Creates firewall rule allowing outbound TCP on port 3001 |

### Service Management

```powershell
# Start the agent
Start-Service LightmanAgent

# Check status
Get-Service LightmanAgent

# View logs (follow mode)
Get-Content "C:\ProgramData\Lightman\logs\agent.log" -Wait

# Stop the agent
Stop-Service LightmanAgent

# Restart the agent
Restart-Service LightmanAgent
```

### Uninstall

```powershell
powershell -ExecutionPolicy Bypass -File agent\scripts\uninstall-windows.ps1
```

---

## Raspberry Pi

The RPi installer runs the standard Linux install first, then applies hardware-specific optimizations for display kiosk deployments.

### Install

```bash
# Build the agent first
cd agent && npm ci && npm run build

# Run installer as root
sudo bash agent/scripts/install-rpi.sh
```

### Additional RPi setup (beyond Linux base)

| Step | Action |
|------|--------|
| RPi 1 | Runs the standard Linux installer |
| RPi 2 | Sets `gpu_mem=128` in `/boot/config.txt` for video output |
| RPi 3 | Disables screen blanking (console + X11 screensaver via lightdm) |
| RPi 4 | Enables BCM2835 hardware watchdog (`dtparam=watchdog=on`) |
| RPi 5 | Mounts `/var/log/lightman` as 50MB tmpfs to reduce SD card wear |
| RPi 6 | Adds sudoers rules for `lightman` user: `shutdown`, `reboot`, `vcgencmd` |

### Post-Install Reboot

A reboot is required after installation for these changes to take effect:

- GPU memory allocation
- Hardware watchdog
- Screen blanking configuration

```bash
sudo reboot
```

### Service Management

Uses the same systemd commands as standard Linux:

```bash
sudo systemctl start lightman-agent
sudo systemctl status lightman-agent
sudo journalctl -u lightman-agent -f
```

### RPi-Specific Features

When running on a Raspberry Pi, the agent automatically:

- Registers RPi commands (`rpi:gpu-temp`, `rpi:throttle-status`)
- Includes GPU temperature and throttle state in health reports
- Detects read-only SD card state

---

## Verifying Installation

After starting the agent, verify it is running correctly:

1. **Check service status** -- the service should be `active (running)`.
2. **Check agent logs** -- look for `LIGHTMAN Agent running.` and `WebSocket connected`.
3. **Check CMS admin** -- the device should appear as "agent connected" in the Admin UI device list.

```bash
# Linux / RPi
sudo journalctl -u lightman-agent --no-pager -n 20

# Expected output:
# LIGHTMAN Agent starting...
# Server: http://192.168.1.100:3001
# Device slug: lobby-screen-01
# Device ID: <uuid> (cached)
# WebSocket connected
# Health monitor started (interval: 60000ms)
# Watchdog started (interval: 60000ms)
# LIGHTMAN Agent running.
```
