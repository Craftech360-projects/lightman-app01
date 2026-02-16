# LIGHTMAN Security Posture

This document describes the security architecture, known trade-offs, and
deployment assumptions for the LIGHTMAN display management system. It is
intended for developers and operators responsible for maintaining or
extending the platform.

## Deployment Context

LIGHTMAN is designed for **closed-LAN deployments** (museum and experience
center environments) with **no internet access**. All traffic stays on the
local network. The security decisions documented below reflect this
constraint. If the system is ever exposed to a public network, each section
notes what must change.

---

## 1. Authentication Architecture

LIGHTMAN uses a dual authentication scheme:

- **Admin UI (JWT):** Administrators authenticate via email/password at
  `POST /api/auth/login`. The server returns a signed JWT containing the
  user's ID, email, role, and site access list. All subsequent admin API
  requests include this token in the `Authorization: Bearer <token>` header.
  - Passwords are hashed with **bcrypt (12 rounds)**.
  - JWTs include a unique `jti` (JWT ID) claim for rotation/revocation.
  - Token refresh is handled by `POST /api/auth/refresh`, which revokes the
    old `jti` and issues a fresh token. The admin UI refreshes automatically
    every 14 minutes.
  - Password changes set `token_valid_after` on the user row, immediately
    invalidating all previously issued tokens for that user.
  - Revoked JTIs are stored in the `revoked_tokens` database table with an
    LRU in-memory cache for fast lookups. An hourly cleanup job purges
    expired entries.

- **Display Devices (API Key):** Each device is provisioned with a
  long-lived API key stored in the device's `config` JSONB column
  (`config->>'apiKey'`). Devices present this key in the `Authorization:
  Bearer <apiKey>` header for REST calls and as a query parameter for
  WebSocket connections.

- **Role-Based Access Control:** Four roles are supported: `super_admin`,
  `site_admin`, `content_manager`, and `operator`. Role checks are enforced
  by the `requireRole` middleware. Site-scoped access is enforced by
  `requireSiteAccess`.

### Brute Force Protection

- **Rate limiting:** Login requests are rate-limited to 5 attempts per
  minute per IP via `express-rate-limit`.
- **Account lockout:** After 10 consecutive failed login attempts for the
  same email, the account is locked for 15 minutes. Lockout state is held
  in memory (resets on server restart).

---

## 2. WebSocket Token Handling

All three WebSocket endpoints authenticate via **query string parameters**:

| Endpoint       | Auth Parameter       | Validated Against        |
|----------------|----------------------|--------------------------|
| `/ws`          | `?apiKey=<key>`      | `devices.config->>'apiKey'` |
| `/ws/agent`    | `?apiKey=<key>`      | `devices.config->>'apiKey'` |
| `/ws/admin`    | `?token=<jwt>`       | JWT signature + revocation check |

### Known Trade-off

Tokens passed in URL query strings are visible in:
- Server access logs (if an HTTP reverse proxy logs full URLs)
- Browser history (admin WS only, since display devices use headless kiosk)
- Network monitoring tools inspecting unencrypted traffic

**This is acceptable for a closed-LAN deployment** where log access is
restricted and network traffic is local.

### Public Network Mitigation

If LIGHTMAN is ever deployed on a public or semi-public network:
- Switch to **cookie-based authentication** for WebSocket upgrades (set an
  HttpOnly cookie before the upgrade request and validate it server-side).
- Alternatively, use **short-lived single-use upgrade tokens** exchanged
  via a REST endpoint immediately before the WebSocket connection.
- Enable **TLS (wss://)** to prevent tokens from being visible in transit.

---

## 3. Unauthenticated Storage Endpoint

The `/api/storage/*` route (`server/src/routes/storage.ts`) serves content
files (images, videos, PDFs) **without authentication**.

### Why

Display devices need to fetch media content directly by URL without
presenting a JWT or API key on every request. The content URLs are
constructed from UUIDs and version numbers, making them unguessable but not
secret.

### Protections In Place

- **Path traversal prevention:** The route resolves the full path and
  verifies it stays within the configured `STORAGE_PATH` directory.
- **Parameterized URL structure:** Files are addressed by
  `/:siteId/:contentType/:contentId/v:version/:filename`, requiring
  knowledge of valid UUIDs.
- **ETag / caching headers:** Standard HTTP caching is supported; no
  sensitive data is served.

### Public Network Mitigation

If deployed on a public network:
- Add **API key authentication** or **IP whitelisting** to the storage
  route.
- Consider signed URLs with time-limited tokens for media access.

---

## 4. Client-Side Token Storage

### Admin UI

The admin UI stores JWT tokens and user info in **sessionStorage** (key:
`lightman_auth`). See `admin/src/stores/auth.ts`.

- SessionStorage is scoped to the browser tab and cleared when the tab
  closes.
- It is accessible to JavaScript on the same origin, making it vulnerable
  to XSS.

### Display App

The display app stores its device ID and API key in **localStorage** (keys:
`lightman_device_id`, `lightman_api_key`). See `display/src/lib/config.ts`.

- LocalStorage persists across browser restarts, which is intentional for
  kiosk devices that may reboot.
- Display devices run in locked-down kiosk mode with no user interaction,
  so XSS risk is minimal.

### Why This Is Acceptable

On a closed LAN with no internet access:
- There is no external attack surface for XSS injection.
- Operators have physical control of all devices.
- The admin UI runs on trusted workstations.

### Public Network Mitigation

If deployed on a public network:
- Move admin tokens to **HttpOnly, Secure, SameSite=Strict cookies** to
  eliminate XSS-based token theft.
- Implement Content Security Policy (CSP) headers to reduce XSS attack
  surface.

---

## 5. Network Security Assumptions

- **Closed LAN:** The system runs on an isolated network with no internet
  gateway. All devices (displays, admin workstations, server) are on the
  same subnet.
- **No TLS by default:** Traffic between devices and the server is
  unencrypted HTTP/WS by default. This is acceptable on a physically
  secured local network.
- **TLS recommended:** If the LAN spans multiple rooms or buildings, TLS
  should be enabled via the nginx reverse proxy (see deployment scripts).
  Self-signed certificates are sufficient for a closed environment.
- **Firewall:** The server should only expose ports 3001 (HTTP/WS) and
  1883/1884 (MQTT) on the LAN interface. No ports should be exposed to
  external networks.

---

## 6. Audit Trail

All authentication events (login, login failure, password change) are
recorded in the `audit_logs` table with user ID, IP address, and timestamp.
This provides forensic capability for investigating unauthorized access
attempts.

---

## Summary of Acceptable Risks (Closed LAN Only)

| Risk                              | Severity | Status      |
|-----------------------------------|----------|-------------|
| WS tokens in URL query strings    | Low      | Accepted    |
| Unauthenticated storage endpoint  | Low      | Accepted    |
| Tokens in sessionStorage/localStorage | Low  | Accepted    |
| No TLS by default                 | Low      | Accepted    |

All of these risks become **Medium or High** if the system is deployed on a
public network. Refer to the mitigation notes in each section before any
such deployment.
