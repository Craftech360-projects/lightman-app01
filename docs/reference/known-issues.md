---
title: Known Issues & Limitations
description: Documented known issues, platform constraints, and accepted trade-offs in the LIGHTMAN system.
---

# Known Issues & Limitations

This page documents known issues, platform constraints, and deliberate trade-offs in the LIGHTMAN system. Items marked **Accepted** are intentional decisions for the closed-LAN deployment model.

## Display / Browser Constraints

### Chromium 56 on Samsung Tizen (ES2015 only)

| Property | Detail |
|----------|--------|
| **Affected** | Display App (Next.js client bundles) |
| **Severity** | High |
| **Status** | Permanent constraint |

Samsung Tizen smart signage displays ship with **Chromium 56**, which only supports **ES2015 (ES6)**. The following modern JavaScript features **must not** appear in any client-side code:

- Optional chaining (`?.`)
- Nullish coalescing (`??`)
- Logical assignment (`&&=`, `||=`, `??=`)
- `Array.prototype.at()`
- Top-level `await`
- Private class fields (`#field`)

::: warning
The Next.js build pipeline transpiles to ES2015, but third-party libraries may ship untranspiled code. Always verify bundle output when adding dependencies.
:::

**Workaround:** All client code is compiled to ES2015 via the Next.js/SWC toolchain. Template code is reviewed to avoid modern syntax.

---

### Samsung Tizen: 5 MB localStorage Limit

| Property | Detail |
|----------|--------|
| **Affected** | Display App local caching |
| **Severity** | Medium |
| **Status** | Permanent constraint |

Samsung Tizen WebKit enforces a **5 MB localStorage quota** per origin. This limits the amount of content metadata, playlist state, and configuration that can be cached locally.

**Workaround:** Only essential runtime state is persisted to localStorage. Content files are fetched from the server and are not cached in localStorage.

---

## Server / Authentication

### Account Lockout: In-Memory Only

| Property | Detail |
|----------|--------|
| **Affected** | CMS Server brute-force protection |
| **Severity** | Low |
| **Status** | Known limitation |

The brute-force lockout counter is stored **in-memory** on the server process. It resets when the server restarts. In a multi-process deployment (e.g., PM2 cluster mode), lockout state is **not shared** across workers.

**Impact:** An attacker could bypass lockout by waiting for a server restart, or by hitting different cluster workers. This is acceptable on a closed LAN with physical access control.

---

### WebSocket Tokens in URL Query Strings

| Property | Detail |
|----------|--------|
| **Affected** | Display WebSocket, Admin WebSocket, Agent WebSocket |
| **Severity** | Low |
| **Status** | Accepted for closed LAN |

WebSocket authentication tokens are passed as URL query parameters (e.g., `ws://server/ws/display?token=xxx`). This means tokens may appear in:

- Server access logs
- Reverse proxy logs
- Browser history (admin UI)

::: info Accepted Trade-Off
The WebSocket API does not support custom headers during the handshake in all browsers. Since LIGHTMAN operates on a **closed LAN with no internet access**, the exposure risk is minimal.
:::

---

### Unauthenticated Storage Endpoint

| Property | Detail |
|----------|--------|
| **Affected** | `/storage/*` static file serving |
| **Severity** | Low |
| **Status** | Accepted for closed LAN |

The content storage endpoint serves files (images, videos, PDFs) **without authentication**. Any device on the LAN can access stored content by URL.

**Rationale:** Display devices need to fetch content without maintaining an auth session. On a closed LAN, all devices are trusted.

---

## Agent System

### OTA Updates: No Delta Updates

| Property | Detail |
|----------|--------|
| **Affected** | Agent OTA Updater |
| **Severity** | Low |
| **Status** | Known limitation |

The agent OTA update mechanism downloads the **full tarball** for every update. Delta/incremental updates are not supported.

**Impact:** Each update transfers the full agent bundle (~2-5 MB). On a gigabit LAN this completes in under a second, so delta updates are not a priority.

---

## MQTT

### No Authentication by Default

| Property | Detail |
|----------|--------|
| **Affected** | MQTT broker (Mosquitto) |
| **Severity** | Medium |
| **Status** | Accepted for closed LAN |

The default MQTT broker configuration allows **anonymous access** without username/password authentication. Any device on the LAN can subscribe to or publish on MQTT topics.

**Mitigation:** The MQTT broker is bound to the LAN interface only. On a closed museum network with no internet gateway, this is acceptable. For deployments with stricter requirements, configure Mosquitto with a `password_file` and set `allow_anonymous false`.

::: tip Hardening MQTT
```ini
# /etc/mosquitto/mosquitto.conf
allow_anonymous false
password_file /etc/mosquitto/passwd
listener 1883 0.0.0.0
```
Then create credentials with `mosquitto_passwd`.
:::

---

## Testing

### Rate Limiter: Module-Level Singleton

| Property | Detail |
|----------|--------|
| **Affected** | Server test suite (Vitest + supertest) |
| **Severity** | Low (test-only) |
| **Status** | Known limitation |

The Express rate limiter is instantiated at **module load time** as a singleton. In the test suite, all requests within a single test file share the same rate limit budget of **5 requests/minute**.

**Impact:** Test files that send more than 5 requests to a rate-limited endpoint will see `429 Too Many Requests` responses. Tests are structured to stay within this budget or use separate test files.

**Workaround:** Split test scenarios across multiple test files so each gets its own rate limit window.

---

## Summary Table

| Issue | Scope | Severity | Resolution |
|-------|-------|----------|------------|
| Chromium 56 / ES2015 only | Display App | High | Compile to ES2015 |
| 5 MB localStorage | Display App | Medium | Minimal caching |
| In-memory lockout | Server | Low | Acceptable on LAN |
| WS tokens in query string | Server | Low | Accepted for LAN |
| Unauthenticated storage | Server | Low | Accepted for LAN |
| No delta OTA updates | Agent | Low | Full tarball only |
| MQTT anonymous access | MQTT | Medium | Accepted for LAN |
| Rate limiter singleton | Tests | Low | Split test files |
