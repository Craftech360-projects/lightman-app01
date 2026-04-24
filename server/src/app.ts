import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { env } from './lib/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requestTimeout } from './middleware/timeout.js';
import healthRoutes from './routes/health.js';
import authRoutes from './routes/auth.js';
import usersRoutes from './routes/users.js';
import storageRoutes from './routes/storage.js';
import sitesRoutes from './routes/sites.js';
import floorsRoutes from './routes/floors.js';
import devicesRoutes from './routes/devices.js';
import groupsRoutes from './routes/groups.js';
import heartbeatRoutes from './routes/heartbeat.js';
import contentRoutes from './routes/content.js';
import contentVersionsRoutes from './routes/contentVersions.js';
import playlistsRoutes from './routes/playlists.js';
import exhibitionsRoutes from './routes/exhibitions.js';
import schedulesRoutes from './routes/schedules.js';
import alertsRoutes from './routes/alerts.js';
import auditLogsRoutes from './routes/auditLogs.js';
import lightingRoutes from './routes/lighting.js';
import appsRoutes from './routes/apps.js';
import screenshotsRoutes from './routes/screenshots.js';
import agentCommandsRoutes from './routes/agentCommands.js';
import deviceLogsRoutes from './routes/deviceLogs.js';
import agentUpdatesRoutes from './routes/agentUpdates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function isDisplayAssetRequest(requestPath: string): boolean {
  return path.extname(requestPath) !== '';
}

export function createApp(): express.Application {
  const app = express();

  // --- Security ---
  app.use(helmet({
    hsts: false,
    contentSecurityPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginEmbedderPolicy: false,
    originAgentCluster: false,
  }));
  app.use(cors({
    origin: env.CORS_ORIGIN.split(',').map(o => o.trim()),
    credentials: true,
  }));

  // --- Rate Limiting ---
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 200,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests', code: 'RATE_LIMITED' },
  });
  app.use('/api/', apiLimiter);

  // --- Body Parsing ---
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // --- Request Logging ---
  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }

  // --- Request Timeouts ---
  app.use('/api/', requestTimeout(30 * 1000));        // 30s for API routes
  app.use('/storage/', requestTimeout(10 * 60 * 1000)); // 10min for uploads

  // --- Routes ---
  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/storage', storageRoutes);

  app.use('/api/sites', sitesRoutes);
  app.use('/api/floors', floorsRoutes);
  app.use('/api/devices', devicesRoutes);
  app.use('/api/devices', heartbeatRoutes);
  app.use('/api/groups', groupsRoutes);
  app.use('/api/content', contentRoutes);
  app.use('/api/content', contentVersionsRoutes);
  app.use('/api/playlists', playlistsRoutes);
  app.use('/api/exhibitions', exhibitionsRoutes);
  app.use('/api/schedules', schedulesRoutes);
  app.use('/api/alerts', alertsRoutes);
  app.use('/api/audit-logs', auditLogsRoutes);
  app.use('/api/lighting', lightingRoutes);
  app.use('/api/apps', appsRoutes);
  app.use('/api/devices', screenshotsRoutes);
  app.use('/api/devices', agentCommandsRoutes);
  app.use('/api/devices', deviceLogsRoutes);

  // --- Agent update management routes ---
  app.use('/api/agent', agentUpdatesRoutes);

  // --- Serve pre-staged installers (Node.js, Chrome MSIs) for air-gapped setup ---
  // openssh.msi is served from storage/ (registered before static to take priority)
  app.get('/installers/openssh.msi', (_req: express.Request, res: express.Response) => {
    const opensshPath = path.resolve(__dirname, '../storage/openssh.msi');
    res.sendFile(opensshPath, (err) => {
      if (err) res.status(404).send('openssh.msi not found');
    });
  });
  app.use('/installers', express.static(path.resolve(__dirname, '../../server/installers'), {
    dotfiles: 'deny',
    index: false,
  }));

  // --- Agent setup script: one-liner install & update for Windows devices ---
  app.get('/setup.ps1', (req: express.Request, res: express.Response) => {
    const host = req.headers.host || req.hostname;
    const protocol = req.protocol;
    const serverUrl = `${protocol}://${host}`;
    const slug = req.query.slug as string | undefined;

    // Validate slug to prevent PowerShell injection (only alphanumeric + hyphens)
    if (slug && !/^[a-zA-Z0-9-]+$/.test(slug)) {
      res.status(400).send('# Invalid slug format. Use only letters, numbers, and hyphens.');
      return;
    }

    const scriptPath = path.resolve(__dirname, '../../agent/scripts/setup-windows.ps1');
    try {
      let script = readFileSync(scriptPath, 'utf-8');
      script = script.replace(/\$Server\s*=\s*'[^']*'/, () => `$Server = '${serverUrl}'`);
      if (slug) {
        script = script.replace(/\$Slug\s*=\s*''/, () => `$Slug = '${slug}'`);
      }
      res.set('Content-Type', 'text/plain; charset=utf-8');
      res.send(script);
    } catch {
      res.status(404).send('# setup.ps1 not found');
    }
  });

  // --- SSH install script for Windows kiosk devices ---
  app.get('/ssh.ps1', (req: express.Request, res: express.Response) => {
    const host = req.headers.host || req.hostname;
    const protocol = req.protocol;
    const serverUrl = `${protocol}://${host}`;
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.send(`$Server = '${serverUrl}'
$ErrorActionPreference = 'Continue'
$KioskUsername = 'kiosk'
$KioskPassword = 'Light123'

function Ensure-KioskUser {
    $existing = Get-LocalUser -Name $KioskUsername -ErrorAction SilentlyContinue
    if (-not $existing) {
        net user $KioskUsername $KioskPassword /add 2>$null | Out-Null
    } else {
        net user $KioskUsername $KioskPassword 2>$null | Out-Null
    }
    net user $KioskUsername /expires:never 2>$null | Out-Null
    try { Set-LocalUser -Name $KioskUsername -PasswordNeverExpires $true -ErrorAction SilentlyContinue } catch {}
    net localgroup Administrators $KioskUsername /add 2>$null | Out-Null

    $winlogon = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon'
    Set-ItemProperty -Path $winlogon -Name 'AutoAdminLogon' -Value '1'
    Set-ItemProperty -Path $winlogon -Name 'DefaultUserName' -Value $KioskUsername
    Set-ItemProperty -Path $winlogon -Name 'DefaultDomainName' -Value $env:COMPUTERNAME
    Set-ItemProperty -Path $winlogon -Name 'DefaultPassword' -Value $KioskPassword
}

function Set-SshDefaultShell {
    $openSshReg = 'HKLM:\\SOFTWARE\\OpenSSH'
    if (-not (Test-Path $openSshReg)) { New-Item -Path $openSshReg -Force | Out-Null }
    $powerShellPath = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
    Set-ItemProperty -Path $openSshReg -Name 'DefaultShell' -Value $powerShellPath -ErrorAction SilentlyContinue
}

function Ensure-SshFirewallRule {
    $rule = Get-NetFirewallRule -DisplayName 'OpenSSH' -ErrorAction SilentlyContinue
    if (-not $rule) {
        New-NetFirewallRule -DisplayName 'OpenSSH' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 22 | Out-Null
    }
}

function Set-SshdGlobalOption {
    param(
        [Parameter(Mandatory = $true)][string]$Key,
        [Parameter(Mandatory = $true)][string]$Value
    )
    $configPath = 'C:\\ProgramData\\ssh\\sshd_config'
    if (-not (Test-Path $configPath)) { return }
    $lines = @(Get-Content $configPath -ErrorAction SilentlyContinue)
    $pattern = '^\\s*#?\\s*' + [regex]::Escape($Key) + '\\s+'
    $updated = $false
    $next = New-Object System.Collections.Generic.List[string]
    foreach ($line in $lines) {
        if ($line -match $pattern) {
            if (-not $updated) {
                $next.Add("$Key $Value")
                $updated = $true
            }
            continue
        }
        if (-not $updated -and $line -match '^\\s*Match\\s+') {
            $next.Add("$Key $Value")
            $updated = $true
        }
        $next.Add($line)
    }
    if (-not $updated) { $next.Add("$Key $Value") }
    Set-Content -Path $configPath -Value $next -Encoding ASCII
}

function Ensure-SshPasswordAuth {
    Set-SshdGlobalOption -Key 'PasswordAuthentication' -Value 'yes'
    Set-SshdGlobalOption -Key 'PubkeyAuthentication' -Value 'yes'
}

function Invoke-OpenSshInstallStep {
    param(
        [Parameter(Mandatory = $true)][string]$Label,
        [Parameter(Mandatory = $true)][string]$Command,
        [int]$TimeoutSeconds = 90
    )
    Write-Host "  $Label (max $($TimeoutSeconds)s)..." -ForegroundColor DarkGray
    try {
        $process = Start-Process powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $Command) -WindowStyle Hidden -PassThru
        if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
            Write-Host "  $Label timed out." -ForegroundColor Yellow
            return $false
        }
        return $process.ExitCode -eq 0
    } catch {
        Write-Host "  $Label failed: $($_.Exception.Message)" -ForegroundColor DarkYellow
        return $false
    }
}

function Ensure-SshdAdminKeyConfig {
    $configPath = 'C:\\ProgramData\\ssh\\sshd_config'
    if (-not (Test-Path $configPath)) { return }
    $raw = Get-Content $configPath -Raw -ErrorAction SilentlyContinue
    if ($raw -notmatch 'administrators_authorized_keys') {
        Add-Content -Path $configPath -Value ''
        Add-Content -Path $configPath -Value 'Match Group administrators'
        Add-Content -Path $configPath -Value '       AuthorizedKeysFile __PROGRAMDATA__/ssh/administrators_authorized_keys'
    }
}

function Install-ServerAuthorizedKeys {
    $tmpKeys = Join-Path $env:TEMP 'lightman-authorized_keys'
    $destDir = 'C:\\ProgramData\\ssh'
    $destKeys = Join-Path $destDir 'administrators_authorized_keys'
    Remove-Item $tmpKeys -Force -ErrorAction SilentlyContinue
    try {
        Invoke-WebRequest "$Server/installers/authorized_keys" -OutFile $tmpKeys -UseBasicParsing -TimeoutSec 10 -ErrorAction Stop
    } catch {
        return $false
    }
    if (-not (Test-Path $tmpKeys) -or (Get-Item $tmpKeys).Length -lt 20) {
        Remove-Item $tmpKeys -Force -ErrorAction SilentlyContinue
        return $false
    }
    New-Item -ItemType Directory -Force -Path $destDir | Out-Null
    Copy-Item $tmpKeys $destKeys -Force
    Remove-Item $tmpKeys -Force -ErrorAction SilentlyContinue
    & icacls $destKeys /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F' 2>$null | Out-Null
    Ensure-SshdAdminKeyConfig
    return $true
}

Ensure-KioskUser
Write-Host 'Installing OpenSSH...' -ForegroundColor Yellow
$sshd = Get-Service sshd -ErrorAction SilentlyContinue
if ($sshd) {
    Write-Host '  Already installed' -ForegroundColor Green
} else {
    [void](Invoke-OpenSshInstallStep -Label 'Windows OpenSSH capability install' -Command "Add-WindowsCapability -Online -Name 'OpenSSH.Server~~~~0.0.1.0' -ErrorAction SilentlyContinue | Out-Null" -TimeoutSeconds 90)
    $sshd = Get-Service sshd -ErrorAction SilentlyContinue
    if (-not $sshd) {
        [void](Invoke-OpenSshInstallStep -Label 'DISM OpenSSH fallback' -Command "dism /online /Add-Capability /CapabilityName:OpenSSH.Server~~~~0.0.1.0 /NoRestart | Out-Null" -TimeoutSeconds 90)
    }
}

$sshd = Get-Service sshd -ErrorAction SilentlyContinue
if (-not $sshd) {
    Write-Host 'SSH FAILED - OpenSSH Server could not be installed' -ForegroundColor Red
    Write-Host 'Fix Windows Optional Features or stage /server/installers/openssh.msi, then run again.' -ForegroundColor Yellow
    exit 1
}

Set-Service sshd -StartupType Automatic -ErrorAction SilentlyContinue
Set-SshDefaultShell
Ensure-SshFirewallRule
Ensure-SshPasswordAuth
$keysInstalled = Install-ServerAuthorizedKeys
Restart-Service sshd -Force -ErrorAction SilentlyContinue
Start-Service sshd -ErrorAction SilentlyContinue
Write-Host ''
$s = Get-Service sshd -ErrorAction SilentlyContinue
if ($s -and $s.Status -eq 'Running') {
    Write-Host 'SSH READY' -ForegroundColor Green
    Write-Host "  User: $KioskUsername" -ForegroundColor Cyan
    Write-Host "  Password: $KioskPassword" -ForegroundColor Cyan
    Write-Host '  Auto-login: enabled' -ForegroundColor Cyan
    if ($keysInstalled) {
        Write-Host '  authorized_keys installed from server' -ForegroundColor Green
    } else {
        Write-Host '  No server authorized_keys found; SSH will use normal Windows auth' -ForegroundColor DarkYellow
    }
} else {
    Write-Host 'SSH FAILED - service not running' -ForegroundColor Red
    exit 1
}
`);
  });

  // --- Fix agent config: set shellMode=true, auto-login, restart service ---
  app.get('/fix.ps1', (_req: express.Request, res: express.Response) => {
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.send(`$p = "C:\\Program Files\\Lightman\\Agent\\agent.config.json"
$c = Get-Content $p -Raw | ConvertFrom-Json
$c.kiosk | Add-Member -NotePropertyName shellMode -NotePropertyValue $true -Force
$json = $c | ConvertTo-Json -Depth 5
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($p, $json, $utf8NoBom)
Write-Host "shellMode set to: $($c.kiosk.shellMode)" -ForegroundColor Green
# Fix auto-login: use local kiosk login with SSH password
$KioskUsername = 'kiosk'
$KioskPassword = 'Light123'
$winlogon = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon'
$existing = Get-LocalUser -Name $KioskUsername -ErrorAction SilentlyContinue
if (-not $existing) {
    net user $KioskUsername $KioskPassword /add 2>$null | Out-Null
} else {
    net user $KioskUsername $KioskPassword 2>$null | Out-Null
}
net user $KioskUsername /expires:never 2>$null | Out-Null
try { Set-LocalUser -Name $KioskUsername -PasswordNeverExpires $true -ErrorAction SilentlyContinue } catch {}
net localgroup Administrators $KioskUsername /add 2>$null | Out-Null
Set-ItemProperty -Path $winlogon -Name 'AutoAdminLogon' -Value '1'
Set-ItemProperty -Path $winlogon -Name 'DefaultUserName' -Value $KioskUsername
Set-ItemProperty -Path $winlogon -Name 'DefaultDomainName' -Value $env:COMPUTERNAME
Set-ItemProperty -Path $winlogon -Name 'DefaultPassword' -Value $KioskPassword
Write-Host "Auto-login configured for $KioskUsername" -ForegroundColor Green
taskkill /im chrome.exe /f 2>$null | Out-Null
net stop LightmanAgent 2>$null | Out-Null
net start LightmanAgent
`);
  });

  // --- Serve OpenSSH zip for offline install ---
  app.get('/openssh.zip', (_req: express.Request, res: express.Response) => {
    const zipPath = path.resolve(__dirname, '../../agent/scripts/OpenSSH-Win64.zip');
    try {
      res.sendFile(zipPath);
    } catch {
      res.status(404).send('OpenSSH zip not found');
    }
  });

  // --- Bandwidth test endpoint for agent network diagnostics ---
  app.get('/api/agent/bandwidth-test', (_req, res) => {
    res.set('Content-Type', 'application/octet-stream');
    res.send(Buffer.alloc(1024 * 1024));
  });

  // --- Short device URL redirect: /d/:slug → display app with deviceId + apiKey ---
  app.get('/d/:slug', async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const { getDb } = await import('./lib/db.js');
      const db = getDb();
      const slug = String(req.params.slug);
      const device = await db('devices').where('slug', slug).first();
      if (!device) {
        res.status(404).json({ error: 'Device not found' });
        return;
      }
      const apiKey = device.config?.apiKey || '';
      res.redirect(`/display/${slug}?deviceId=${device.id}&apiKey=${apiKey}`);
    } catch (err) {
      next(err);
    }
  });

  // --- Serve documentation site (VitePress) ---
  const docsDist = path.resolve(__dirname, '../../docs/.vitepress/dist');
  app.use('/docs', express.static(docsDist));
  app.get('/docs/*', (_req: express.Request, res: express.Response) => {
    res.sendFile(path.join(docsDist, 'index.html'));
  });

  // --- Serve demo-media static files ---
  const demoMediaPath = path.resolve(__dirname, '../../demo-media');
  app.use('/demo-media', express.static(demoMediaPath));

  // --- Serve display template assets directly (works in dev without display build) ---
  const displayTemplatesPath = path.resolve(__dirname, '../../display/public/templates');
  app.use('/display/templates', express.static(displayTemplatesPath));

  // --- Serve display SPA static files (production) ---
  const displayDist = path.resolve(__dirname, '../../display/dist');
  app.use('/display', express.static(displayDist));
  app.get('/display/*', (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (isDisplayAssetRequest(req.path)) {
      return next();
    }
    res.sendFile(path.join(displayDist, 'index.html'));
  });

  // --- Serve admin UI static files (production) ---
  const adminDist = path.resolve(__dirname, '../../admin/dist');
  app.use(express.static(adminDist));

  // SPA fallback — serve index.html for any non-API route
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/storage/') || req.path.startsWith('/display') || req.path.startsWith('/docs')) {
      return next();
    }
    res.sendFile(path.join(adminDist, 'index.html'));
  });

  // --- 404 Handler ---
  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: 'Endpoint not found',
      code: 'NOT_FOUND',
    });
  });

  // --- Error Handler ---
  app.use(errorHandler);

  return app;
}
