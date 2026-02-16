---
title: Windows PC Setup
description: Setting up Windows PCs as LIGHTMAN display devices with kiosk mode and agent.
---

# Windows PC Setup

Windows PCs are the most capable LIGHTMAN display platform. They run
Chrome or Edge in kiosk mode for the display app and the LIGHTMAN Agent
for system management, health monitoring, and remote commands.

## Typical Hardware

| Model | Form Factor | Use Case |
|-------|-------------|----------|
| Dell Pro Max Micro FCM2250 | Micro desktop | Complex interactive apps |
| Dell Pro Micro QCM1250 | Micro desktop | Standard display apps |

Windows PCs are used for displays that require:

- More processing power (multi-video sync, touch interactions)
- Multiple outputs (screen + monophone audio)
- Hardware connections (button panels, proximity sensors via USB/serial)
- Driving projectors via HDMI

## Installation Overview

Setting up a Windows PC involves four steps:

1. Install the LIGHTMAN Agent
2. Configure Chrome/Edge kiosk mode
3. Set up auto-login
4. Enable Wake-on-LAN

## Step 1: Install the LIGHTMAN Agent

The agent installer is a PowerShell script that must be run as Administrator.

### Prerequisites

- **Node.js 20+** installed
- **Administrator** privileges

### Running the Installer

```powershell
powershell -ExecutionPolicy Bypass -File install-windows.ps1
```

### What the Installer Does

The installer performs 6 steps:

| Step | Action | Details |
|------|--------|---------|
| 1/6 | Check Node.js | Verifies Node.js 20+ is installed |
| 2/6 | Create directories | `C:\Program Files\Lightman\Agent` (install), `C:\ProgramData\Lightman\logs` (logs) |
| 3/6 | Copy agent files | Copies `dist/`, `package.json`, `package-lock.json` |
| 4/6 | Install dependencies | Runs `npm ci --omit=dev`, plus `node-windows` for service management |
| 5/6 | Install Windows service | Registers `LightmanAgent` as a Windows service via `node-windows` |
| 6/6 | Configure firewall | Creates outbound firewall rule for TCP port 3001 (server connection) |

### Post-Install Configuration

After the installer completes, configure the agent's `.env` file:

```ini
# C:\Program Files\Lightman\Agent\.env
LIGHTMAN_SERVER_URL=ws://192.168.1.10:3001/ws/agent
LIGHTMAN_DEVICE_ID=<uuid from admin UI>
LIGHTMAN_API_KEY=<api key from admin UI>
```

### Managing the Service

```powershell
# Start the agent
Start-Service LightmanAgent

# Check status
Get-Service LightmanAgent

# View logs
Get-Content "C:\ProgramData\Lightman\logs\agent.log" -Wait

# Stop the agent
Stop-Service LightmanAgent

# Restart the agent
Restart-Service LightmanAgent
```

### Uninstalling

Run the uninstall script as Administrator:

```powershell
powershell -ExecutionPolicy Bypass -File uninstall-windows.ps1
```

This removes the Windows service, firewall rule, and installed files.

## Step 2: Configure Kiosk Mode

Create a startup script that launches Chrome (or Edge) in kiosk mode:

### Chrome Kiosk Startup Script

Create `C:\Lightman\startup.bat`:

```batch
@echo off
:: Wait for network connectivity
timeout /t 10

:: Launch Chrome in kiosk mode
"C:\Program Files\Google\Chrome\Application\chrome.exe" ^
  --kiosk ^
  --noerrdialogs ^
  --disable-infobars ^
  --disable-session-crashed-bubble ^
  --disable-translate ^
  --autoplay-policy=no-user-gesture-required ^
  --disable-features=TranslateUI ^
  --check-for-update-interval=31536000 ^
  http://192.168.1.10:3001/display?deviceId=<uuid>&apiKey=<key>
```

### Edge Kiosk Startup Script (Alternative)

```batch
@echo off
timeout /t 10

"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" ^
  --kiosk ^
  --noerrdialogs ^
  --disable-infobars ^
  --disable-session-crashed-bubble ^
  --autoplay-policy=no-user-gesture-required ^
  http://192.168.1.10:3001/display?deviceId=<uuid>&apiKey=<key>
```

### Chrome Launch Flags Explained

| Flag | Purpose |
|------|---------|
| `--kiosk` | Full-screen mode with no browser UI |
| `--noerrdialogs` | Suppress error dialogs |
| `--disable-infobars` | Hide "Chrome is being controlled" bar |
| `--disable-session-crashed-bubble` | Suppress "Chrome didn't shut down correctly" prompt |
| `--disable-translate` | Disable translation popups |
| `--autoplay-policy=no-user-gesture-required` | Allow video autoplay without user interaction |
| `--check-for-update-interval=31536000` | Disable update checks (closed LAN has no internet) |

### Add to Windows Startup

Place the startup script in the Startup folder:

```
C:\Users\<username>\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\startup.bat
```

Or use Task Scheduler for more control (run at login, with delay).

## Step 3: Auto-Login Configuration

Configure Windows to log in automatically without a password prompt:

### Method 1: Registry (Recommended)

```powershell
# Run as Administrator
$regPath = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon"
Set-ItemProperty -Path $regPath -Name "AutoAdminLogon" -Value "1"
Set-ItemProperty -Path $regPath -Name "DefaultUserName" -Value "lightman"
Set-ItemProperty -Path $regPath -Name "DefaultPassword" -Value "<password>"
Set-ItemProperty -Path $regPath -Name "DefaultDomainName" -Value "."
```

### Method 2: netplwiz

1. Press `Win+R`, type `netplwiz`, press Enter
2. Uncheck "Users must enter a user name and password to use this computer"
3. Click **Apply**, enter the password twice
4. Click **OK**

## Step 4: Wake-on-LAN Setup

Wake-on-LAN (WoL) allows the LIGHTMAN server to remotely power on the PC.

### BIOS Configuration

1. Enter BIOS (press F2/Del during boot)
2. Enable **Wake on LAN** / **Power On by PCI-E**
3. **Disable** "ErP Ready" (this cuts all standby power and breaks WoL)
4. Save and exit

### Windows Configuration

```powershell
# Find the network adapter name
Get-NetAdapter | Select-Object Name, Status, MacAddress

# Enable WoL on the adapter
$adapter = "Ethernet"  # adjust to your adapter name

# Enable WoL in adapter properties
Set-NetAdapterAdvancedProperty -Name $adapter -DisplayName "Wake on Magic Packet" -DisplayValue "Enabled"

# Enable in power management
$nic = Get-NetAdapter -Name $adapter
$nic | Enable-NetAdapterPowerManagement -WakeOnMagicPacket
```

### Disable Fast Startup

Fast Startup prevents true shutdown state and can interfere with WoL:

```powershell
# Disable Fast Startup
powercfg /hibernate off
```

Or via Control Panel: **Power Options** > **Choose what the power buttons do**
> **Change settings that are currently unavailable** > Uncheck **Turn on fast
startup**

### Testing WoL

From the LIGHTMAN admin UI:

1. Go to **Devices** > select the PC
2. Click **Power** > **Wake (WoL)**

Or via API:

```bash
curl -X POST http://192.168.1.10:3001/api/devices/<id>/power \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{"action": "wake"}'
```

The server sends a UDP magic packet (6 bytes `FF` + 16 repetitions of the
device MAC address) to the broadcast address `255.255.255.255` on port 9.

## Additional Windows Configuration

### Disable Sleep and Screen Saver

```powershell
# Set power plan to "Never sleep"
powercfg /change monitor-timeout-ac 0
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

# Disable screen saver
reg add "HKCU\Control Panel\Desktop" /v ScreenSaveActive /t REG_SZ /d 0 /f
```

### Disable Windows Update Notifications

On a closed LAN with no internet, updates will not download, but to suppress
any UI prompts:

```powershell
# Disable Windows Update service (closed LAN, no internet)
Set-Service -Name wuauserv -StartupType Disabled
Stop-Service -Name wuauserv
```

### Disable Notifications

```powershell
# Disable action center notifications
reg add "HKCU\Software\Policies\Microsoft\Windows\Explorer" /v DisableNotificationCenter /t REG_DWORD /d 1 /f
```

## Agent Capabilities

Once the agent is running, you can manage the PC remotely from the admin UI:

| Action | Agent Command | Description |
|--------|---------------|-------------|
| Shutdown | `system:shutdown` | Graceful OS shutdown |
| Reboot | `system:reboot` | Graceful OS reboot |
| Screenshot | `screenshot:capture` | Capture current screen |
| Kiosk Restart | `kiosk:restart` | Restart Chrome kiosk process |
| Health Report | Automatic | CPU, memory, disk, uptime (every 60s) |
| Log Forwarding | Automatic | Agent logs sent to server |

## Troubleshooting

### Chrome does not start in kiosk mode

- Verify the Chrome path in the startup script is correct
- Close all Chrome instances before testing (kiosk mode fails if Chrome is
  already running)
- Check for Chrome update prompts (disable via `--check-for-update-interval`)

### WoL does not work

- Verify BIOS WoL is enabled and ErP is disabled
- Check that the NIC WoL setting is enabled in Device Manager
- Confirm Fast Startup is disabled
- Test from the same subnet (WoL packets do not cross routers by default)

### Agent cannot connect to server

- Verify the `.env` file has the correct server URL, device ID, and API key
- Check the firewall rule was created: `Get-NetFirewallRule -DisplayName "LIGHTMAN Agent WebSocket"`
- View agent logs: `Get-Content "C:\ProgramData\Lightman\logs\agent.log" -Wait`
