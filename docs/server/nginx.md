---
title: Nginx Configuration
description: Reverse proxy setup for the LIGHTMAN CMS — TLS, WebSocket proxying, and static caching
---

# Nginx Configuration

In production, nginx sits in front of the Node.js server to handle TLS termination, static file caching, WebSocket upgrade proxying, and upload size limits.

## Why Nginx?

- **TLS termination** -- HTTPS with self-signed certificates (closed LAN has no public CA)
- **WebSocket proxying** -- transparent upgrade handling for `/ws`, `/ws/admin`, `/ws/agent`
- **Static caching** -- cache headers for media files under `/storage/`
- **Upload limits** -- 2 GB max for content uploads
- **Health monitoring** -- access log suppression for health checks

## Installation

The config file lives at `server/deploy/nginx.conf`. Copy it to your nginx sites directory:

```bash
sudo cp server/deploy/nginx.conf /etc/nginx/sites-available/lightman
sudo ln -s /etc/nginx/sites-available/lightman /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

## Full Configuration (Annotated)

```nginx
# Upstream block: the Node.js server on port 3001
# keepalive 32 maintains persistent connections to reduce handshake overhead
upstream lightman_api {
    server 127.0.0.1:3001;
    keepalive 32;
}

server {
    listen 80;
    server_name lightman.local;

    # Redirect HTTP to HTTPS (uncomment when SSL is configured)
    # return 301 https://$server_name$request_uri;

    # Max upload size for content uploads (videos, images, etc.)
    client_max_body_size 2g;

    # ── API Proxy ──────────────────────────────────────────────
    # All /api/* requests are forwarded to the Node.js backend.
    # Standard proxy headers are added for IP forwarding.
    location /api/ {
        proxy_pass http://lightman_api;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Default API timeouts
        proxy_connect_timeout 10s;
        proxy_send_timeout 30s;
        proxy_read_timeout 30s;

        # Content upload endpoints need longer timeouts (up to 10 minutes)
        location /api/content {
            proxy_pass http://lightman_api;
            proxy_send_timeout 600s;
            proxy_read_timeout 600s;
        }
    }

    # ── Storage (Media Files) ──────────────────────────────────
    # Uploaded media is served via the Node.js storage route.
    # Responses are cached for 1 hour with immutable cache headers.
    location /storage/ {
        proxy_pass http://lightman_api;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_cache_valid 200 1h;
        expires 1h;
        add_header Cache-Control "public, immutable";
    }

    # ── WebSocket: Display Clients ─────────────────────────────
    # Display devices connect via ws://host/ws?apiKey=xxx
    # The Upgrade and Connection headers enable the WebSocket handshake.
    # Read timeout is set to 24 hours to keep connections alive.
    location /ws {
        proxy_pass http://lightman_api;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400s;
    }

    # ── WebSocket: Admin Clients ───────────────────────────────
    # Admin UI connects via ws://host/ws/admin?token=jwt
    location /ws/admin {
        proxy_pass http://lightman_api;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400s;
    }

    # ── Display SPA ────────────────────────────────────────────
    # The display app is served at /display as a single-page application.
    location /display {
        proxy_pass http://lightman_api;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # ── Admin UI (Default) ─────────────────────────────────────
    # All other requests serve the admin UI SPA.
    location / {
        proxy_pass http://lightman_api;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }

    # ── Health Check ───────────────────────────────────────────
    # Suppress access logging for monitoring probes.
    location /api/health {
        proxy_pass http://lightman_api;
        access_log off;
    }
}
```

## WebSocket Proxy Details

WebSocket connections require two critical headers for the HTTP upgrade handshake:

```nginx
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
```

The `proxy_read_timeout 86400s` (24 hours) prevents nginx from closing idle WebSocket connections. Display devices and agents maintain persistent connections.

::: warning
If you see WebSocket connections dropping after 60 seconds, the `proxy_read_timeout` is probably missing or too short. The default nginx timeout is 60s.
:::

## Adding the Agent WebSocket

The shipped config proxies `/ws` and `/ws/admin`. To also proxy the agent WebSocket, add this block:

```nginx
location /ws/agent {
    proxy_pass http://lightman_api;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_read_timeout 86400s;
}
```

## SSL Setup (Self-Signed)

Since LIGHTMAN runs on a closed LAN without internet access, use self-signed certificates:

### Generate Certificate

```bash
sudo mkdir -p /etc/nginx/ssl

sudo openssl req -x509 -nodes \
  -days 3650 \
  -newkey rsa:2048 \
  -keyout /etc/nginx/ssl/lightman.key \
  -out /etc/nginx/ssl/lightman.crt \
  -subj "/CN=lightman.local/O=LIGHTMAN CMS"
```

### Enable HTTPS

Replace the `listen 80` block with:

```nginx
server {
    listen 80;
    server_name lightman.local;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl;
    server_name lightman.local;

    ssl_certificate /etc/nginx/ssl/lightman.crt;
    ssl_certificate_key /etc/nginx/ssl/lightman.key;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # ... rest of the configuration (location blocks) ...
}
```

::: tip
For display devices running Chromium 56, ensure TLS 1.2 is enabled (`TLSv1.2`). Older TLS versions should be disabled for security.
:::

## DNS on Closed LAN

Without a DNS server, add `lightman.local` to each client's hosts file:

```
# /etc/hosts (Linux/macOS) or C:\Windows\System32\drivers\etc\hosts
192.168.1.10    lightman.local
```

Alternatively, configure nginx to listen on all interfaces and access via IP address directly.
