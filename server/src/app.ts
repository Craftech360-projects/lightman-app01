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

  // --- Agent setup script: one-liner install & update for Windows devices ---
  app.get('/setup.ps1', (req: express.Request, res: express.Response) => {
    const host = req.headers.host || req.hostname;
    const protocol = req.protocol;
    const serverUrl = `${protocol}://${host}`;
    const scriptPath = path.resolve(__dirname, '../../agent/scripts/setup-windows.ps1');
    try {
      let script = readFileSync(scriptPath, 'utf-8');
      script = script.replace(/\$Server\s*=\s*'[^']*'/, `$Server = '${serverUrl}'`);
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
    res.send(`$ErrorActionPreference = 'Stop'
$Server = '${serverUrl}'
$Pass = Read-Host 'Enter password for SSH login'
if (-not $Pass) { $Pass = 'Light123' }
net user $env:USERNAME $Pass 2>$null | Out-Null
Write-Host 'Installing OpenSSH...' -ForegroundColor Yellow
# Check if already installed
$sshd = Get-Service sshd -ErrorAction SilentlyContinue
if ($sshd) {
    Write-Host '  OpenSSH already installed' -ForegroundColor Green
} else {
    $z = "$env:TEMP\\openssh.zip"
    Invoke-WebRequest -Uri "$Server/openssh.zip" -OutFile $z -UseBasicParsing
    Expand-Archive $z 'C:\\OpenSSH' -Force
    & 'C:\\OpenSSH\\OpenSSH-Win64\\install-sshd.ps1'
    Remove-Item $z -Force -ErrorAction SilentlyContinue
    Write-Host '  OpenSSH installed' -ForegroundColor Green
}
Start-Service sshd -ErrorAction SilentlyContinue
Set-Service sshd -StartupType Automatic -ErrorAction SilentlyContinue
netsh advfirewall firewall add rule name='OpenSSH' dir=in action=allow protocol=TCP localport=22 2>$null | Out-Null
Write-Host ''
Write-Host 'SSH READY' -ForegroundColor Green
Write-Host "  User: $env:USERNAME" -ForegroundColor Cyan
Write-Host "  Pass: $Pass" -ForegroundColor Cyan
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
# Fix auto-login: detect current password and set registry to match
$winlogon = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon'
Set-ItemProperty -Path $winlogon -Name 'AutoAdminLogon' -Value '1'
Set-ItemProperty -Path $winlogon -Name 'DefaultUserName' -Value $env:USERNAME
Set-ItemProperty -Path $winlogon -Name 'DefaultDomainName' -Value $env:COMPUTERNAME
# Try Light123 as the standard kiosk password
Set-ItemProperty -Path $winlogon -Name 'DefaultPassword' -Value 'Light123'
net user $env:USERNAME Light123 2>$null | Out-Null
Write-Host "Auto-login configured for $env:USERNAME" -ForegroundColor Green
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

  // --- Serve display SPA static files (production) ---
  const displayDist = path.resolve(__dirname, '../../display/dist');
  app.use('/display', express.static(displayDist));
  app.get('/display/*', (_req: express.Request, res: express.Response) => {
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
