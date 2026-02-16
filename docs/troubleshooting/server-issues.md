---
title: Server Issues
description: Troubleshooting database connections, port conflicts, migrations, JWT errors, and more on the LIGHTMAN CMS server.
---

# Server Issues

This page covers the most common problems with the LIGHTMAN CMS server (Express + PostgreSQL + Knex on port 3001).

## Database Connection Failures

**Symptom:** Server crashes on startup with `ECONNREFUSED` or `connection refused` errors pointing to PostgreSQL.

**Diagnosis:**

```bash
# 1. Is PostgreSQL running?
pg_isready -h localhost -p 5432

# 2. Can you connect manually?
psql -h localhost -U lightman -d lightman_db

# 3. Check the DATABASE_URL in server/.env
cat server/.env | grep DATABASE_URL
```

**Common fixes:**

- Start PostgreSQL: `sudo systemctl start postgresql`
- Verify the connection string format: `postgresql://user:password@host:5432/database`
- Check that the database exists: `createdb lightman_db`
- Check that the user exists: `createuser lightman`

::: warning Password Authentication Failed
If you see `password authentication failed for user "lightman"`, reset the password:
```sql
ALTER USER lightman WITH PASSWORD 'your-password';
```
Then update `DATABASE_URL` in `server/.env` to match.
:::

## Port 3001 Already in Use

**Symptom:** `EADDRINUSE: address already in use :::3001`

```bash
# Find what is using port 3001
lsof -i :3001

# Kill the process (replace PID with the actual process ID)
kill -9 <PID>

# Or change the port in server/.env
# PORT=3002
```

::: tip
If you are running both development and production instances, use different ports. The default is `3001` for production and `3401` for development.
:::

## Migration Failures

**Symptom:** Server starts but API calls return errors about missing tables or columns.

```bash
# Check current migration state
cd server && npx knex migrate:status

# Run pending migrations
cd server && npx knex migrate:latest

# If a migration is stuck, check the knex_migrations_lock table
psql -d lightman_db -c "SELECT * FROM knex_migrations_lock;"

# Unlock if locked (only if no migrations are actively running)
psql -d lightman_db -c "UPDATE knex_migrations_lock SET is_locked = 0;"
```

::: danger Never Edit Completed Migrations
If a migration has already been applied, do not modify the file. Create a new migration instead:
```bash
cd server && npx knex migrate:make fix_column_name
```
:::

**Common migration errors:**

| Error | Cause | Fix |
|-------|-------|-----|
| `relation "devices" already exists` | Migration ran partially | Drop and re-run: `npx knex migrate:rollback && npx knex migrate:latest` |
| `column "agent_version" does not exist` | Missing migration | Run `npx knex migrate:latest` |
| `permission denied for table` | Wrong DB user | Grant permissions: `GRANT ALL ON ALL TABLES IN SCHEMA public TO lightman;` |

## JWT Errors

**Symptom:** Admin UI shows "Unauthorized" or API returns 401 on every request.

**Check the JWT secret:**

```bash
# Ensure JWT_SECRET is set in server/.env
grep JWT_SECRET server/.env

# It must be a strong random string, at least 32 characters
# Generate one: openssl rand -base64 48
```

**Common JWT issues:**

| Error Message | Cause | Fix |
|--------------|-------|-----|
| `jwt malformed` | Token is corrupted or truncated | Log out and log back in |
| `jwt expired` | Token older than 24 hours | Log in again; admin UI auto-refreshes every 14 minutes |
| `invalid signature` | `JWT_SECRET` changed after token was issued | All users must log in again |
| `Token has been revoked` | Token was explicitly revoked (logout, password change) | Log in again |

::: tip Force Password Change
If a user's `must_change_password` flag is set, all API calls (except `/api/auth/change-password`) will return 403 until they change their password. Check the admin UI for a redirect to the change-password page.
:::

## CORS Errors

**Symptom:** Browser console shows `Access-Control-Allow-Origin` errors when the admin UI calls the API.

```bash
# Check the CORS_ORIGIN setting in server/.env
grep CORS_ORIGIN server/.env
```

- For development: `CORS_ORIGIN=http://localhost:5173` (Vite dev server)
- For production: `CORS_ORIGIN` is usually not needed because the admin UI is served by the same Express server
- For multiple origins: `CORS_ORIGIN=http://host1,http://host2`

::: warning
On a closed LAN, CORS is typically not an issue in production because the admin UI is served from the same origin as the API. CORS errors usually indicate you are accessing the API from a different host or port during development.
:::

## Rate Limiting

**Symptom:** API returns `429 Too Many Requests`.

The server applies these rate limits:

| Endpoint | Limit | Window |
|----------|-------|--------|
| All `/api/*` routes | 200 requests | 1 minute per IP |
| `POST /api/auth/login` | 5 attempts | 1 minute per IP |

**If you are hitting rate limits during testing:**

```bash
# Wait 60 seconds for the window to reset

# Or restart the server to clear the in-memory rate limiter
pm2 restart lightman-server
```

::: danger Brute Force Lockout
After 5 failed login attempts within 1 minute, the IP is blocked for the remainder of the window. This is a security feature and should not be disabled in production.
:::

## Storage Permission Errors

**Symptom:** File uploads fail with `EACCES: permission denied` or `ENOENT: no such file or directory`.

```bash
# Check that the storage directory exists and is writable
ls -la server/storage/

# Create it if missing
mkdir -p server/storage/uploads server/storage/screenshots server/storage/agent-updates

# Fix permissions (the server process user must own these)
chown -R lightman:lightman server/storage/
chmod -R 755 server/storage/
```

::: tip
The `STORAGE_PATH` environment variable overrides the default `server/storage/` location. If set, ensure that directory exists and has correct permissions.
:::

## PM2 / systemd Service Not Starting

**Symptom:** The server does not start after a reboot or `pm2 start` / `systemctl start` fails.

### PM2

```bash
# Check PM2 process list
pm2 list

# View recent logs
pm2 logs lightman-server --lines 50

# Common fix: regenerate the startup script
pm2 startup
pm2 save

# Restart from the ecosystem file
cd server && pm2 start ecosystem.config.js
```

### systemd

```bash
# Check service status
sudo systemctl status lightman-server

# View logs
sudo journalctl -u lightman-server -n 50 --no-pager

# Common issues:
# - Wrong ExecStart path in the .service file
# - Environment variables not loaded (check EnvironmentFile= directive)
# - Node.js not in PATH for the service user

# Reload after editing the service file
sudo systemctl daemon-reload
sudo systemctl restart lightman-server
```

::: warning Environment Variables in systemd
systemd does not load `.env` files automatically. The service file must either use `EnvironmentFile=/path/to/server/.env` or set each variable with `Environment=KEY=VALUE`.
:::

## Still Stuck?

1. Check the server logs: `pm2 logs lightman-server` or `journalctl -u lightman-server -f`
2. Verify the health endpoint: `curl http://localhost:3001/api/health`
3. Run the test suite to confirm nothing is fundamentally broken: `cd server && npm test`
4. See [Logs & Diagnostics](./logs-diagnostics) for more ways to investigate
