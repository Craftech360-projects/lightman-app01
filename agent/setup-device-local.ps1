#Requires -RunAsAdministrator
<#
.SYNOPSIS
    LIGHTMAN Agent - Local Setup Script (no git clone needed)
.DESCRIPTION
    Use this when you've already copied the lightman-app01 folder to the machine.
    Run this script ONCE as Administrator on each kiosk device.
.PARAMETER ServerUrl
    URL of the central LIGHTMAN server (e.g., http://192.168.1.100:3401)
.PARAMETER DeviceSlug
    Unique slug for this device (e.g., lobby-screen-01)
.PARAMETER ShutdownCron
    Cron expression for daily shutdown. Default: "0 19 * * *" (7 PM)
.PARAMETER StartupCron
    Cron expression for daily startup (reference only). Default: "0 8 * * *" (8 AM)
.PARAMETER Timezone
    Timezone for schedules. Default: "Asia/Kolkata"
.EXAMPLE
    .\setup-device-local.ps1 -ServerUrl "http://192.168.1.100:3401" -DeviceSlug "kiosk-01"
#>

param(
    [Parameter(Mandatory=$true)]
    [string]$ServerUrl,

    [Parameter(Mandatory=$true)]
    [string]$DeviceSlug,

    [string]$ShutdownCron = "0 19 * * *",
    [string]$StartupCron = "0 8 * * *",
    [string]$Timezone = "Asia/Kolkata"
)

$ErrorActionPreference = "Stop"

# Auto-detect: find the agent folder relative to this script
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AgentDir = $ScriptDir  # This script lives in the agent/ folder

# Verify we're in the right place
if (!(Test-Path "$AgentDir\package.json")) {
    Write-Host "ERROR: Cannot find package.json in $AgentDir" -ForegroundColor Red
    Write-Host "Make sure this script is inside the agent/ folder of the project." -ForegroundColor Red
    exit 1
}

$InstallDir = Split-Path -Parent $AgentDir  # project root

Write-Host ""
Write-Host "=========================================" -ForegroundColor Cyan
Write-Host "  LIGHTMAN Agent - Local Device Setup" -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Server:     $ServerUrl"
Write-Host "  Device:     $DeviceSlug"
Write-Host "  Agent dir:  $AgentDir"
Write-Host ""

# ============================================================
# 1. CONFIGURE WAKE-ON-LAN
# ============================================================
Write-Host "[1/4] Configuring Wake-on-LAN..." -ForegroundColor Yellow

# Disable Fast Startup (breaks WOL)
Write-Host "  - Disabling Fast Startup..."
reg add "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Power" /v HiberbootEnabled /t REG_DWORD /d 0 /f | Out-Null

# Enable WOL on all Ethernet/Wi-Fi adapters
$adapters = Get-NetAdapter | Where-Object { $_.Status -eq "Up" -and ($_.InterfaceDescription -match "Ethernet|Wi-Fi|Wireless|Realtek|Intel") }
foreach ($adapter in $adapters) {
    Write-Host "  - Enabling WOL on: $($adapter.Name) ($($adapter.InterfaceDescription))"
    try {
        Set-NetAdapterAdvancedProperty -Name $adapter.Name -DisplayName "Wake on Magic Packet" -DisplayValue "Enabled" -ErrorAction SilentlyContinue
        Set-NetAdapterAdvancedProperty -Name $adapter.Name -DisplayName "Wake on Pattern Match" -DisplayValue "Enabled" -ErrorAction SilentlyContinue
        powercfg /deviceenablewake "$($adapter.InterfaceDescription)" 2>$null
    } catch {
        Write-Host "    Warning: Could not configure WOL on $($adapter.Name): $_" -ForegroundColor DarkYellow
    }
}

$primaryAdapter = $adapters | Select-Object -First 1
if ($primaryAdapter) {
    Write-Host "  - Primary MAC: $($primaryAdapter.MacAddress)" -ForegroundColor Green
} else {
    Write-Host "  - WARNING: No active network adapter found!" -ForegroundColor Red
}
Write-Host "  Done." -ForegroundColor Green

# ============================================================
# 2. CHECK/INSTALL NODE.JS
# ============================================================
Write-Host "[2/4] Checking Node.js..." -ForegroundColor Yellow

$nodeVersion = $null
try { $nodeVersion = (node --version 2>$null) } catch {}

if ($nodeVersion) {
    Write-Host "  Node.js $nodeVersion already installed." -ForegroundColor Green
} else {
    Write-Host "  Node.js not found. Installing..."
    $nodeInstaller = "$env:TEMP\node-setup.msi"
    $nodeUrl = "https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi"
    Write-Host "  Downloading Node.js v20.18.0..."
    Invoke-WebRequest -Uri $nodeUrl -OutFile $nodeInstaller -UseBasicParsing
    Write-Host "  Installing (this may take a minute)..."
    Start-Process msiexec.exe -ArgumentList "/i `"$nodeInstaller`" /qn /norestart" -Wait -NoNewWindow
    Remove-Item $nodeInstaller -Force
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
    $nodeVersion = (node --version 2>$null)
    if ($nodeVersion) {
        Write-Host "  Node.js $nodeVersion installed successfully." -ForegroundColor Green
    } else {
        Write-Host "  ERROR: Node.js installation failed!" -ForegroundColor Red
        exit 1
    }
}

# ============================================================
# 3. INSTALL AGENT DEPENDENCIES
# ============================================================
Write-Host "[3/4] Installing agent dependencies..." -ForegroundColor Yellow

Push-Location $AgentDir
$ErrorActionPreference = "Continue"
npm install --omit=dev 2>&1 | Out-Host
$ErrorActionPreference = "Stop"
Pop-Location
Write-Host "  Done." -ForegroundColor Green

# ============================================================
# 4. GENERATE AGENT CONFIG
# ============================================================
Write-Host "[4/4] Generating agent configuration..." -ForegroundColor Yellow

$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
if (!(Test-Path $chromePath)) {
    $chromePath = "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
}
if (!(Test-Path $chromePath)) {
    $chromePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
}

$kioskDataDir = "$InstallDir\chrome-kiosk"
if (!(Test-Path $kioskDataDir)) {
    New-Item -ItemType Directory -Path $kioskDataDir -Force | Out-Null
}

$displayUrl = "$ServerUrl/display/$DeviceSlug"

$config = @{
    serverUrl = $ServerUrl
    deviceSlug = $DeviceSlug
    healthIntervalMs = 60000
    logLevel = "info"
    logFile = "agent.log"[System.IO.File]::WriteAllText("$AgentDir\agent.config.json", $config, (New-Object System.Text.UTF8Encoding $false))
    identityFile = ".lightman-identity.json"
    localServices = $false
    kiosk = @{
        browserPath = $chromePath
        defaultUrl = $displayUrl
        extraArgs = @(
            "--start-fullscreen",
            "--disable-translate",
            "--disable-extensions",
            "--user-data-dir=$kioskDataDir"
        )
        pollIntervalMs = 10000
        maxCrashesInWindow = 10
        crashWindowMs = 300000
    }
    powerSchedule = @{
        shutdownCron = $ShutdownCron
        startupCron = $StartupCron
        timezone = $Timezone
        shutdownWarningSeconds = 60
    }
} | ConvertTo-Json -Depth 4

[System.IO.File]::WriteAllText("$AgentDir\agent.config.json", $config, (New-Object System.Text.UTF8Encoding $false))
Write-Host "  Config written to: $AgentDir\agent.config.json" -ForegroundColor Green
Write-Host "  Kiosk URL: $displayUrl"
Write-Host "  Browser: $chromePath"

# ============================================================
# NSSM Windows Service (commented out - add later for auto-start)
# To install as a service later, download NSSM from https://nssm.cc
# and run: nssm install LightmanAgent node "node_modules\.bin\tsx src\index.ts"
# ============================================================

# ============================================================
# DONE
# ============================================================
Write-Host ""
Write-Host "=========================================" -ForegroundColor Cyan
Write-Host "  Setup Complete!" -ForegroundColor Green
Write-Host "=========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Device slug:  $DeviceSlug"
Write-Host "  Server:       $ServerUrl"
Write-Host "  Display URL:  $displayUrl"
Write-Host "  Agent dir:    $AgentDir"
Write-Host ""
Write-Host "  To start the agent now, run:" -ForegroundColor Yellow
Write-Host "    cd $AgentDir" -ForegroundColor White
Write-Host "    npx tsx src/index.ts" -ForegroundColor White
Write-Host ""
Write-Host "  IMPORTANT: Enable Wake-on-LAN in BIOS manually!" -ForegroundColor Yellow
Write-Host "  (Usually F2/Del at boot > Power Management > WOL)" -ForegroundColor Yellow
Write-Host ""
