# LIGHTMAN Agent - One-Line Installer & Updater
# Usage: powershell -ep bypass -c "irm 'http://192.168.10.100:8888/setup.ps1' | iex"

$ErrorActionPreference = 'Stop'
$Server = 'http://192.168.10.100:3401'
$InstallDir = 'C:\Program Files\Lightman\Agent'
$LogDir = 'C:\ProgramData\Lightman\logs'
$NssmDir = 'C:\ProgramData\Lightman\nssm'
$NssmExe = "$NssmDir\nssm.exe"
$ServiceName = 'LightmanAgent'
$TempFile = "$env:TEMP\lightman-update.tar.gz"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host 'ERROR: Run as Administrator!' -ForegroundColor Red; exit 1 }

Write-Host ''
Write-Host '============================================' -ForegroundColor Cyan
Write-Host '  LIGHTMAN Agent Setup' -ForegroundColor Cyan
Write-Host '============================================' -ForegroundColor Cyan
Write-Host ''

$isUpdate = Test-Path "$InstallDir\dist\index.js"
$idFile = Join-Path $InstallDir '.lightman-identity.json'

if ($isUpdate) {
    Write-Host 'MODE: Update (existing agent found)' -ForegroundColor Green
    try {
        $cfg = Get-Content (Join-Path $InstallDir 'agent.config.json') -Raw | ConvertFrom-Json
        Write-Host "  Slug: $($cfg.deviceSlug)"
    } catch {}
} else {
    Write-Host 'MODE: Fresh Install' -ForegroundColor Yellow
}
Write-Host ''

# --- Node.js ---
Write-Host '[1] Checking Node.js...' -ForegroundColor Yellow
try {
    $nv = (node -v) -replace 'v',''
    if ([int]($nv.Split('.')[0]) -lt 20) { throw 'old' }
    Write-Host "  Node.js v$nv"
} catch {
    Write-Host '  Installing Node.js v20...' -ForegroundColor Yellow
    $msi = "$env:TEMP\node-setup.msi"
    Invoke-WebRequest -Uri 'https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi' -OutFile $msi -UseBasicParsing
    Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait -NoNewWindow
    Remove-Item $msi -Force -ErrorAction SilentlyContinue
    $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host '  FATAL: Node.js install failed!' -ForegroundColor Red; exit 1 }
    Write-Host '  Node.js installed' -ForegroundColor Green
}

# --- Download latest agent ---
Write-Host '[2] Downloading latest agent...' -ForegroundColor Yellow
$headers = @{}
$currentVer = '0.0.0'
if (Test-Path $idFile) {
    $id = Get-Content $idFile -Raw | ConvertFrom-Json
    $headers['Authorization'] = "Bearer $($id.apiKey)"
    try { $currentVer = (Get-Content (Join-Path $InstallDir 'package.json') -Raw | ConvertFrom-Json).version } catch {}
}
if (-not $headers['Authorization']) {
    $login = Invoke-RestMethod "$Server/api/auth/login" -Method Post -ContentType 'application/json' -Body '{"email":"admin@lightman.local","password":"admin123"}'
    $headers['Authorization'] = "Bearer $($login.data.token)"
}

$check = Invoke-RestMethod "$Server/api/agent/check-update?current_version=$currentVer&platform=windows" -Headers $headers
if (-not $check.data.update_available -and $isUpdate) {
    Write-Host "  Already on latest version (v$currentVer)" -ForegroundColor Green
    Write-Host 'Press any key to close...'; $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
    exit 0
}

$ver = $check.data.version
$dlUrl = "$Server$($check.data.download_url)"
Write-Host "  Version: $ver"
Invoke-WebRequest -Uri $dlUrl -OutFile $TempFile -Headers $headers
Write-Host '  Downloaded' -ForegroundColor Green

# --- Stop service ---
Write-Host '[3] Stopping agent...' -ForegroundColor Yellow
$ErrorActionPreference = 'Continue'
Stop-Service $ServiceName -ErrorAction SilentlyContinue
if (Test-Path $NssmExe) { & $NssmExe stop $ServiceName 2>$null }
Start-Sleep 2
$ErrorActionPreference = 'Stop'

# --- Dirs and backup ---
Write-Host '[4] Preparing directories...' -ForegroundColor Yellow
foreach ($d in @($InstallDir, $LogDir, $NssmDir)) {
    New-Item -ItemType Directory -Force -Path $d -ErrorAction SilentlyContinue | Out-Null
}
if ($isUpdate) {
    $backup = "$InstallDir-backup"
    if (Test-Path $backup) { Remove-Item $backup -Recurse -Force }
    Copy-Item $InstallDir $backup -Recurse -Force
    Write-Host '  Backup created'
}

# --- Extract ---
Write-Host '[5] Installing agent files...' -ForegroundColor Yellow
tar -xzf $TempFile -C $InstallDir
Remove-Item $TempFile -Force -ErrorAction SilentlyContinue
Write-Host '  Extracted' -ForegroundColor Green

# Copy updated shell bat to install root (where Windows shell replacement points)
$shellSrc = Join-Path $InstallDir 'scripts\lightman-shell.bat'
if (Test-Path $shellSrc) {
    Copy-Item $shellSrc (Join-Path $InstallDir 'lightman-shell.bat') -Force
    Write-Host '  Updated shell bat' -ForegroundColor Green
}

# Ensure shellMode is true in config (so agent doesn't fight bat file over Chrome)
$cfgPath = Join-Path $InstallDir 'agent.config.json'
if (Test-Path $cfgPath) {
    try {
        $cfg = Get-Content $cfgPath -Raw | ConvertFrom-Json
        $needsWrite = $false
        if ($cfg.kiosk -and $cfg.kiosk.PSObject.Properties['shellMode'] -and $cfg.kiosk.shellMode -eq $true) {
            # already set
        } elseif ($cfg.kiosk) {
            $cfg.kiosk | Add-Member -NotePropertyName shellMode -NotePropertyValue $true -Force
            $needsWrite = $true
        }
        if ($needsWrite) {
            $json = $cfg | ConvertTo-Json -Depth 5
            $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
            [System.IO.File]::WriteAllText($cfgPath, $json, $utf8NoBom)
            Write-Host '  shellMode set to true' -ForegroundColor Green
        }
    } catch {
        Write-Host "  WARNING: Could not update shellMode: $_" -ForegroundColor Yellow
    }
}

# --- Fresh install only ---
if (-not $isUpdate) {
    $Slug = Read-Host 'Enter device slug (e.g. a-av03)'
    if (-not $Slug) { Write-Host 'FATAL: Slug is required!' -ForegroundColor Red; exit 1 }

    # Chrome
    Write-Host '[6] Ensuring Chrome...' -ForegroundColor Yellow
    $chromePath = $null
    foreach ($p in @('C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Google\Chrome\Application\chrome.exe')) {
        if (Test-Path $p) { $chromePath = $p; break }
    }
    if (-not $chromePath) {
        Write-Host '  Installing Chrome...' -ForegroundColor Yellow
        $msi = "$env:TEMP\chrome.msi"
        Invoke-WebRequest -Uri 'https://dl.google.com/dl/chrome/install/googlechromestandaloneenterprise64.msi' -OutFile $msi -UseBasicParsing
        Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait -NoNewWindow
        Remove-Item $msi -Force -ErrorAction SilentlyContinue
        $chromePath = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
    }
    Write-Host "  Chrome: $chromePath"

    # Config
    Write-Host '[7] Generating config...' -ForegroundColor Yellow
    $configJson = @"
{
  "serverUrl": "$Server",
  "deviceSlug": "$Slug",
  "healthIntervalMs": 60000,
  "logLevel": "info",
  "logFile": "agent.log",
  "identityFile": ".lightman-identity.json",
  "localServices": false,
  "kiosk": {
    "browserPath": "$($chromePath -replace '\\','\\')",
    "defaultUrl": "http://localhost:3403/display/$Slug",
    "extraArgs": ["--start-fullscreen","--disable-translate","--disable-extensions","--autoplay-policy=no-user-gesture-required","--user-data-dir=C:\\ProgramData\\Lightman\\chrome-kiosk"],
    "pollIntervalMs": 10000,
    "maxCrashesInWindow": 10,
    "crashWindowMs": 300000,
    "shellMode": true
  },
  "powerSchedule": {
    "shutdownCron": "0 19 * * *",
    "startupCron": "0 8 * * *",
    "timezone": "Asia/Kolkata",
    "shutdownWarningSeconds": 60
  }
}
"@
    [IO.File]::WriteAllText((Join-Path $InstallDir 'agent.config.json'), $configJson, [Text.UTF8Encoding]::new($false))

    # NSSM
    Write-Host '[8] Setting up NSSM...' -ForegroundColor Yellow
    if (-not (Test-Path $NssmExe)) {
        $bundled = Join-Path $InstallDir 'nssm\nssm.exe'
        if (Test-Path $bundled) {
            Copy-Item $bundled $NssmExe -Force
        } else {
            $z = "$env:TEMP\nssm.zip"
            Invoke-WebRequest -Uri 'https://nssm.cc/release/nssm-2.24.zip' -OutFile $z -UseBasicParsing
            Expand-Archive $z "$env:TEMP\nssm-x" -Force
            $f = Get-ChildItem "$env:TEMP\nssm-x" -Recurse -Filter 'nssm.exe' | Where-Object { $_.DirectoryName -like '*win64*' } | Select-Object -First 1
            if ($f) { Copy-Item $f.FullName $NssmExe -Force }
            Remove-Item $z,"$env:TEMP\nssm-x" -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    if (-not (Test-Path $NssmExe)) { Write-Host 'FATAL: NSSM not available!' -ForegroundColor Red; exit 1 }

    # Service
    Write-Host '[9] Installing Windows Service...' -ForegroundColor Yellow
    $ErrorActionPreference = 'Continue'
    & $NssmExe stop $ServiceName 2>$null
    & $NssmExe remove $ServiceName confirm 2>$null
    sc.exe delete $ServiceName 2>$null
    Start-Sleep 2
    $ErrorActionPreference = 'Stop'

    $nodePath = (Get-Command node).Source
    & $NssmExe install $ServiceName $nodePath 'dist\index.js'
    & $NssmExe set $ServiceName AppDirectory $InstallDir
    & $NssmExe set $ServiceName DisplayName 'LIGHTMAN Agent'
    & $NssmExe set $ServiceName Description 'LIGHTMAN kiosk agent'
    & $NssmExe set $ServiceName Start SERVICE_AUTO_START
    & $NssmExe set $ServiceName AppStdout "$LogDir\service-stdout.log"
    & $NssmExe set $ServiceName AppStderr "$LogDir\service-stderr.log"
    & $NssmExe set $ServiceName AppStdoutCreationDisposition 4
    & $NssmExe set $ServiceName AppStderrCreationDisposition 4
    & $NssmExe set $ServiceName AppRotateFiles 1
    & $NssmExe set $ServiceName AppRotateBytes 5242880
    & $NssmExe set $ServiceName AppRestartDelay 10000
    & $NssmExe set $ServiceName AppExit Default Restart
    sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/10000/restart/30000 2>$null

    # Kiosk hardening
    Write-Host '[10] Configuring kiosk mode...' -ForegroundColor Yellow
    powercfg /change monitor-timeout-ac 0 2>&1 | Out-Null
    powercfg /change standby-timeout-ac 0 2>&1 | Out-Null
    powercfg /change hibernate-timeout-ac 0 2>&1 | Out-Null
    $LP = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\Personalization'
    if (-not (Test-Path $LP)) { New-Item -Path $LP -Force | Out-Null }
    Set-ItemProperty -Path $LP -Name 'NoLockScreen' -Value 1
    $WU = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
    if (-not (Test-Path $WU)) { New-Item -Path $WU -Force | Out-Null }
    Set-ItemProperty -Path $WU -Name 'NoAutoRebootWithLoggedOnUsers' -Value 1
    Set-ItemProperty -Path $WU -Name 'AUOptions' -Value 2
    $WER = 'HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting'
    if (-not (Test-Path $WER)) { New-Item -Path $WER -Force | Out-Null }
    Set-ItemProperty -Path $WER -Name 'DontShowUI' -Value 1
    Set-ItemProperty -Path $WER -Name 'Disabled' -Value 1
    Write-Host '  Kiosk hardening applied' -ForegroundColor Green

    # Set kiosk password (used for auto-login and SSH)
    $KioskPass = Read-Host 'Enter kiosk password (for auto-login & SSH)'
    if (-not $KioskPass) { $KioskPass = 'Light123' }
    net user $env:USERNAME $KioskPass 2>$null | Out-Null

    # Shell replacement: use lightman-shell.bat instead of explorer.exe
    Write-Host '[11] Setting shell replacement...' -ForegroundColor Yellow
    $shellBat = Join-Path $InstallDir 'lightman-shell.bat'
    $winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'
    Set-ItemProperty -Path $winlogon -Name 'Shell' -Value "`"$shellBat`""
    Set-ItemProperty -Path $winlogon -Name 'AutoAdminLogon' -Value '1'
    Set-ItemProperty -Path $winlogon -Name 'DefaultUserName' -Value $env:USERNAME
    Set-ItemProperty -Path $winlogon -Name 'DefaultDomainName' -Value $env:COMPUTERNAME
    Set-ItemProperty -Path $winlogon -Name 'DefaultPassword' -Value $KioskPass
    Write-Host '  Shell replacement enabled (reboot to activate)' -ForegroundColor Green

    # Install OpenSSH for remote management
    Write-Host '[12] Installing OpenSSH...' -ForegroundColor Yellow
    $sshCap = Get-WindowsCapability -Online | Where-Object { $_.Name -like 'OpenSSH.Server*' }
    if ($sshCap -and $sshCap.State -ne 'Installed') {
        try {
            Add-WindowsCapability -Online -Name $sshCap.Name | Out-Null
        } catch {
            Write-Host "  Could not install via Windows Update, trying portable..." -ForegroundColor Yellow
            $z = "$env:TEMP\openssh.zip"
            Invoke-WebRequest -Uri "$Server/storage/OpenSSH.zip" -OutFile $z -UseBasicParsing -ErrorAction SilentlyContinue
            if (Test-Path $z) {
                Expand-Archive $z 'C:\OpenSSH' -Force
                & 'C:\OpenSSH\OpenSSH-Win64\install-sshd.ps1'
                Remove-Item $z -Force -ErrorAction SilentlyContinue
            }
        }
    }
    Start-Service sshd -ErrorAction SilentlyContinue
    Set-Service sshd -StartupType Automatic -ErrorAction SilentlyContinue
    netsh advfirewall firewall add rule name='OpenSSH' dir=in action=allow protocol=TCP localport=22 2>$null | Out-Null
    Write-Host '  OpenSSH ready' -ForegroundColor Green
}

# --- Start service ---
Write-Host '[13] Starting agent...' -ForegroundColor Yellow
Start-Service $ServiceName -ErrorAction SilentlyContinue
Start-Sleep 3
$svc = Get-Service $ServiceName -ErrorAction SilentlyContinue

Write-Host ''
Write-Host '============================================' -ForegroundColor Green
if ($isUpdate) {
    Write-Host "  UPDATED to $ver" -ForegroundColor Green
} else {
    Write-Host "  INSTALLED $ver" -ForegroundColor Green
    Write-Host "  Slug: $Slug" -ForegroundColor Green
}
Write-Host "  Service: $($svc.Status)" -ForegroundColor $(if ($svc.Status -eq 'Running'){'Green'}else{'Yellow'})
Write-Host '============================================' -ForegroundColor Green
Write-Host ''
if (-not $isUpdate) {
    Write-Host '  Check agent logs for pairing code:' -ForegroundColor Yellow
    Write-Host "  Get-Content '$LogDir\service-stdout.log' -Tail 20" -ForegroundColor DarkGray
    Write-Host ''
    Write-Host '  BIOS (manual):' -ForegroundColor Red
    Write-Host '    After Power Loss = Power On' -ForegroundColor Red
    Write-Host '    Wake-on-LAN = Enabled' -ForegroundColor Red
    Write-Host ''
}
Write-Host 'Press any key to close...'
$null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
