---
title: Troubleshooting
description: Decision tree for diagnosing and resolving common LIGHTMAN issues.
---

# Troubleshooting

Use this decision tree to quickly identify and resolve problems across the LIGHTMAN platform. Start with the symptom you are seeing, then follow the link to the relevant troubleshooting page.

## What is wrong?

### The server will not start or is returning errors

API returning 500s, database connection failures, migration errors, port conflicts, or JWT problems.

**Go to:** [Server Issues](./server-issues)

---

### A device is offline or unreachable

Devices showing "offline" in the admin dashboard, WebSocket connections failing, API key mismatches, or MQTT/hardware integration timeouts.

**Go to:** [Device Connectivity](./device-connectivity)

---

### The agent is misbehaving or not running

Agent provisioning failures, crash loops, OTA update errors, high memory usage, or the agent service refusing to start.

**Go to:** [Agent Issues](./agent-issues)

---

### A display screen shows incorrect or no content

Blank screens, video playback failures, MQTT-triggered templates not firing, content not refreshing, or ES2015 compatibility errors on older Chromium browsers.

**Go to:** [Display Issues](./display-issues)

---

### I need to find logs or run diagnostics

Where to find server logs, agent logs, display console output, admin UI device log viewer, database audit trail, and MQTT message debugging.

**Go to:** [Logs & Diagnostics](./logs-diagnostics)

---

## Quick Checks

Before diving into specific troubleshooting pages, verify these fundamentals:

::: tip Sanity Checklist
1. **Server running?** -- `curl http://server-ip:3001/api/health` should return `{"status":"ok"}`
2. **Database running?** -- `pg_isready -h localhost -p 5432` should return "accepting connections"
3. **Migrations applied?** -- `cd server && npx knex migrate:latest` to ensure the schema is current
4. **Network reachable?** -- `ping server-ip` from the device confirms LAN connectivity
5. **Correct environment?** -- Verify `server/.env` has the right `DATABASE_URL`, `JWT_SECRET`, and `PORT`
:::

## System Health at a Glance

| Component | Health Check | Expected Response |
|-----------|-------------|-------------------|
| CMS Server | `GET /api/health` | `{"status":"ok"}` |
| PostgreSQL | `pg_isready` | "accepting connections" |
| Mosquitto | `mosquitto_sub -t '$SYS/broker/uptime'` | Broker uptime string |
| Device Agent | Admin UI > Devices > Agent tab | Green status indicator |
| Display App | Admin UI > Devices > Overview tab | "online" with recent heartbeat |

## Architecture Reference

When troubleshooting, it helps to understand which components talk to each other:

```
Admin UI ──REST/WS──> CMS Server (port 3001) ──> PostgreSQL
Display  ──REST/WS──>      |
Agent    ──WS /ws/agent──> |
ESP32    ──MQTT──> Mosquitto ──> CMS Server
                   |
Server ──PJLink TCP──> Projectors
Server ──TCP──> DALI/DMX Gateway
Server ──REST──> Samsung SSSP
```

All components run on a **closed LAN** with no internet access. If something is not working, the issue is always local: network cables, service processes, configuration files, or database state.
