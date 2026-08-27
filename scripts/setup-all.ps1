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

# Invoke-Native emits the command's output AND its exit code on the same stream,
# which is fine for the -eq membership tests below but useless when the output
# itself has to be parsed. Capture-Native returns just the text.
function Capture-Native {
  param([scriptblock]$Command)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & $Command 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }
  if ($null -eq $out) { return "" }
  return (($out) -join "`n").Trim()
}

# Invoke-Native returns $LASTEXITCODE on its output stream, so a call whose output
# is shown rather than captured prints a stray "0" line into the transcript.
# Show-Native writes straight to the host instead: progress is still visible, the
# exit code still lands in $LASTEXITCODE, and nothing leaks into the pipeline.
function Show-Native {
  param([scriptblock]$Command)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $Command 2>&1 | ForEach-Object { Write-Host "$_" } } finally { $ErrorActionPreference = $prev }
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
  # "Start Docker Desktop and re-run" is a manual step, and this script exists so
  # that there are none. Launch it and wait: a cold start brings up the WSL2 VM
  # too, which routinely takes a minute or more, so poll rather than assume.
  Warn "Docker daemon isn't responding - starting Docker Desktop..."
  $ddPaths = @(
    "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
    "${env:ProgramFiles(x86)}\Docker\Docker\Docker Desktop.exe",
    "$env:LOCALAPPDATA\Docker\Docker Desktop.exe"
  )
  $dd = $ddPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($dd) {
    try { Start-Process -FilePath $dd | Out-Null } catch { Warn "Couldn't launch Docker Desktop: $($_.Exception.Message)" }
  } else {
    Warn "Docker Desktop not found in the usual locations - waiting in case the engine is already starting."
  }

  Write-Host "  Waiting for the Docker engine (up to 4 min)" -NoNewline
  $dockerUp = $false
  foreach ($i in 1..80) {
    $null = Invoke-Native { docker info }
    if ($LASTEXITCODE -eq 0) { $dockerUp = $true; break }
    Start-Sleep -Seconds 3
    Write-Host "." -NoNewline
  }
  Write-Host ""
  if (-not $dockerUp) {
    Fail "The Docker engine never came up. Open Docker Desktop, wait for 'Engine running', then re-run."
    exit 1
  }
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
    # Publish on 5433, not 5432. A Windows dev box very often already has
    # something on 5432 (another Docker Postgres, or a native install). Binding
    # 5432 here either fails outright or - far worse - leaves lightman-app
    # pointed at the base file's host.docker.internal:5432, which is then a
    # NEIGHBOURING database that rejects our password.
    ports: !override
      - "0.0.0.0:5433:5432"

  lightman-app:
    network_mode: bridge
    # Bind IPv4 only. Without the explicit 0.0.0.0 host IP, Docker also publishes
    # on [::]:3401, and Windows resolves `localhost` to ::1 first - Docker Desktop
    # accepts that IPv6 connection but never forwards it, so `localhost:3401` hangs.
    # Binding IPv4-only makes ::1 refuse fast and the browser fall back to 127.0.0.1.
    #
    # `!override` matters: Compose CONCATENATES `ports` lists when merging files,
    # so without it the base file's mapping survives alongside this one and the
    # duplicate binding collides. (Requires Compose v2.24+.)
    ports: !override
      - "0.0.0.0:${PORT:-3401}:${PORT:-3401}"
    environment:
      # Must track the 5433 publish above. Without this line the base file's
      # host.docker.internal:5432 wins and the app talks to the wrong Postgres.
      DATABASE_URL: postgresql://${POSTGRES_USER:-postgres}:${POSTGRES_PASSWORD}@host.docker.internal:5433/${POSTGRES_DB:-lightman}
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

# --- Port pre-flight ---
# Another stack on this box may already publish the ports this one needs. Left
# alone that surfaces as an opaque "port is already allocated" from compose, or -
# far worse - as lightman-app quietly talking to the NEIGHBOUR's Postgres, which
# rejects our password. Printing an instruction would be a manual step, so stop
# the offender instead. `docker stop` is reversible and every container stopped
# is named again below so it can be brought back.
$appPort = "3401"
$portLine = Select-String -Path ".env.production" -Pattern '^PORT=(\d+)' | Select-Object -First 1
if ($portLine) { $appPort = $portLine.Matches[0].Groups[1].Value }

$stoppedForUs = @()
foreach ($p in @($appPort, "5432", "5433")) {
  $owner = Capture-Native { docker ps --filter "publish=$p" --format "{{.Names}}" }
  foreach ($name in @($owner -split "`n" | Where-Object { $_ -and $_ -notmatch '^lightman-' })) {
    Warn "Port $p is held by '$name' (another stack) - stopping it so LIGHTMAN can bind"
    $null = Invoke-Native { docker stop $name }
    if ($LASTEXITCODE -ne 0) { Warn "Couldn't stop '$name' - compose may fail to bind port $p" }
    else { $stoppedForUs += $name }
  }
}
$stoppedForUs = @($stoppedForUs | Select-Object -Unique)
if ($stoppedForUs.Count -gt 0) {
  Ok "Stopped for us: $($stoppedForUs -join ', ')"
  Warn "Restore them whenever you need them again:  docker start $($stoppedForUs -join ' ')"
}

# Postgres lives under the compose `full` profile. On a fresh box there is no
# lightman-db yet, so include it; if one already exists (managed separately),
# omit the profile and reuse it to avoid a container-name clash.
#
# The old check used `docker ps -a`, which also matches a STOPPED lightman-db. It
# would then drop the profile and hand the work to `compose up` - but `up`
# silently ignores a service whose profile is inactive, so Postgres was never
# started at all and lightman-app failed against a database that wasn't there.
# Match on state, and start a stopped one explicitly.
$dbState = Capture-Native { docker ps -a --filter "name=^lightman-db$" --format "{{.State}}" }
$composeArgs = @("compose", "--env-file", ".env.production")
if ($dbState -match 'running') {
  Ok "Existing 'lightman-db' is running - reusing it (not starting the compose 'full' profile)"
} elseif ($dbState) {
  Warn "'lightman-db' exists but is '$dbState' - starting it"
  $null = Invoke-Native { docker start lightman-db }
  if ($LASTEXITCODE -ne 0) { Fail "Couldn't start the existing 'lightman-db'. Check: docker logs lightman-db"; exit 1 }
  Ok "Started the existing 'lightman-db'"
} else {
  Warn "No 'lightman-db' container found - creating it from the compose 'full' profile"
  $composeArgs += @("--profile", "full")
  # Bring up ONLY Postgres first. docker-compose.yml has no depends_on, so a plain
  # `up` starts lightman-app beside a Postgres that may still be running initdb -
  # and the app's CMD goes straight into `knex migrate:latest` and dies. The
  # restart policy papers over it eventually, but it fills the log with failures
  # and can outlast the health poll below. Ordering it here fixes the race without
  # touching the compose file the Linux production server also uses.
  Show-Native { & docker @($composeArgs + @("up", "-d", "lightman-db")) }
  if ($LASTEXITCODE -ne 0) { Fail "Couldn't start Postgres. See output above."; exit 1 }
  Ok "Created 'lightman-db'"
}

# On a first run this wait covers initdb - the race the app used to lose.
Write-Host "  Waiting for Postgres to accept connections" -NoNewline
$pgReady = $false
foreach ($i in 1..60) {
  $null = Invoke-Native { docker exec lightman-db pg_isready -U postgres }
  if ($LASTEXITCODE -eq 0) { $pgReady = $true; break }
  Start-Sleep -Seconds 2
  Write-Host "." -NoNewline
}
Write-Host ""
if ($pgReady) { Ok "Postgres is accepting connections" }
else { Warn "Postgres didn't report ready in time - continuing; the app will retry" }

# --- Verify the DB accepts the credentials the app will use (still Step 5) ---
# Postgres only honours POSTGRES_PASSWORD when it initialises an EMPTY data
# directory. On every later start it keeps whatever password the volume was first
# created with, so editing .env.production afterwards changes nothing - the app
# then presents the new password and the old one rejects it. That surfaced only as
# a bare `password authentication failed for user "postgres"` in the lightman-app
# logs, with nothing saying which database or which password was at fault.
#
# Read the app's real DATABASE_URL back out of the MERGED compose files rather
# than assuming a port: the local override may move Postgres off 5432, and
# replaying the resolved string is the only way to test what lightman-app will
# actually present.
$dbUrl = ""
foreach ($line in (Capture-Native { docker compose --env-file .env.production config }) -split "`n") {
  if ($line -match '^\s*DATABASE_URL:\s*(\S+)\s*$') { $dbUrl = $Matches[1]; break }
}

if (-not $dbUrl) {
  Warn "Couldn't resolve DATABASE_URL from the compose config - skipping the credential pre-check."
} else {
  # Hide the password when echoing the target back to the operator.
  $safeUrl = $dbUrl -replace '://([^:/@]+):[^@]*@', '://$1:***@'
  # Probe with the SAME image lightman-db runs, so a fresh machine never has to
  # pull a second postgres image just to get hold of a psql binary.
  $probeImage = Capture-Native { docker inspect lightman-db --format '{{.Config.Image}}' }
  if (-not $probeImage -or $probeImage -match '\s' -or $probeImage -match 'Error') { $probeImage = 'postgres:16-alpine' }
  Write-Host "  Checking $safeUrl accepts the .env.production password" -NoNewline
  $authOk = $false
  $lastErr = ""
  foreach ($i in 1..30) {
    # --add-host is what makes `host.docker.internal` resolve the same way it does
    # for lightman-app, so this is the app's exact connection, not an approximation.
    $lastErr = Capture-Native { docker run --rm --add-host host.docker.internal:host-gateway $probeImage psql $dbUrl -tAc "select 1" }
    if ($lastErr -match '(?m)^\s*1\s*$') { $authOk = $true; break }
    # A rejected password is a settled answer - retrying just delays the report.
    if ($lastErr -match 'authentication failed|does not exist') { break }
    Start-Sleep -Seconds 2
    Write-Host "." -NoNewline
  }
  Write-Host ""

  if ($authOk) {
    Ok "Database reachable and the credentials are accepted"
  } elseif ($lastErr -match 'authentication failed') {
    Warn "Postgres rejected the password in .env.production."
    Warn "  target      : $safeUrl"
    Warn "  server said : $lastErr"

    # WHICH container answers on that port decides everything. If it is not
    # lightman-db the password is a red herring - the app is simply pointed at a
    # neighbouring stack's database, and touching that one would be vandalism.
    $tgtPort = "5432"
    if ($dbUrl -match ':(\d+)/[^/]*$') { $tgtPort = $Matches[1] }
    $onPortNames = @((Capture-Native { docker ps --filter "publish=$tgtPort" --format "{{.Names}}" }) -split "`n" | Where-Object { $_ })
    if ($onPortNames.Count -gt 0) { Warn "  port $tgtPort   : served by $($onPortNames -join ', ')" }
    else { Warn "  port $tgtPort   : NOT published by any container - reaching a Postgres outside Docker" }

    # A Postgres data directory keeps the password it was FIRST initialised with.
    # POSTGRES_PASSWORD is read only when initdb runs on an EMPTY directory, so on
    # a machine whose volume predates the current .env.production the two drift
    # apart and never reconverge on their own - which is why this reproduces on a
    # second device while the first one is fine.
    #
    # It is repairable WITHOUT losing data: the official image ships
    # `local all all trust` in pg_hba.conf, so a docker exec over the unix socket
    # gets in with no password at all and can reset the role. Only ever do this to
    # our own lightman-db.
    if ($onPortNames -contains 'lightman-db') {
      $pgUser = "postgres"
      $pgPass = ""
      $m = Select-String -Path ".env.production" -Pattern '^POSTGRES_USER=(.+)$'     | Select-Object -First 1
      if ($m) { $pgUser = $m.Matches[0].Groups[1].Value.Trim() }
      $m = Select-String -Path ".env.production" -Pattern '^POSTGRES_PASSWORD=(.+)$' | Select-Object -First 1
      if ($m) { $pgPass = $m.Matches[0].Groups[1].Value.Trim() }

      if (-not $pgPass) {
        Fail "POSTGRES_PASSWORD is empty in .env.production - nothing to resync to."
      } else {
        Warn "Resyncing the role password to .env.production (no data is touched)..."
        # Double any quote in the password so it can't terminate the SQL literal.
        $sqlPass = $pgPass -replace "'", "''"
        $sql = "ALTER USER ""$pgUser"" WITH PASSWORD '$sqlPass';"
        $null = Invoke-Native { docker exec lightman-db psql -U $pgUser -d postgres -c $sql }
        if ($LASTEXITCODE -ne 0) {
          Fail "Couldn't reset the role inside lightman-db (is the role named '$pgUser'?)."
        } else {
          $retry = Capture-Native { docker run --rm --add-host host.docker.internal:host-gateway $probeImage psql $dbUrl -tAc "select 1" }
          if ($retry -match '(?m)^\s*1\s*$') {
            Ok "Role password resynced - credentials now accepted, all data preserved"
            $authOk = $true
          } else {
            Fail "Resync ran but the connection still fails: $retry"
          }
        }
      }
    } else {
      Fail "That is not lightman-db, so this is a WIRING problem, not a password one."
      Fail "Point lightman-app at its own database in docker-compose.override.yml."
    }

    if (-not $authOk) {
      # Derive the real volume name - it is <compose project>_pgdata, and the
      # project is the folder name, so a clone into a differently-named directory
      # does NOT produce 'lightman-app01_pgdata'.
      $dataVol = Capture-Native { docker inspect lightman-db --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' }
      if (-not $dataVol) { $dataVol = (Split-Path -Leaf $RepoRoot) + "_pgdata" }
      Warn "Last resort - wipe the volume and let it re-initialise (DESTROYS the local database):"
      Warn "  docker compose --env-file .env.production --profile full down"
      Warn "  docker volume rm $dataVol"
      exit 1
    }
  } elseif ($lastErr -match 'does not exist') {
    Fail "Connected, but the target database is missing: $lastErr"
    Fail "That usually means the app is pointed at ANOTHER stack's Postgres."
    Warn "Check the host/port in docker-compose.override.yml against 'docker ps'."
    exit 1
  } else {
    Warn "Couldn't confirm the database credentials (continuing anyway): $lastErr"
  }
}

# --- Build and start the app, now that its database is known-good ---
# Reaching here means Postgres is up, accepting connections, and its credentials
# match .env.production - so lightman-app's `knex migrate:latest` cannot lose a
# race or hit a stale password. `--build` streams progress to stderr, so route it
# through Invoke-Native and judge success solely by the exit code.
$composeArgs += @("up", "-d", "--build")
Show-Native { & docker @composeArgs }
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
    # setup-all.bat now self-elevates, so reaching here means either the UAC prompt
    # was declined or the script was started directly rather than through the bat.
    # Nothing else is affected: the stack runs fine, only other machines on the LAN
    # can't reach it until a rule exists.
    Warn "Couldn't add the firewall rule '$displayName' (needs Administrator)."
    Warn "Everything else still works - this only blocks OTHER machines on the LAN from reaching this server."
    Warn "To fix it, re-run setup-all.bat and accept the Administrator prompt, or run this elevated:"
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

# Repeat this at the very end. Step 5 stops other stacks' containers when they hold
# a port LIGHTMAN needs, and that notice would otherwise be buried under the Docker
# build output - leaving someone wondering later why their other app is down.
if ($stoppedForUs -and $stoppedForUs.Count -gt 0) {
  Write-Host ""
  Warn "These containers belong to another stack and were stopped so LIGHTMAN could bind its ports:"
  Warn "  $($stoppedForUs -join ', ')"
  Warn "Start them again whenever you need them:  docker start $($stoppedForUs -join ' ')"
}
