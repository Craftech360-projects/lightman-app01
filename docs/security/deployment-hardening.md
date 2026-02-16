---
title: Deployment Hardening
description: Production security checklist for LIGHTMAN deployments.
---

# Deployment Hardening

This page provides a comprehensive security checklist for production LIGHTMAN deployments. Complete each item before going live.

## Pre-Deployment Checklist

### 1. Change the Default Admin Password

::: danger Critical -- Do This First
The default credentials (`admin@lightman.local` / `admin123`) are publicly documented. Change the password immediately after first login.
:::

Log in to the admin UI and navigate to the password change page, or use the API directly:

```bash
curl -X POST http://server:3401/api/auth/change-password \
  -H "Authorization: Bearer <your-jwt>" \
  -H "Content-Type: application/json" \
  -d '{"currentPassword": "admin123", "newPassword": "your-strong-password-here"}'
```

Consider also changing the admin email from `admin@lightman.local` to a real internal address.

### 2. Set a Strong JWT Secret

The `JWT_SECRET` in `server/.env` must be a cryptographically random string of at least 32 characters. **Never** use the default placeholder value.

Generate a strong secret:

```bash
# Generate a 96-character hex string (48 bytes of randomness)
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Update `server/.env`:

```ini
JWT_SECRET=<paste-generated-secret-here>
```

::: warning Rotation
If you suspect the JWT secret has been compromised, change it immediately. All existing tokens will be invalidated and users will need to log in again.
:::

### 3. Enable TLS via nginx Reverse Proxy

Even on a closed LAN, TLS is recommended if the network spans multiple rooms or buildings. Use a self-signed certificate or an internal CA.

**Generate a self-signed certificate:**

```bash
openssl req -x509 -nodes -days 3650 \
  -newkey rsa:2048 \
  -keyout /etc/nginx/ssl/lightman.key \
  -out /etc/nginx/ssl/lightman.crt \
  -subj "/CN=lightman.museum.local"
```

**nginx configuration** (`/etc/nginx/sites-available/lightman`):

```nginx
upstream lightman_server {
    server 127.0.0.1:3401;
}

server {
    listen 443 ssl;
    server_name lightman.museum.local;

    ssl_certificate     /etc/nginx/ssl/lightman.crt;
    ssl_certificate_key /etc/nginx/ssl/lightman.key;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;

    # Max upload size for content files
    client_max_body_size 500M;

    location / {
        proxy_pass http://lightman_server;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # WebSocket support
    location /ws {
        proxy_pass http://lightman_server;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400;
    }

    location /ws/admin {
        proxy_pass http://lightman_server;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400;
    }

    location /ws/agent {
        proxy_pass http://lightman_server;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400;
    }
}

# Redirect HTTP to HTTPS
server {
    listen 80;
    server_name lightman.museum.local;
    return 301 https://$host$request_uri;
}
```

Enable the site and restart nginx:

```bash
sudo ln -s /etc/nginx/sites-available/lightman /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

::: tip WebSocket Timeouts
The `proxy_read_timeout 86400` (24 hours) is necessary for long-lived WebSocket connections. Without this, nginx will close idle WebSocket connections after 60 seconds by default.
:::

### 4. Configure Firewall Rules

Only expose the necessary ports on the LAN interface. Block everything else.

**Using `ufw` (Ubuntu):**

```bash
# Reset to deny all incoming
sudo ufw default deny incoming
sudo ufw default allow outgoing

# Allow SSH (for management)
sudo ufw allow from 192.168.1.0/24 to any port 22

# Allow LIGHTMAN server (HTTPS via nginx)
sudo ufw allow from 192.168.1.0/24 to any port 443

# Allow LIGHTMAN server (HTTP redirect)
sudo ufw allow from 192.168.1.0/24 to any port 80

# Allow MQTT (if using Mosquitto)
sudo ufw allow from 192.168.1.0/24 to any port 1883

# Enable firewall
sudo ufw enable
```

::: warning Adjust Subnet
Replace `192.168.1.0/24` with your actual LAN subnet. If the museum network spans multiple subnets, add rules for each one.
:::

**PostgreSQL should not be exposed externally.** By default, PostgreSQL listens on `localhost:5432`. Verify this in `postgresql.conf`:

```ini
listen_addresses = 'localhost'
```

### 5. Enable Force Password Change for New Users

When creating new operator or admin accounts, enable the `must_change_password` flag so users are forced to set their own password on first login:

```bash
curl -X POST http://server:3401/api/users \
  -H "Authorization: Bearer <admin-jwt>" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "operator@museum.local",
    "password": "temporary-password",
    "role": "operator",
    "must_change_password": true
  }'
```

The admin UI will redirect users with this flag to the change-password page before allowing access to any other page.

### 6. Configure Log Rotation

The agent includes a logrotate configuration for Linux deployments. For the server, configure system-level log rotation:

**Server logs** (`/etc/logrotate.d/lightman-server`):

```
/var/log/lightman/server.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
```

**Agent logs** (installed by `agent/install-linux.sh`):

```
/var/log/lightman/agent.log {
    daily
    rotate 7
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
```

::: tip PM2 Log Management
If using PM2 as the process manager, install `pm2-logrotate`:

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 50M
pm2 set pm2-logrotate:retain 14
```
:::

### 7. Set Up Automated Backups

Schedule regular PostgreSQL backups and media file backups:

```bash
# Database backup (add to crontab)
0 2 * * * pg_dump -Fc lightman > /opt/lightman/backups/lightman-$(date +\%Y\%m\%d).dump

# Media backup (rsync to secondary drive)
0 3 * * * rsync -a /opt/lightman/server/storage/ /mnt/backup/lightman-media/

# Cleanup backups older than 30 days
0 4 * * 0 find /opt/lightman/backups/ -name "*.dump" -mtime +30 -delete
```

::: warning Test Your Restores
A backup is only useful if it can be restored. Periodically test the restore process:

```bash
pg_restore -d lightman_test /opt/lightman/backups/lightman-20260215.dump
```
:::

### 8. Disable Debug Logging in Production

Ensure the server runs in production mode:

```ini
# server/.env
NODE_ENV=production
```

For the agent, set the log level to `info` or `warn` in production:

```json
{
  "logLevel": "info"
}
```

Debug logging can expose sensitive information in log files (request bodies, token fragments, database queries).

### 9. Restrict CORS Origin

Update `CORS_ORIGIN` in `server/.env` to match the actual hostname used by administrators:

```ini
# Bad - too permissive
CORS_ORIGIN=*

# Good - specific to admin hostname
CORS_ORIGIN=https://lightman.museum.local
```

::: warning
Never set `CORS_ORIGIN=*` in production. This allows any website on the network to make authenticated API requests if a user's browser has a valid JWT.
:::

### 10. Enable PostgreSQL Connection SSL

If the PostgreSQL server is on a different machine from the application server (e.g., the network spans buildings), enable SSL on the database connection:

```ini
# server/.env
DATABASE_URL=postgresql://lightman:password@db-server:5432/lightman?ssl=true
```

Configure PostgreSQL to require SSL in `pg_hba.conf`:

```
# Require SSL for remote connections
hostssl lightman lightman 192.168.1.0/24 scram-sha-256
```

### 11. Monitor the Audit Log

The `audit_logs` table records all authentication events. Set up a periodic check for suspicious activity:

```sql
-- Failed logins in the last 24 hours
SELECT created_at, details->>'email' AS email, details->>'ip' AS ip
FROM audit_logs
WHERE action = 'login_failure'
  AND created_at > NOW() - INTERVAL '24 hours'
ORDER BY created_at DESC;

-- All password changes
SELECT created_at, user_id, details->>'ip' AS ip
FROM audit_logs
WHERE action = 'password_change'
ORDER BY created_at DESC
LIMIT 20;
```

Consider setting up a cron job that emails the admin if there are more than 20 failed logins in an hour.

## Post-Deployment Verification

After completing the hardening steps, verify your configuration:

| Check | Command / Action | Expected Result |
|---|---|---|
| Default password changed | Try logging in with `admin123` | Login fails |
| JWT secret is strong | `wc -c <<< "$JWT_SECRET"` | 32+ characters |
| TLS enabled | `curl -I https://lightman.museum.local` | 200 OK with TLS |
| Firewall active | `sudo ufw status` | Only ports 80, 443, 1883, 22 open |
| Debug logging off | Check `server/.env` | `NODE_ENV=production` |
| CORS restricted | Check `server/.env` | Specific hostname, not `*` |
| Backups running | `ls -la /opt/lightman/backups/` | Recent `.dump` files |
| Audit logs recording | Query `audit_logs` table | Recent login events visible |

::: tip Periodic Review
Review this checklist every 6 months or whenever the system is updated. Security configurations can drift over time, especially after software updates or personnel changes.
:::
