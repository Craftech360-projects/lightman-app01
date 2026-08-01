# setup-all.ps1  (lives in scripts/, invoked by ..\setup-all.bat)
# One-shot first-run setup for a fresh clone of LIGHTMAN (Windows, local-only).
# Does NOT touch any remote server. This is the Windows counterpart to setup.sh.
#
#   Step 1  Check prerequisites (Docker, Node, git, npm, tar, curl)
#   Step 2  Verify the committed .env.production is present
#   Step 3  Ensure the local Docker Desktop compose override exists (bridge networking)
#   Step 4  Start the Mosquitto MQTT broker (standalone eclipse-mosquitto container)
#   Step 5  Build & start the Docker app stack and wait until it's healthy
#   Step 6  Open the Windows firewall (TCP 3401 server, TCP 1883 MQTT)
#   Step 7  Build & upload the agent package to the local server
#
# Run via the repo-root wrapper setup-all.bat (right-click -> Run as administrator
# so the firewall step can create rules), or directly:
#   powershell -ExecutionPolicy Bypass -File scripts\setup-all.ps1

$ErrorActionPreference = 'Stop'

# Native commands (docker, docker compose) routinely write warnings and build
# progress to stderr even on success (e.g. "WARNING: No blkio throttle
# .read_bps_device support"). On Windows PowerShell 5.1, any native stderr line is
# wrapped as a NativeCommandError ErrorRecord, and with $ErrorActionPreference='Stop'
# that ErrorRecord TERMINATES the whole script - even though the command exited 0.
# That is what made this script bail right after the Docker check and never build.
#
# Invoke-Native runs a native command with error handling temporarily relaxed so
# stderr can't abort us, then enforces success via $LASTEXITCODE only. Use it for
# every native call whose stderr we don't want to be fatal.
function Invoke-Native {
  param([scriptblock]$Command)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $Command 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }
  return $LASTEXITCODE
}

# Repo root is the parent of this scripts/ folder; compose + .env live there.
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

function Section($t) { Write-Host ""; Write-Host "==> $t" -ForegroundColor Cyan }
function Ok($t)      { Write-Host "  [OK]  $t" -ForegroundColor Green }
function Warn($t)    { Write-Host "  [! ]  $t" -ForegroundColor Yellow }
function Fail($t)    { Write-Host "  [X ]  $t" -ForegroundColor Red }

# ---------------------------------------------------------------------------
# Step 1 - Prerequisites
# ---------------------------------------------------------------------------
Section "Step 1: Checking prerequisites (already-installed tools are skipped)"

function Have($name) { return [bool](Get-Command $name -ErrorAction SilentlyContinue) }

function Refresh-Path {
  $machine = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
  $user    = [System.Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$machine;$user"
}

# Already installed -> skip and move on. Missing -> try winget, else point at a link.
function Ensure-Tool($name, $wingetId, $hint) {
  if (Have $name) { Ok "$name already installed - skipping"; return $true }
  Warn "$name not found - attempting install via winget..."
  if (Have "winget") {
    winget install --id $wingetId -e --silent --accept-package-agreements --accept-source-agreements
    Refresh-Path
    if (Have $name) { Ok "$name installed"; return $true }
    Warn "$name was installed but isn't on PATH yet - open a new terminal and re-run."
    return $false
  }
  Fail "$name missing and winget is unavailable. $hint"
  return $false
}

$haveDocker = Ensure-Tool "docker" "Docker.DockerDesktop" "Install Docker Desktop: https://www.docker.com/products/docker-desktop/"
$haveNode   = Ensure-Tool "node"   "OpenJS.NodeJS.LTS"    "Install Node.js 20+: https://nodejs.org/"
$haveGit    = Ensure-Tool "git"    "Git.Git"              "Install Git: https://git-scm.com/"
# npm ships with Node; tar/curl ship with Windows 10/11 - just check, no install.
$haveNpm  = Have "npm";  if ($haveNpm)  { Ok "npm already installed - skipping" }  else { Warn "npm not found (comes with Node.js)." }
$haveTar  = Have "tar";  if ($haveTar)  { Ok "tar already installed - skipping" }  else { Warn "tar not found (ships with Windows 10/11)." }
$haveCurl = Have "curl"; if ($haveCurl) { Ok "curl already installed - skipping" } else { Warn "curl not found (ships with Windows 10/11)." }

if (-not $haveDocker) { Fail "Docker is required to run the stack. Install it, then re-run."; exit 1 }

# Is the Docker daemon actually running? Route through Invoke-Native so Docker's
# harmless stderr warnings can't terminate the script; rely on the exit code.
$null = Invoke-Native { docker info }
if ($LASTEXITCODE -ne 0) {
  Fail "Docker is installed but the daemon isn't running. Start Docker Desktop, then re-run."
  exit 1
}
Ok "Docker daemon is running"

# ---------------------------------------------------------------------------
# Step 2 - Environment (kept committed/ready in the repo)
# ---------------------------------------------------------------------------
Section "Step 2: Verifying environment (.env.production)"

if (-not (Test-Path ".env.production")) {
  Fail ".env.production is missing (it should be committed in the repo). Aborting."
  exit 1
}
Ok ".env.production present - ready to use, no edits needed for local"

if (Select-String -Path ".env.production" -Pattern "JWT_SECRET=CHANGE_ME" -Quiet) {
  Warn "JWT_SECRET is still the committed placeholder (fine for a local box, replace it for anything internet-facing)."
}

# ---------------------------------------------------------------------------
# Step 3 - Local compose override (Windows Docker Desktop networking)
# ---------------------------------------------------------------------------
# The committed docker-compose.yml uses `network_mode: host`, which is correct on
# the Linux server but drops published ports on Docker Desktop, so localhost:3401
# would hang. The override (gitignored, so a fresh clone lacks it) restores bridge
# networking + published ports. Generate it only when missing; never overwrite.
Section "Step 3: Ensuring local compose override (docker-compose.override.yml)"

if (Test-Path "docker-compose.override.yml") {
  Ok "docker-compose.override.yml already present - leaving it untouched"
} else {
  $override = @'
# LOCAL-ONLY override (Windows Docker Desktop) - auto-generated by setup-all.
# The committed docker-compose.yml uses `network_mode: host`, which is correct
# on the Linux production server but drops published ports on Docker Desktop,
# making the services unreachable from the Windows host. This override restores
# bridge networking + published ports for local development.
# Do NOT commit / deploy this file to the production server (it is gitignored).
services:
  lightman-db:
    network_mode: bridge
    ports:
      - "5432:5432"

  lightman-app:
    network_mode: bridge
    # Bind IPv4 only. Without the explicit 0.0.0.0 host IP, Docker also publishes
    # on [::]:3401, and Windows resolves `localhost` to ::1 first - Docker Desktop
    # accepts that IPv6 connection but never forwards it, so `localhost:3401` hangs.
    # Binding IPv4-only makes ::1 refuse fast and the browser fall back to 127.0.0.1.
    ports:
      - "0.0.0.0:${PORT:-3401}:${PORT:-3401}"
'@
  Set-Content -Path "docker-compose.override.yml" -Value $override -Encoding ASCII
  Ok "Generated docker-compose.override.yml for Docker Desktop bridge networking"
}

# ---------------------------------------------------------------------------
# Step 4 - Mosquitto MQTT broker (standalone container)
# ---------------------------------------------------------------------------
# The broker is not part of docker-compose, but .env.production ships
# MQTT_URL=mqtt://host.docker.internal:1883 so the server expects it. Run the
# eclipse-mosquitto image with the repo's committed config + persistence dir.
Section "Step 4: Starting the Mosquitto MQTT broker (lightman-mqtt on 1883)"

$mqttName = "lightman-mqtt"
# Forward slashes for the -v mounts (Docker Desktop is happier with them on Windows).
$repoFwd  = $RepoRoot -replace '\\', '/'

$mqttRunning = (Invoke-Native { docker ps    --filter "name=^$mqttName$" --format "{{.Names}}" }) -eq $mqttName
$mqttExists  = (Invoke-Native { docker ps -a --filter "name=^$mqttName$" --format "{{.Names}}" }) -eq $mqttName

if ($mqttRunning) {
  Ok "MQTT broker '$mqttName' already running - skipping"
} elseif ($mqttExists) {
  $null = Invoke-Native { docker start $mqttName }
  if ($LASTEXITCODE -eq 0) { Ok "Started existing MQTT broker '$mqttName'" }
  else { Warn "Couldn't start existing '$mqttName' container. Check: docker logs $mqttName" }
} else {
  # First run pulls the image; the "Unable to find image locally" line goes to
  # stderr, so route through Invoke-Native to keep it from aborting the script.
  $null = Invoke-Native {
    docker run -d --name $mqttName --restart unless-stopped `
      -p 1883:1883 `
      -v "${repoFwd}/mosquitto/config:/mosquitto/config" `
      -v "${repoFwd}/mosquitto/data:/mosquitto/data" `
      eclipse-mosquitto:2
  }
  if ($LASTEXITCODE -eq 0) {
    Ok "MQTT broker '$mqttName' started on tcp://localhost:1883 (anonymous, LAN-only)"
  } else {
    Warn "Failed to start the MQTT broker. The server will run with MQTT disabled until it's up."
    Warn "Retry: docker run -d --name $mqttName --restart unless-stopped -p 1883:1883 -v ""${repoFwd}/mosquitto/config:/mosquitto/config"" -v ""${repoFwd}/mosquitto/data:/mosquitto/data"" eclipse-mosquitto:2"
  }
}

# ---------------------------------------------------------------------------
# Step 5 - Build & start the app stack (prerequisite for the agent upload below)
# ---------------------------------------------------------------------------
Section "Step 5: Building and starting the Docker app stack"

# Postgres lives under the compose `full` profile. On a fresh box there is no
# lightman-db yet, so include it; if one already exists (managed separately),
# omit the profile and reuse it to avoid a container-name clash.
$dbExists = (Invoke-Native { docker ps -a --filter "name=^lightman-db$" --format "{{.Names}}" }) -eq "lightman-db"
$composeArgs = @("compose", "--env-file", ".env.production")
if ($dbExists) {
  Ok "Existing 'lightman-db' detected - reusing it (not starting the compose 'full' profile)"
} else {
  Warn "No 'lightman-db' container found - starting Postgres from the compose 'full' profile"
  $composeArgs += @("--profile", "full")
}
$composeArgs += @("up", "-d", "--build")

# `docker compose ... --build` streams all build progress to stderr; run it through
# Invoke-Native so that output is shown but can't terminate the script. Success is
# judged solely by the exit code.
Invoke-Native { & docker @composeArgs }
if ($LASTEXITCODE -ne 0) { Fail "docker compose failed. See output above."; exit 1 }

# --- Wait for the server to become healthy (still part of Step 5) ---
Write-Host "  Waiting for the server to become healthy (up to ~3 min on first build)" -NoNewline
$ready = $false
foreach ($i in 1..60) {
  try {
    $r = Invoke-WebRequest "http://localhost:3401/api/health" -UseBasicParsing -TimeoutSec 3
    # 200 alone only means HTTP is up; wait for the DB-connected "ok" status.
    if ($r.Content -match '"status"\s*:\s*"ok"') { $ready = $true; break }
  } catch {
    # Server not listening yet (or still migrating) - keep polling.
  }
  Start-Sleep -Seconds 3
  Write-Host "." -NoNewline
}
Write-Host ""

if (-not $ready) {
  Warn "Server didn't report healthy on http://localhost:3401 in time."
  Warn "Check logs:  docker compose --env-file .env.production logs -f lightman-app"
  Warn "Skipping the agent upload (it needs the server running)."
  # Still try the firewall step below so LAN access is ready once it comes up.
  $skipAgent = $true
} else {
  Ok "Server is up at http://localhost:3401  (login: admin@hilight.local / admin123)"
  $skipAgent = $false
}

# ---------------------------------------------------------------------------
# Step 6 - Open the Windows firewall so kiosks / ESP32 devices on the LAN can connect.
# Docker publishes the ports on all interfaces, but Windows blocks inbound LAN
# connections without an allow rule. Adding rules needs Administrator.
# ---------------------------------------------------------------------------
Section "Step 6: Opening firewall for the LAN (inbound TCP 3401 + 1883)"

function Ensure-FirewallRule($displayName, $port) {
  try {
    if (Get-NetFirewallRule -DisplayName $displayName -ErrorAction SilentlyContinue) {
      Ok "Firewall rule '$displayName' already exists - skipping"
    } else {
      New-NetFirewallRule -DisplayName $displayName -Direction Inbound -Action Allow `
        -Protocol TCP -LocalPort $port -Profile Any -ErrorAction Stop | Out-Null
      Ok "Created inbound allow rule for TCP $port ('$displayName')"
    }
  } catch {
    Warn "Couldn't add the firewall rule '$displayName' (needs Administrator)."
    Warn "Right-click setup-all.bat -> 'Run as administrator', OR run this in an elevated PowerShell:"
    Warn "  New-NetFirewallRule -DisplayName ""$displayName"" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -Profile Any"
  }
}

Ensure-FirewallRule "LIGHTMAN Server (3401)" 3401
Ensure-FirewallRule "LIGHTMAN MQTT (1883)"   1883

# ---------------------------------------------------------------------------
# Step 7 - Build & upload the agent package
# ---------------------------------------------------------------------------
Section "Step 7: Building and uploading the agent package"

if ($skipAgent) {
  Warn "Server wasn't healthy - skipping agent build/upload."
  Warn "Retry once it's up: scripts\auto-deploy-agent.ps1 -Force -Platforms windows -LightmanUrl http://localhost:3401"
} elseif (-not ($haveNode -and $haveNpm -and $haveTar -and $haveCurl)) {
  Warn "Missing node/npm/tar/curl - skipping agent build."
  Warn "Install them, then run: scripts\auto-deploy-agent.ps1 -Force -Platforms windows -LightmanUrl http://localhost:3401"
} else {
  try {
    # auto-deploy-agent.ps1 lives in this same scripts/ folder.
    & "$PSScriptRoot\auto-deploy-agent.ps1" -Force -Platforms windows -LightmanUrl "http://localhost:3401"
    Ok "Agent package built and uploaded."
  } catch {
    Warn "Agent build/upload failed: $($_.Exception.Message)"
    Warn "You can retry later with: scripts\auto-deploy-agent.ps1 -Force -Platforms windows -LightmanUrl http://localhost:3401"
  }
}

# ---------------------------------------------------------------------------
Section "Setup complete"
Write-Host "  Admin UI : http://localhost:3401" -ForegroundColor Green
Write-Host "  Login    : admin@hilight.local / admin123" -ForegroundColor Green
Write-Host "  MQTT     : tcp://localhost:1883  (container: lightman-mqtt)" -ForegroundColor Green
Write-Host "  Logs     : docker compose --env-file .env.production logs -f lightman-app"
Write-Host "  Rebuild after a code change: docker compose --env-file .env.production up -d --build"
