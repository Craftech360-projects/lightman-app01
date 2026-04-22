# LIGHTMAN Power-Only Setup (Windows)
# Purpose: onboard a Windows machine to LIGHTMAN for power controls only
# (power on via WOL, power off, restart) without kiosk/shell takeover.
#
# Local usage:
#   powershell -ExecutionPolicy Bypass -File .\setup-device-power-only.ps1 -DeviceSlug "kiosk-01" -Server "http://192.168.10.100:3401"
#
# One-liner usage (when script is hosted):
#   $env:LIGHTMAN_DEVICE_SLUG='kiosk-01'
#   irm 'http://192.168.10.100:8888/setup-device-power-only.ps1' | iex

param(
    [Parameter(Mandatory=$false)]
    [string]$DeviceSlug = $env:LIGHTMAN_DEVICE_SLUG,

    [Parameter(Mandatory=$false)]
    [string]$Server = $(if ($env:LIGHTMAN_SERVER_URL) { $env:LIGHTMAN_SERVER_URL } else { '__LIGHTMAN_SERVER_URL__' }),

    [Parameter(Mandatory=$false)]
    [string]$InstallDir = 'C:\Program Files\Lightman\PowerAgent',

    [Parameter(Mandatory=$false)]
    [string]$ServiceName = 'LightmanPowerAgent',

    [Parameter(Mandatory=$false)]
    [string]$LogDir = 'C:\ProgramData\Lightman\logs',

    [Parameter(Mandatory=$false)]
    [string]$NssmDir = 'C:\ProgramData\Lightman\nssm',

    [Parameter(Mandatory=$false)]
    [string]$Timezone = 'Asia/Kolkata',

    [Parameter(Mandatory=$false)]
    [string]$SourceAgentDir = $env:LIGHTMAN_AGENT_DIR,

    [Parameter(Mandatory=$false)]
    [string]$AdminEmail = 'admin@lightman.local',

    [Parameter(Mandatory=$false)]
    [string]$AdminPassword = 'admin123',

    [Parameter(Mandatory=$false)]
    [string]$Username = $env:USERNAME,

    [Parameter(Mandatory=$false)]
    [bool]$RemovePassword = $true
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

if ($Server -eq '__LIGHTMAN_SERVER_URL__') {
    $Server = 'http://192.168.10.100:3401'
}

function Require-Admin {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator
    )
    if (-not $isAdmin) {
        throw 'Run this script as Administrator.'
    }
}

function Ensure-Node20 {
    try {
        $version = (node -v) -replace '^v', ''
        $major = [int]($version.Split('.')[0])
        if ($major -ge 20) {
            Write-Host "  Node.js v$version detected" -ForegroundColor Green
            return
        }
    } catch {
        # install below
    }

    Write-Host '  Installing Node.js v20...' -ForegroundColor Yellow
    $msiPath = Join-Path $env:TEMP 'node-v20.18.0-x64.msi'
    Invoke-WebRequest -Uri 'https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi' -OutFile $msiPath -UseBasicParsing
    Start-Process msiexec.exe -ArgumentList "/i `"$msiPath`" /qn /norestart" -Wait -NoNewWindow
    Remove-Item $msiPath -Force -ErrorAction SilentlyContinue

    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        throw 'Node.js install failed.'
    }

    $installed = (node -v) -replace '^v', ''
    Write-Host "  Node.js v$installed installed" -ForegroundColor Green
}

function Ensure-Directory([string]$PathValue) {
    if (-not (Test-Path $PathValue)) {
        New-Item -Path $PathValue -ItemType Directory -Force | Out-Null
    }
}

function Try-SetRegistryDword([string]$Path, [string]$Name, [int]$Value) {
    try {
        if (-not (Test-Path $Path)) {
            New-Item -Path $Path -Force | Out-Null
        }
        Set-ItemProperty -Path $Path -Name $Name -Value $Value -Type DWord
        return $true
    } catch {
        return $false
    }
}

function Try-SetAdvancedProperty {
    param(
        [Parameter(Mandatory=$true)] [string]$AdapterName,
        [Parameter(Mandatory=$true)] [string[]]$DisplayNames,
        [Parameter(Mandatory=$true)] [string[]]$Values
    )

    foreach ($propName in $DisplayNames) {
        foreach ($propValue in $Values) {
            try {
                Set-NetAdapterAdvancedProperty -Name $AdapterName -DisplayName $propName -DisplayValue $propValue -NoRestart -ErrorAction Stop | Out-Null
                return "$propName=$propValue"
            } catch {
                # try next combination
            }
        }
    }

    return $null
}

function Configure-WolSettings {
    Write-Host '  Applying WOL settings...' -ForegroundColor DarkGray

    try {
        powercfg /h off | Out-Null
    } catch {
        Write-Host '  WARNING: Could not disable hibernation' -ForegroundColor DarkYellow
    }

    $fastStartupOk = Try-SetRegistryDword -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' -Name 'HiberbootEnabled' -Value 0
    if (-not $fastStartupOk) {
        Write-Host '  WARNING: Could not disable Fast Startup registry flag' -ForegroundColor DarkYellow
    }

    $adapters = Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.Status -ne 'Disabled' }
    foreach ($adapter in $adapters) {
        $name = $adapter.Name
        try { powercfg -deviceenablewake "$name" | Out-Null } catch {}

        try {
            Set-NetAdapterPowerManagement -Name $name -WakeOnMagicPacket Enabled -ErrorAction SilentlyContinue | Out-Null
            Set-NetAdapterPowerManagement -Name $name -AllowComputerToTurnOffDevice Disabled -ErrorAction SilentlyContinue | Out-Null
            Set-NetAdapterPowerManagement -Name $name -WakeOnPattern Enabled -ErrorAction SilentlyContinue | Out-Null
        } catch {}

        $null = Try-SetAdvancedProperty -AdapterName $name -DisplayNames @(
            'Wake on Magic Packet',
            'Wake on MagicPacket',
            'Wake On Magic Packet',
            'Shutdown Wake-On-Lan'
        ) -Values @('Enabled', 'Enable', 'On')

        $null = Try-SetAdvancedProperty -AdapterName $name -DisplayNames @(
            'Energy Efficient Ethernet',
            'EEE',
            'Advanced EEE'
        ) -Values @('Disabled', 'Disable', 'Off')
    }
}

function Stop-And-Remove-Service([string]$Name, [string]$NssmExePath) {
    $ErrorActionPreference = 'Continue'
    Stop-Service -Name $Name -ErrorAction SilentlyContinue
    if (Test-Path $NssmExePath) {
        & $NssmExePath stop $Name 2>$null | Out-Null
        & $NssmExePath remove $Name confirm 2>$null | Out-Null
    }
    sc.exe stop $Name 2>$null | Out-Null
    sc.exe delete $Name 2>$null | Out-Null
    $ErrorActionPreference = 'Stop'
    Start-Sleep -Seconds 2
}

function Resolve-SourceAgentDir {
    if ($SourceAgentDir -and (Test-Path (Join-Path $SourceAgentDir 'dist\index.js'))) {
        return $SourceAgentDir
    }

    if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot 'dist\index.js'))) {
        return $PSScriptRoot
    }

    if ($MyInvocation.MyCommand.Path) {
        $fromPath = Split-Path -Parent $MyInvocation.MyCommand.Path
        if (Test-Path (Join-Path $fromPath 'dist\index.js')) {
            return $fromPath
        }
    }

    return $null
}

function Install-Agent-FromLocal([string]$LocalAgentDir) {
    Write-Host "  Using local agent source: $LocalAgentDir" -ForegroundColor Green

    Ensure-Directory $InstallDir

    Copy-Item (Join-Path $LocalAgentDir 'dist') (Join-Path $InstallDir 'dist') -Recurse -Force
    Copy-Item (Join-Path $LocalAgentDir 'package.json') (Join-Path $InstallDir 'package.json') -Force
    if (Test-Path (Join-Path $LocalAgentDir 'package-lock.json')) {
        Copy-Item (Join-Path $LocalAgentDir 'package-lock.json') (Join-Path $InstallDir 'package-lock.json') -Force
    }
    if (Test-Path (Join-Path $LocalAgentDir 'node_modules')) {
        Copy-Item (Join-Path $LocalAgentDir 'node_modules') (Join-Path $InstallDir 'node_modules') -Recurse -Force
    }
    if (Test-Path (Join-Path $LocalAgentDir 'nssm\nssm.exe')) {
        Ensure-Directory $NssmDir
        Copy-Item (Join-Path $LocalAgentDir 'nssm\nssm.exe') (Join-Path $NssmDir 'nssm.exe') -Force
    }
}

function Install-Agent-FromServer {
    Write-Host '  Local agent source not found; downloading latest agent package from server...' -ForegroundColor Yellow

    $token = $null
    try {
        $loginBody = @{ email = $AdminEmail; password = $AdminPassword } | ConvertTo-Json
        $login = Invoke-RestMethod "$Server/api/auth/login" -Method Post -ContentType 'application/json' -Body $loginBody
        $token = $login.data.token
    } catch {
        throw "Failed to login to $Server as $AdminEmail. Error: $($_.Exception.Message)"
    }

    if (-not $token) {
        throw 'Could not obtain admin token for agent package download.'
    }

    $headers = @{ Authorization = "Bearer $token" }
    $check = Invoke-RestMethod "$Server/api/agent/check-update?current_version=0.0.0&platform=windows" -Headers $headers
    if (-not $check.data -or -not $check.data.download_url) {
        throw 'Server did not return a downloadable agent package.'
    }

    $tempTar = Join-Path $env:TEMP 'lightman-power-agent.tar.gz'
    $downloadUrl = "$Server$($check.data.download_url)"
    Invoke-WebRequest -Uri $downloadUrl -OutFile $tempTar -Headers $headers -UseBasicParsing

    Ensure-Directory $InstallDir
    tar -xzf $tempTar -C $InstallDir
    Remove-Item $tempTar -Force -ErrorAction SilentlyContinue
}

function Ensure-Dependencies {
    if (Test-Path (Join-Path $InstallDir 'node_modules')) {
        Write-Host '  Runtime dependencies already present' -ForegroundColor Green
        return
    }

    Write-Host '  Installing runtime dependencies...' -ForegroundColor Yellow
    Push-Location $InstallDir
    try {
        $ErrorActionPreference = 'Continue'
        npm ci --omit=dev --ignore-scripts 2>&1 | Out-Host
        if ($LASTEXITCODE -ne 0) {
            npm install --omit=dev --ignore-scripts 2>&1 | Out-Host
        }
        $ErrorActionPreference = 'Stop'
    } finally {
        Pop-Location
    }

    if (-not (Test-Path (Join-Path $InstallDir 'node_modules'))) {
        throw 'Dependency installation failed.'
    }
}

function Ensure-Nssm {
    $nssmExe = Join-Path $NssmDir 'nssm.exe'
    if (Test-Path $nssmExe) {
        return $nssmExe
    }

    Ensure-Directory $NssmDir

    if (Test-Path (Join-Path $InstallDir 'nssm\nssm.exe')) {
        Copy-Item (Join-Path $InstallDir 'nssm\nssm.exe') $nssmExe -Force
        return $nssmExe
    }

    Write-Host '  NSSM not found locally; downloading...' -ForegroundColor Yellow
    $zipPath = Join-Path $env:TEMP 'nssm.zip'
    $extractPath = Join-Path $env:TEMP 'nssm-extract'

    $downloaded = $false
    foreach ($url in @('https://nssm.cc/release/nssm-2.24.zip', 'https://nssm.cc/ci/nssm-2.24-101-g897c7ad.zip')) {
        try {
            Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing -TimeoutSec 60
            if ((Test-Path $zipPath) -and ((Get-Item $zipPath).Length -gt 10000)) {
                $downloaded = $true
                break
            }
        } catch {
            # try next URL
        }
    }

    if (-not $downloaded) {
        throw 'Unable to download NSSM. Please place nssm.exe manually at C:\ProgramData\Lightman\nssm\nssm.exe'
    }

    Expand-Archive -Path $zipPath -DestinationPath $extractPath -Force
    $candidate = Get-ChildItem $extractPath -Recurse -Filter 'nssm.exe' | Where-Object { $_.DirectoryName -like '*win64*' } | Select-Object -First 1
    if (-not $candidate) {
        $candidate = Get-ChildItem $extractPath -Recurse -Filter 'nssm.exe' | Select-Object -First 1
    }

    if (-not $candidate) {
        throw 'NSSM archive downloaded but nssm.exe not found.'
    }

    Copy-Item $candidate.FullName $nssmExe -Force
    Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
    Remove-Item $extractPath -Recurse -Force -ErrorAction SilentlyContinue

    return $nssmExe
}

function Write-PowerOnlyConfig {
    $configPath = Join-Path $InstallDir 'agent.config.json'
    $config = @{
        serverUrl = $Server
        deviceSlug = $DeviceSlug
        healthIntervalMs = 60000
        logLevel = 'info'
        logFile = 'agent.log'
        identityFile = '.lightman-identity.json'
        localServices = $false
        powerSchedule = @{
            enableLocalCron = $false
            timezone = $Timezone
            shutdownWarningSeconds = 60
        }
    }

    $json = $config | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText($configPath, $json, [System.Text.UTF8Encoding]::new($false))

    $identityPath = Join-Path $InstallDir '.lightman-identity.json'
    if (Test-Path $identityPath) {
        Remove-Item $identityPath -Force
    }
}

function Install-PowerService([string]$NssmExePath) {
    $nodePath = (Get-Command node).Source

    & $NssmExePath install $ServiceName $nodePath 'dist\index.js' | Out-Null
    & $NssmExePath set $ServiceName AppDirectory $InstallDir | Out-Null
    & $NssmExePath set $ServiceName DisplayName 'LIGHTMAN Power Agent' | Out-Null
    & $NssmExePath set $ServiceName Description 'LIGHTMAN power-only agent (no kiosk takeover)' | Out-Null
    & $NssmExePath set $ServiceName Start SERVICE_AUTO_START | Out-Null
    & $NssmExePath set $ServiceName AppStdout (Join-Path $LogDir 'power-agent-stdout.log') | Out-Null
    & $NssmExePath set $ServiceName AppStderr (Join-Path $LogDir 'power-agent-stderr.log') | Out-Null
    & $NssmExePath set $ServiceName AppStdoutCreationDisposition 4 | Out-Null
    & $NssmExePath set $ServiceName AppStderrCreationDisposition 4 | Out-Null
    & $NssmExePath set $ServiceName AppRotateFiles 1 | Out-Null
    & $NssmExePath set $ServiceName AppRotateBytes 5242880 | Out-Null
    & $NssmExePath set $ServiceName AppRestartDelay 10000 | Out-Null
    & $NssmExePath set $ServiceName AppExit Default Restart | Out-Null

    sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/10000/restart/30000 2>$null | Out-Null

    Start-Service $ServiceName -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3

    $svc = Get-Service $ServiceName -ErrorAction SilentlyContinue
    if (-not $svc) {
        throw "Service '$ServiceName' was not created."
    }

    return $svc
}

function Remove-LocalPasswordIfRequested {
    if (-not $RemovePassword) {
        Write-Host '  Password removal skipped (RemovePassword=false)' -ForegroundColor DarkGray
        return
    }

    if (-not $Username) {
        Write-Host '  Username empty, skipping password removal' -ForegroundColor DarkYellow
        return
    }

    try {
        net user $Username "" 2>$null | Out-Null
        Write-Host "  Password removed for local user '$Username'" -ForegroundColor Green
    } catch {
        Write-Host "  WARNING: Could not remove password for '$Username': $($_.Exception.Message)" -ForegroundColor DarkYellow
    }
}

if (-not $DeviceSlug) {
    $DeviceSlug = Read-Host 'Enter device slug (e.g. kiosk-01)'
}
if (-not $DeviceSlug) {
    throw 'DeviceSlug is required.'
}

Write-Host ''
Write-Host '============================================' -ForegroundColor Cyan
Write-Host '  LIGHTMAN Power-Only Device Setup' -ForegroundColor Cyan
Write-Host '============================================' -ForegroundColor Cyan
Write-Host "  Device slug : $DeviceSlug"
Write-Host "  Server URL  : $Server"
Write-Host "  Install dir : $InstallDir"
Write-Host "  Service     : $ServiceName"
Write-Host ''

Require-Admin

Write-Host '[1/9] Checking Node.js...' -ForegroundColor Yellow
Ensure-Node20

Write-Host '[2/9] Configuring Wake-on-LAN settings...' -ForegroundColor Yellow
Configure-WolSettings

Write-Host '[3/9] Preparing directories...' -ForegroundColor Yellow
Ensure-Directory $InstallDir
Ensure-Directory $LogDir
Ensure-Directory $NssmDir

$nssmExe = Join-Path $NssmDir 'nssm.exe'
Write-Host '[4/9] Cleaning existing power-agent service (if any)...' -ForegroundColor Yellow
Stop-And-Remove-Service -Name $ServiceName -NssmExePath $nssmExe

Write-Host '[5/9] Installing agent runtime...' -ForegroundColor Yellow
$localSource = Resolve-SourceAgentDir
if ($localSource) {
    Install-Agent-FromLocal -LocalAgentDir $localSource
} else {
    Install-Agent-FromServer
}

Write-Host '[6/9] Ensuring dependencies and NSSM...' -ForegroundColor Yellow
Ensure-Dependencies
$nssmExe = Ensure-Nssm

Write-Host '[7/9] Writing power-only agent config...' -ForegroundColor Yellow
Write-PowerOnlyConfig

Write-Host '[8/9] Installing and starting Windows service...' -ForegroundColor Yellow
$svc = Install-PowerService -NssmExePath $nssmExe

Write-Host '[9/9] Applying password preference...' -ForegroundColor Yellow
Remove-LocalPasswordIfRequested

Write-Host ''
Write-Host '============================================' -ForegroundColor Green
Write-Host '  POWER-ONLY SETUP COMPLETE' -ForegroundColor Green
Write-Host '============================================' -ForegroundColor Green
Write-Host "  Device slug : $DeviceSlug"
Write-Host "  Server URL  : $Server"
Write-Host "  Service     : $($svc.Status)"
Write-Host "  Logs        : $LogDir"
Write-Host ''
Write-Host 'What this script changed:' -ForegroundColor DarkGray
Write-Host '  - Applied WOL-ready network/power settings' -ForegroundColor DarkGray
Write-Host '  - Installed a separate LIGHTMAN power agent service' -ForegroundColor DarkGray
Write-Host '  - Enabled provisioning/connection for power commands' -ForegroundColor DarkGray
Write-Host '  - Did NOT enable kiosk mode or shell replacement' -ForegroundColor DarkGray
Write-Host '  - Did NOT apply display hardening/lock-screen tweaks' -ForegroundColor DarkGray
Write-Host ''
Write-Host 'Next:' -ForegroundColor DarkGray
Write-Host '  1) In LIGHTMAN admin, confirm device appears as connected.' -ForegroundColor DarkGray
Write-Host '  2) Use Power On / Power Off / Restart from Device Detail.' -ForegroundColor DarkGray
Write-Host ''
