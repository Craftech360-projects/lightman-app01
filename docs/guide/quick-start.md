---
title: Quick Start
description: Get LIGHTMAN running locally in under 5 minutes.
---

# Quick Start

This guide walks you through setting up a local development environment for the full LIGHTMAN stack.

## 1. Clone the Repository

```bash
git clone https://github.com/sagrkv/lightman-app01.git
cd lightman-app01
```

## 2. Run the Setup Script

The `setup.sh` script automates the entire setup process:

```bash
bash setup.sh
```

This script performs the following steps:

1. **Verifies prerequisites** -- checks that `node` (v20+), `npm`, and `psql` are installed
2. **Creates the PostgreSQL database** -- creates a `lightman` database if it does not already exist
3. **Installs dependencies** -- runs `npm install` in `server/`, `admin/`, and `display/`
4. **Creates configuration** -- copies `server/.env.example` to `server/.env` if it does not exist
5. **Runs database migrations** -- applies all Knex migration files to create the 16 database tables
6. **Seeds the database** -- creates the default admin user and sample data
7. **Builds production assets** -- builds both the admin UI and display app

::: warning Edit Your .env
After the first run, open `server/.env` and update the `DATABASE_URL` with your PostgreSQL credentials and set a strong `JWT_SECRET`. See [Environment Variables](./environment-variables) for details.
:::

## 3. Start Development Servers

```bash
npm run dev
```

This runs `dev.sh`, which starts all three services in parallel:

| Service | URL | Description |
|---|---|---|
| **CMS Server** | `http://localhost:3401` | Express API + WebSocket server |
| **Admin UI** | `http://localhost:3402` | Vite dev server with hot reload |
| **Display App** | `http://localhost:3403` | Vite dev server with hot reload |

Press `Ctrl+C` to stop all services. The script tracks child PIDs and cleans up gracefully.

::: tip Running Individual Services
You can also start services individually:

```bash
npm run dev:server   # CMS server only
npm run dev:admin    # Admin UI only
npm run dev:display  # Display app only
npm run dev:agent    # Agent only
```
:::

## 4. Log In to the Admin UI

Open your browser to **http://localhost:3402** and log in with the default credentials:

| Field | Value |
|---|---|
| Email | `admin@lightman.local` |
| Password | `admin123` |

::: danger Change the Default Password
The default credentials are for development only. In production, change the admin password immediately after first login. See [Deployment Hardening](/security/deployment-hardening) for the full security checklist.
:::

## 5. View the Display App

Open **http://localhost:3403** in another browser tab. Without a device provisioned, you will see the default "waiting for content" screen.

To provision a display, either:

- **Admin UI**: Go to Devices, create a new device, and note the device ID and API key
- **URL Parameters**: Open the display app with query parameters: `http://localhost:3403?deviceId=<id>&apiKey=<key>`

## 6. Start the Agent (Optional)

If you want to test the device agent locally:

```bash
npm run dev:agent
```

The agent reads its configuration from `agent/agent.config.json`:

```json
{
  "serverUrl": "http://localhost:3001",
  "deviceSlug": "dev-display-01",
  "healthIntervalMs": 60000,
  "logLevel": "debug",
  "logFile": "agent.log",
  "identityFile": ".lightman-identity.json"
}
```

The agent will connect to the CMS server via WebSocket at `/ws/agent` and begin reporting health data.

## Common Commands

| Command | Description |
|---|---|
| `npm run dev` | Start all services (server, admin, display) |
| `npm run dev:server` | Start CMS server only |
| `npm run dev:admin` | Start admin UI dev server only |
| `npm run dev:display` | Start display app dev server only |
| `npm run dev:agent` | Start agent in watch mode |
| `npm run build` | Build all packages for production |
| `npm run migrate` | Run database migrations |
| `npm run seed` | Seed the database with default data |
| `npm run test` | Run all test suites |
| `npm run docs:dev` | Start the documentation site (VitePress) |

## Next Steps

- [Project Structure](./project-structure) -- understand the monorepo layout
- [Environment Variables](./environment-variables) -- configure the server, display, and agent
- [Security Posture](/security/) -- review the security architecture
- [API Reference](/api/) -- explore the REST and WebSocket APIs
