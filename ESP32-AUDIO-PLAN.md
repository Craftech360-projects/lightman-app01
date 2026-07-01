# ESP32 SD-Audio Device — Integration Plan

Adds a new class of LIGHTMAN device: an **ESP32 that stores audio files on a microSD card**, plays them, and lets the admin panel **inventory, replace, and monitor** those files over **LAN + MQTT**.

It reuses the existing LIGHTMAN MQTT bus (`lightman/devices/...`), the server's `mqttClient.ts`, the admin WebSocket push (`pushToAdmins`), and the existing file-storage system. The ESP32 becomes a row in the `devices` table with a new `device_kind = 'esp32-audio'`.

---

## 0. Goals (restating the 3 requirements)

| # | Requirement | How it is met |
|---|-------------|---------------|
| 1 | **Detect** audio files on the SD card | ESP32 walks the SD card, builds an inventory (path, size, mtime, sha256) and publishes it on MQTT (retained). Admin shows the list. |
| 2 | **Update** each file from the admin panel | Admin uploads the new file to the LIGHTMAN server. Server tells the ESP32 (via MQTT) to **pull** it over HTTP/LAN, verify the hash, and atomically replace it on SD. |
| 3 | **Know device status** | ESP32 publishes a heartbeat (online/offline via MQTT LWT, plus WiFi RSSI, free heap, SD free space, uptime, firmware version, currently-playing). Admin shows live status. |

**Key design decision — file transfer uses a "pull" model, not MQTT payloads.** Audio files are large; MQTT is for control/status only. The server stores the file (existing storage), then sends a small MQTT command containing a **download URL + sha256 + size**. The ESP32 streams it down over HTTP on the LAN. This is reliable, verifiable, and keeps the broker light.

---

## 1. System Architecture

```mermaid
flowchart LR
    subgraph Admin["Admin UI (React)"]
      A1["Audio Devices page<br/>list files / upload / status"]
    end
    subgraph Server["LIGHTMAN Server (Docker :3401)"]
      S1["REST API"]
      S2["mqttClient.ts"]
      S3["File storage<br/>(server/storage)"]
      DB[("PostgreSQL")]
    end
    B(["Mosquitto<br/>MQTT broker"])
    subgraph ESP["ESP32 Audio Device (LAN)"]
      E1["WiFi + MQTT client"]
      E2["SD card (microSD)"]
      E3["I2S DAC + amp → speaker"]
    end

    A1 -->|HTTP REST| S1
    S1 --- DB
    S1 --- S3
    S2 <-->|pub/sub| B
    E1 <-->|pub/sub| B
    E1 -->|HTTP GET download| S1
    E2 --- E1
    E1 --- E3
```

- **Control plane:** MQTT (status, inventory, commands, acks).
- **Data plane:** HTTP over LAN (file download = ESP32 pulls from server; firmware OTA the same way).
- Server is the broker's authority; admin never talks to the ESP32 directly.

---

## 2. HARDWARE PLAN

### 2.1 Recommended Bill of Materials (per device)

| Part | Recommendation | Why |
|------|----------------|-----|
| MCU | **ESP32-S3-DevKitC-1 (N16R8)** — 16 MB flash, 8 MB PSRAM | PSRAM for audio decode buffers + OTA headroom; native USB for flashing/debug. (Plain ESP32-WROOM-32 also works if cost-sensitive.) |
| SD storage | microSD (Class 10 / A1), 8–32 GB | Holds the audio library. FAT32 (≤32 GB) or exFAT. |
| SD interface | **SDMMC 4-bit** (preferred) or SPI | SDMMC is much faster for reads + downloads; SPI is simpler to wire if pins are tight. |
| Audio out | **MAX98357A** (I2S Class-D mono amp, 3.2 W) | Direct I2S from ESP32, drives a speaker, no analog noise. Use **PCM5102A** instead if you need line-out to an external amplifier. |
| Speaker | 4–8 Ω, 3 W (match enclosure) | — |
| Power | 5 V / ≥2 A supply | WiFi + amp current spikes; under-powering causes brownout resets. |
| Optional | Push-button / PIR / proximity trigger | If playback is event-triggered like the existing monophone/proximity templates. |

### 2.2 Wiring (ESP32-S3 + SDMMC + MAX98357A)

> Pin numbers are a sane default for ESP32-S3; confirm against your exact board's silkscreen. On classic ESP32, SDMMC is fixed to GPIO 2/4/12/13/14/15.

**microSD (SDMMC 4-bit):**
| SD pin | ESP32-S3 GPIO |
|--------|---------------|
| CLK | 14 |
| CMD | 15 |
| D0 | 2 |
| D1 | 4 |
| D2 | 12 |
| D3 | 13 |
| VDD | 3V3 |
| VSS | GND |

> If using **SPI SD module** instead: MOSI=11, MISO=13, SCK=12, CS=10 (adjust to board).

**MAX98357A (I2S):**
| Amp pin | ESP32-S3 GPIO |
|---------|---------------|
| BCLK | 26 |
| LRC (WS) | 25 |
| DIN | 22 |
| GAIN | float (9 dB) / tie for other gains |
| SD (shutdown) | optional GPIO to mute |
| VIN | 5V |
| GND | GND |

### 2.3 Hardware considerations / gotchas
- **Power first.** Most ESP32 audio instability is a weak 5 V rail. Add a 470–1000 µF cap near the amp.
- **Common ground** between SD module, amp, and ESP32.
- **SDMMC vs SPI:** SDMMC frees the SPI bus and roughly doubles download/playback throughput; pick it unless your pins are committed.
- **Filesystem:** FAT32 keeps things simple and is supported by `SD_MMC`. Use 8.3-safe or short ASCII names where possible; LFN works but keep paths < 255 bytes.
- **microSD quality matters** — counterfeit/slow cards cause write failures during replacement. Buy A1-rated.
- **Heat:** Class-D amp + enclosure; ensure ventilation for continuous playback.

---

## 3. SOFTWARE PLAN

### 3.1 Firmware stack (ESP32)

- **Framework:** Arduino-ESP32 via **PlatformIO** (faster iteration; ESP-IDF is an option if you prefer).
- **Libraries:**
  - WiFi (built-in)
  - **PubSubClient** (MQTT) — or `arduino-mqtt`/async-mqtt if you want larger buffers
  - **ArduinoJson** — build/parse inventory + status + commands
  - **SD_MMC** (or `SD` for SPI) — card access
  - **HTTPClient** / `esp_http_client` — streaming file download (data plane)
  - **mbedtls** (bundled) — SHA-256 verification
  - **ESP32-audioI2S** (schreibfaul1) — MP3/WAV/AAC playback over I2S
  - **Update** + **HTTPUpdate** — OTA firmware (bonus)
  - **Preferences/NVS** — store WiFi creds, deviceId, server URL, MQTT creds

### 3.2 Firmware module breakdown

```
firmware/
├── platformio.ini
└── src/
    ├── main.cpp            // setup/loop, state machine
    ├── config.h            // pins, topic templates, defaults
    ├── net.cpp/.h          // WiFi connect + reconnect
    ├── mqtt.cpp/.h         // connect, LWT, subscribe, publish helpers
    ├── inventory.cpp/.h    // walk SD, hash, build/publish inventory
    ├── transfer.cpp/.h     // HTTP pull → .tmp → verify → atomic rename
    ├── player.cpp/.h       // I2S playback (play/stop/volume)
    ├── status.cpp/.h       // heartbeat metrics
    └── ota.cpp/.h          // firmware self-update (optional)
```

**Main loop state machine (high level):**
1. Boot → mount SD → connect WiFi → connect MQTT (publish `online` to status, set LWT `offline`).
2. On connect: publish **inventory** (retained) + first **status**.
3. Every `HEARTBEAT_MS` (e.g. 30 s): publish **status**.
4. On `cmd` message: dispatch (scan / update_file / delete_file / play / stop / set_volume / reboot / ota). Publish a `cmd/result` ack for each.
5. Audio playback runs in a task/loop tick; never blocks MQTT keepalive.

### 3.3 MQTT topic design

Aligns with the existing `lightman/devices/{id}/...` convention used by `mqttClient.ts`. `{id}` = the device's UUID (or MAC) from the `devices` table.

| Topic | Dir | Retained | Payload |
|-------|-----|----------|---------|
| `lightman/devices/{id}/status` | ESP→server | ✅ | `{ online, fw, ip, rssi, freeHeap, sdTotal, sdFree, uptime, nowPlaying }` |
| `lightman/devices/{id}/lwt` | broker | ✅ | `offline` (MQTT Last Will; ESP sets `online` on connect) |
| `lightman/devices/{id}/inventory` | ESP→server | ✅ | `{ rev, count, files:[{path,size,mtime,sha256}] }` |
| `lightman/devices/{id}/cmd` | server→ESP | ❌ | `{ id, cmd, ...args }` |
| `lightman/devices/{id}/cmd/result` | ESP→server | ❌ | `{ id, cmd, ok, error?, progress? }` |
| `lightman/devices/{id}/events` | ESP→server | ❌ | reuse existing events topic (e.g. button/proximity triggers) |

**Command examples (server → ESP):**
```jsonc
// rescan SD and republish inventory
{ "id": "c1", "cmd": "scan" }

// replace (or add) a file — the core "update" operation
{ "id": "c2", "cmd": "update_file",
  "path": "/tracks/01-intro.mp3",
  "url":  "http://192.168.10.100:3401/api/audio/blob/9af3...",
  "size": 1843200,
  "sha256": "e3b0c44298fc1c149afbf4c8996fb924..." }

{ "id": "c3", "cmd": "delete_file", "path": "/tracks/old.mp3" }
{ "id": "c4", "cmd": "play", "path": "/tracks/01-intro.mp3" }
{ "id": "c5", "cmd": "stop" }
{ "id": "c6", "cmd": "set_volume", "value": 70 }
{ "id": "c7", "cmd": "reboot" }
{ "id": "c8", "cmd": "ota", "url": "http://.../firmware.bin", "sha256": "..." }
```

**Ack (ESP → server), including progress for long downloads:**
```jsonc
{ "id": "c2", "cmd": "update_file", "ok": false, "progress": 42 }   // 42% downloaded
{ "id": "c2", "cmd": "update_file", "ok": true }                    // verified + swapped
{ "id": "c2", "cmd": "update_file", "ok": false, "error": "sha_mismatch" }
```

### 3.4 Flow 1 — Detect files (inventory)

```mermaid
sequenceDiagram
    participant ESP as ESP32
    participant B as MQTT
    participant S as Server
    participant A as Admin UI
    ESP->>ESP: walk SD card, stat each file
    ESP->>ESP: sha256 (cached in /.lightman/index.json)
    ESP->>B: publish inventory (retained)
    B->>S: inventory msg
    S->>S: upsert device_files rows
    S-->>A: pushToAdmins(inventory) via WebSocket
    A->>A: render file list
```

- ESP scans on boot, on `scan` command, and after any `update_file`/`delete_file`.
- **SHA caching:** hashing every file on every boot is slow. Cache `{path,size,mtime,sha256}` in `/.lightman/index.json` on the SD; only re-hash files whose size/mtime changed. Bump an `rev` counter so the server can ignore stale retained messages.
- If inventory is large, either (a) keep one JSON if it fits the MQTT buffer (raise PubSubClient `MQTT_MAX_PACKET_SIZE`, e.g. 8–16 KB), or (b) page it (`inventory/part/{n}`), or (c) publish a tiny summary on MQTT and expose the full list at an ESP HTTP endpoint the server polls. Start with (a); move to (c) only if libraries become awkward.

### 3.5 Flow 2 — Update a file (the important one)

```mermaid
sequenceDiagram
    participant A as Admin UI
    participant S as Server
    participant B as MQTT
    participant ESP as ESP32
    A->>S: POST /api/audio/upload (file + target path + deviceId)
    S->>S: store blob, compute sha256+size, create transfer record
    S->>B: publish cmd update_file {url, sha256, size}
    B->>ESP: cmd
    ESP->>S: HTTP GET url  (stream to /path.tmp on SD)
    loop while downloading
      ESP->>B: cmd/result {progress}
    end
    ESP->>ESP: sha256(/path.tmp) == expected?
    alt match
      ESP->>ESP: rename /path.tmp -> /path (atomic swap)
      ESP->>B: cmd/result {ok:true}
      ESP->>B: publish updated inventory
    else mismatch
      ESP->>ESP: delete /path.tmp
      ESP->>B: cmd/result {ok:false, error:"sha_mismatch"}
    end
    B-->>S-->>A: live progress + final result
```

Why this shape:
- **Download to `*.tmp` then rename** → power loss mid-transfer never corrupts the live file.
- **sha256 + size verify** → guarantees the file on SD matches what the admin uploaded.
- **Pull over HTTP** → no base64-over-MQTT, resumable, uses the LAN's full bandwidth.
- If the file being replaced is currently playing, ESP stops playback first, swaps, then optionally resumes.

### 3.6 Flow 3 — Device status

- On MQTT connect, ESP publishes `status {online:true,...}` (retained) and registers an **LWT** so the broker auto-publishes `offline` if the ESP drops.
- Heartbeat every 30 s with: firmware version, IP, WiFi RSSI, free heap, SD total/free bytes, uptime, `nowPlaying`.
- Server marks the device `online`/`last_seen` (same `devices` table logic already in `mqttClient.ts`) and forwards to admin via `pushToAdmins`.
- Admin shows a green/red dot, free-space bar, and current track.

### 3.7 Server changes (`server/`)

1. **MQTT** — extend `mqttClient.ts`:
   - Subscribe additionally to `lightman/devices/+/status`, `.../inventory`, `.../cmd/result`.
   - On `status` → update `devices.status/last_seen` + store latest metrics; `pushToAdmins`.
   - On `inventory` → upsert into new `device_files` table; `pushToAdmins`.
   - On `cmd/result` → update `audio_transfers` row + `pushToAdmins` progress.
   - Add `publishAudioCommand(deviceId, cmd)` helper (wraps existing `client.publish` to `.../cmd`).
2. **REST routes** (`server/src/routes/audio.ts`, new):
   - `POST /api/audio/upload` — multipart upload; stores blob via existing storage; computes sha256+size; creates `audio_transfers`; calls `publishAudioCommand(..., update_file)`.
   - `GET  /api/audio/blob/:id` — the URL the ESP downloads (device-auth or signed token; LAN-only).
   - `GET  /api/audio/devices/:id/files` — inventory from DB.
   - `GET  /api/audio/devices/:id/status` — latest status.
   - `POST /api/audio/devices/:id/command` — generic passthrough (scan/play/stop/volume/delete/reboot/ota).
3. **DB migrations** (Knex):
   - `devices.device_kind` (text, e.g. `'esp32-audio'`) — distinguish from kiosk agents.
   - `device_files (id, device_id, path, size, sha256, mtime, updated_at)` — current inventory.
   - `audio_transfers (id, device_id, path, blob_id, sha256, size, status, progress, error, created_at)` — track each replace.
4. **Auth:** ESP authenticates with a per-device API key (same pattern as kiosk `apiKey`) for both MQTT (username/password on broker) and the `/api/audio/blob/:id` download.

### 3.8 Admin UI changes (`admin/`)

New **"Audio Devices"** section:
- **Device list** with live status (online dot, RSSI, SD free space, firmware, now-playing) — fed by the admin WebSocket.
- **Device detail / file manager:**
  - Table of files: path, size, last-updated, sha256 (short).
  - Per-row **"Replace"** button → file picker → `POST /api/audio/upload` → live progress bar driven by `cmd/result` WebSocket messages.
  - **"Add file"**, **"Delete"**, **"Rescan SD"** actions.
  - Playback controls (play/stop/volume) for on-site testing.
  - Optional **bulk replace** (zip → server unpacks → queues N `update_file` commands).
- Reuses existing TanStack Query + Zustand + admin WebSocket plumbing.

### 3.9 Database summary

```
devices            + device_kind ('esp32-audio')
device_files       id, device_id→devices, path, size, sha256, mtime, updated_at   (UNIQUE device_id+path)
audio_transfers    id, device_id, path, blob_id, sha256, size, status, progress, error, created_at
```

---

## 4. Security & Robustness

- **Per-device API key** for MQTT (broker ACLs so device X can only pub/sub `lightman/devices/{X}/...`) and for HTTP blob download.
- **Hash + size verification** on every transfer; reject on mismatch, keep old file.
- **Atomic swap** (`.tmp` → rename) so a failed/interrupted update never leaves a half-written file live.
- **LWT** for reliable offline detection.
- **Rate/timeout:** ESP download timeout + retry with backoff; server marks transfer `failed` if no ack within N seconds.
- **OTA (optional)** uses the same verify-then-apply pattern with the `Update` library and a rollback partition.
- LAN-only by default (matches current LIGHTMAN deployment); if exposed beyond LAN, put TLS on the broker (8883) and HTTPS on blob downloads.

---

## 5. Phased Implementation Roadmap

| Phase | Deliverable | Done when |
|-------|-------------|-----------|
| **0. Hardware bring-up** | ESP32 + SD + amp wired; plays a test file from SD over I2S | Audio out of speaker from an SD file |
| **1. Connectivity** | WiFi + MQTT connect, LWT, heartbeat status | Device shows online + metrics on broker |
| **2. Inventory** | SD walk + sha256 cache + retained inventory publish | Admin lists actual SD files |
| **3. Server plumbing** | Migrations, `mqttClient` handlers, `/api/audio/*` routes | Inventory + status persisted in DB, visible via API |
| **4. File replace** | `update_file` end-to-end (upload → pull → verify → swap → re-inventory) | Replacing a file from admin updates SD + list |
| **5. Admin UI** | Audio Devices page: list, status, replace w/ progress, playback controls | Non-dev can replace audio from the panel |
| **6. Hardening** | Auth/ACLs, retries/timeouts, atomic edge cases, optional OTA | Survives power-loss-mid-update + bad cards |

---

## 6. Open Decisions (confirm before Phase 0)

1. **Playback role:** Does the ESP32 *play* the audio (speaker attached), or is it pure storage that another device reads? → affects amp/speaker BOM and the `player` module.
2. **Audio format:** MP3 vs WAV vs AAC? (MP3 = small files; WAV = simplest decode, larger files.)
3. **Trigger model:** Continuous loop, button/PIR-triggered, or remote `play` command only? (Mirrors monophone/proximity templates.)
4. **SD interface:** SDMMC 4-bit (recommended) vs SPI — drives the pin map and download speed.
5. **Quantity & enclosure:** how many devices, and is line-out to an existing amp needed (PCM5102A) instead of MAX98357A?
6. **Inventory size:** rough file count/total size, to decide single-message vs paged vs HTTP-pulled inventory.

---

*Fits the existing LIGHTMAN model: the ESP32 is just another `devices` row on the same MQTT bus, managed from the same admin panel, with files served from the same storage system.*
