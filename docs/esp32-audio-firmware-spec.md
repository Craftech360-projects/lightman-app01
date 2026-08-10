# ESP32 SD-Audio Device — Hardware & Firmware Contract

**Device type:** `esp32_audio`
**Audience:** whoever writes/maintains the ESP32 firmware
**Status of the other side:** the server, broker plumbing and admin UI for this device type are **already implemented and deployed**. This document is the contract the firmware has to satisfy to work with them — nothing here is aspirational unless it is explicitly marked *Not implemented*.

Server-side implementation for reference:

| Concern | File |
|---|---|
| HTTP API + blob/firmware download | [audio.ts](server/src/routes/audio.ts) |
| MQTT ingest (status / inventory / acks) and command publish | [mqttClient.ts](server/src/services/mqttClient.ts) |
| Offline sweeper (2-minute rule) | [offlineDetector.ts](server/src/services/offlineDetector.ts) |
| Admin file panel | [AudioDevicePanel.tsx](admin/src/components/AudioDevicePanel.tsx) |
| Admin health + OTA panel | [Esp32AgentTab.tsx](admin/src/components/agent/Esp32AgentTab.tsx) |
| Route mounting / timeouts / rate limit | [app.ts:320-383](server/src/app.ts#L320-L383) |

---

## 1. Topology

```
  ┌──────────────────┐        MQTT 1883 (QoS 1)        ┌──────────────────┐
  │   ESP32 device   │◄───────────────────────────────►│  Mosquitto (LAN) │
  │  SD card + audio │                                  └────────┬─────────┘
  │  Ethernet/Wi-Fi  │                                           │ MQTT
  └────────┬─────────┘                                  ┌────────▼─────────┐
           │  HTTP GET (pull, no auth header)           │  lightman-app    │
           └───────────────────────────────────────────►│  :3401 + Postgres│
              /api/audio/blob/<deviceId>                └────────┬─────────┘
              /firmware/<variant>-<ver>.bin                      │ admin WS
                                                        ┌────────▼─────────┐
                                                        │   Admin UI       │
                                                        └──────────────────┘
```

Two channels, and both are required:

* **MQTT** — control plane. Commands down, status/inventory/acks up. Small JSON only.
* **HTTP** — data plane. The device **pulls** audio blobs and firmware images. The server never pushes bytes to the device.

---

## 2. Hardware expectations

The server's data model tells you what the firmware is expected to be able to report. Anything in the status payload that the hardware can't answer must still be omitted cleanly (see §5.2), but these are the assumptions baked into the admin UI:

| Subsystem | Requirement | Why |
|---|---|---|
| **MCU** | ESP32 (or -S3) with **≥ 4 MB flash** and a partition table carrying `otadata` + **two OTA app slots** | OTA is mandatory; a single-`factory` layout fails at `esp_ota_begin` with `ESP_ERR_INVALID_ARG` before any download starts |
| **RAM** | Enough headroom that `free_heap` stays healthy while an HTTP download + SHA-256 + SD write run concurrently. PSRAM is not required if you stream in ≤ 4 KB chunks | `free_heap` / `min_free_heap` are surfaced in the admin UI |
| **Network** | Wired Ethernet preferred (W5500 / LAN8720). The firmware reports `link_up` | The UI has a dedicated "Ethernet — Link up/down" field |
| **Storage** | SD card (SDMMC or SPI), FAT32. Must report total/free bytes and a mount-health flag | `sd_ok`, `sd_free_bytes`, `sd_total_bytes` |
| **Audio out** | Not observable from the server — firmware's choice. I2S DAC (e.g. MAX98357A / PCM5102) is strongly recommended over the ESP32 internal DAC for museum audio quality | — |
| **Trigger input** | Per variant — see below | Determines which firmware variant is flashed |

### 2.1 Variants

The variant string is a **hard identifier**. It is parsed out of the firmware filename by the server and re-checked by the device before flashing. Only these two are recognised today ([audio.ts:29](server/src/routes/audio.ts#L29)):

| Variant | Trigger hardware | Behaviour |
|---|---|---|
| `monophone` | Handset hook switch (magnetic reed / microswitch) | Lift → play the single track; replace → stop/fade |
| `monophone_btn` | Handset + physical button panel (up to 8 buttons) | Button selects which track plays |

Adding a third variant requires a one-line server change (`KNOWN_VARIANTS`) — coordinate before shipping firmware with a new variant name.

---

## 3. Identity and addressing — read this first

**The device's identity on the MQTT control plane is its IP address, as a literal string.**

* The server publishes commands to `lightman/devices/{ip}/cmd`, where `{ip}` is `devices.ip_address` from the database ([mqttClient.ts:105-116](server/src/services/mqttClient.ts#L105-L116)).
* Inbound status/inventory/acks are matched with `WHERE ip_address = <topic segment> AND type = 'esp32_audio'` ([mqttClient.ts:177-180](server/src/services/mqttClient.ts#L177-L180)). **A message from an unknown IP is silently discarded.**

Consequences the firmware must respect:

1. **The device needs a stable IP** — static config in NVS, or a DHCP reservation. A lease change silently severs the device from the server: no commands arrive, and every status it publishes is dropped on the floor.
2. **The topic segment must match the DB string exactly** — dotted-quad, no port, no CIDR suffix, no leading zeros (`192.168.0.137`, never `192.168.000.137`).
3. **The IP must be in a private range** (`10/8`, `172.16/12`, `192.168/16`, `127/8`, `169.254/16`, or IPv6 ULA/link-local). HTTP blob and firmware downloads are authorised purely by source address; a public-looking source gets `403` ([audio.ts:72-86](server/src/routes/audio.ts#L72-L86)).
4. **On an IP change, clear the stale retained messages.** Store the last-used IP in NVS. If the current IP differs on boot, publish a zero-length retained message to the *old* `…/status` and `…/inventory` topics before publishing at the new one. Otherwise the broker serves a permanently "online" ghost at the old address.

`deviceId` (the UUID in the blob URL) is separate — the device never needs to know it; it arrives inside the command payload's `url` field.

---

## 4. MQTT connection parameters

| Setting | Required value | Rationale |
|---|---|---|
| Broker | LAN Mosquitto, TCP **1883**, anonymous ([mosquitto.conf](mosquitto/config/mosquitto.conf)) | No TLS, no credentials on the museum LAN today |
| Client ID | **Stable across reboots** (e.g. `esp32-audio-<mac>`) | Required for session persistence |
| `clean_session` | **`false`** | See below |
| Subscribe QoS | **1** on `lightman/devices/{ip}/cmd` | Server publishes commands at QoS 1, **retain = false** |
| Keepalive | 30–60 s | Must be well under the 2-minute offline rule |
| Last Will | Topic `lightman/devices/{ip}/status`, **retained**, payload `{"online":false}` | The only way the server learns about an ungraceful drop in under 2 minutes |
| Reconnect | Exponential backoff, cap ~30 s, forever | — |

**Why `clean_session = false` matters:** commands are published non-retained at QoS 1. If the device has no persistent session, any command issued while it is offline is discarded by the broker and lost forever. The admin UI explicitly promises the opposite — it tells the operator *"this device is currently OFFLINE — the update will not start until it reconnects"* ([Esp32AgentTab.tsx:179](admin/src/components/agent/Esp32AgentTab.tsx#L179)). That promise is only kept if the device holds a persistent session so Mosquitto queues the QoS-1 command.

---

## 5. Topics

| Topic | Direction | Retain | QoS | Purpose |
|---|---|---|---|---|
| `lightman/devices/{ip}/cmd` | server → device | no | 1 | Commands |
| `lightman/devices/{ip}/cmd/result` | device → server | **no** | 1 | Command acks / progress |
| `lightman/devices/{ip}/status` | device → server | **yes** | 1 | Heartbeat + health |
| `lightman/devices/{ip}/inventory` | device → server | **yes** | 1 | Full SD file listing |

`cmd/result` **must not be retained**. The server applies every ack it receives to the stored transfer state; a retained ack is replayed to the server on every reconnect/restart and will corrupt that state (a replayed `done` wipes an unrelated in-flight transfer).

### 5.1 Heartbeat cadence — hard requirement

A background sweeper marks any device offline whose `last_seen` is older than **2 minutes**, and raises a `device_offline` alert at severity `high` ([offlineDetector.ts:37-63](server/src/services/offlineDetector.ts#L37-L63)). `last_seen` is only refreshed by an inbound MQTT message on one of the three device→server topics.

**Publish `status` at least every 60 seconds.** 30 s is the recommended value: it survives one lost publish before an alert fires.

### 5.2 `status` payload

```jsonc
{
  "online": true,             // bool  — REQUIRED. Anything other than literal false ⇒ online
  "ip": "192.168.0.137",      // str   — self-reported; must equal the topic segment
  "name": "D-AV03 Handset",   // str   — friendly zone/installation name
  "variant": "monophone_btn", // str   — MUST be one of the recognised variants, exactly
  "fw": "1.1.0",              // str   — running firmware version
  "sd_ok": true,              // bool  — card mounted and writable
  "sd_free_bytes": 3865470976,// int   — bytes
  "sd_total_bytes": 7969177600,
  "uptime": 84213,            // int   — SECONDS since boot (not ms)
  "free_heap": 143260,        // int   — bytes
  "min_free_heap": 98304,     // int   — bytes, low-water mark since boot
  "link_up": true,            // bool  — Ethernet PHY link
  "last_error": null          // str|null — last significant failure, human readable
}
```

Notes:

* `online` is evaluated as `payload.online !== false` — omitting it means online. Only the Last Will should ever carry `false`.
* **`uptime` is in seconds.** The UI divides by 86400/3600/60 directly.
* Fields the hardware genuinely cannot produce should be **omitted**, not sent as `0` — the UI renders `—` for absent values but `0 B` for a zero, which reads as a fault.
* Publish a fresh status immediately after boot, after an IP change, after SD remount, and after any transfer completes — not only on the timer.
* Keep the whole payload under ~1 KB (see §11.2).

### 5.3 `inventory` payload

```jsonc
{
  "files": [
    { "path": "/audio/1.mp3", "size": 4210688, "sha256": "…", "mtime": 1754812800 },
    { "path": "/audio/2.mp3", "size": 3987456 }
  ]
}
```

* `path` — **required, unique**. Absolute SD path with a leading `/`. It is used as the React list key and is echoed back verbatim as the destination in a replace command, so it must round-trip exactly.
* `size` — bytes. Optional but always send it; the operator uses it to sanity-check a replacement.
* `sha256` — hex, lowercase. Optional. Useful for the operator to confirm a replace actually landed. **Omit it if the listing has more than ~8 files** — 64 hex chars per entry is what will push the payload past the broker size limit (§11.2).
* `mtime` — Unix seconds. Optional; the ESP32 has no RTC unless you add SNTP, so omit rather than send epoch-0.
* The payload **replaces** the cached list wholesale — always send the complete listing, never a delta.
* Publish on: boot (after SD mount), every successful `scan`, and after any file is added/replaced/deleted.

An empty card is `{"files": []}`, not an absent message.

---

## 6. Commands

Every command the server publishes carries an `id` (UUID) and `ts` (server epoch ms) stamped on top of the action fields ([mqttClient.ts:110-113](server/src/services/mqttClient.ts#L110-L113)).

**Echo `id` back in every ack** — it is how the operator's UI correlates progress with what they clicked.

Firmware must ignore unknown `action` values and unknown extra fields rather than erroring, so the server can add commands without breaking deployed devices.

### 6.1 `scan`

```json
{ "action": "scan", "id": "…", "ts": 1754812800000 }
```

Re-walk the SD card and publish a fresh retained `inventory`. Sent every time an operator opens the file panel or hits **Fetch**.

**The inventory republish *is* the ack.** Do not send a `cmd/result` for `scan` — see §11.1.

### 6.2 `update_file` — replace/add an audio file

```json
{
  "action": "update_file",
  "url": "/api/audio/blob/8f2c…-uuid",
  "path": "/audio/3.mp3",
  "sha256": "9b74c9897bac770ffc029102a200c5de…",
  "size": 4210688,
  "transferId": "c1a9…-uuid",
  "id": "…", "ts": 1754812800000
}
```

`url` is a **server-relative path**. The firmware must prefix its configured server base URL (e.g. `http://192.168.10.100:3401`) — that base must be provisioned in NVS alongside the broker address.

Required sequence:

1. **Pre-flight, before any download.** Verify `sd_ok`; verify `size` fits in `sd_free_bytes` with margin. Fail fast with an error ack (`no_space`, `sd_fault`) — a failure here costs the operator nothing.
2. Ack `{"status":"downloading","progress":0}`.
3. `GET <base><url>`. No auth header. Expect `200`. Stream the body to a **temporary file** on the SD card (e.g. `<path>.part` or `/audio/.tmp-<transferId>`) — never write directly to `path`.
4. Compute SHA-256 incrementally over the received bytes as you write.
5. Emit throttled progress acks (§6.6).
6. On completion verify **both** the byte count against `size` **and** the digest against `sha256`. Mismatch ⇒ delete the temp file, ack `sha_mismatch` (or `size_mismatch`), leave the existing file untouched.
7. Stop any playback holding the target file and close its handle.
8. Delete `path` if present, rename temp → `path`.
9. Ack `{"status":"done","progress":100}`.
10. Re-scan and publish the retained `inventory`.

**Invariant: the target path is either the old complete file or the new complete file — never a partial one.** A visitor picking up the handset mid-transfer must get working audio.

**Parent directories:** the admin UI warns the operator that *"the folder must already exist on the device"* ([AudioDevicePanel.tsx:157-160](admin/src/components/AudioDevicePanel.tsx#L157-L160)) because current firmware doesn't create them. Creating missing parents (`mkdir -p` semantics) is a welcome improvement; if you implement it, say so and the UI copy gets dropped.

The canonical layout is `/audio/1.mp3` … `/audio/6.mp3`, but some cards keep files at the root. Do not hard-code the layout — honour whatever `path` arrives, and reject path traversal (`..`) and absolute paths outside the card.

### 6.3 `delete_file`

```json
{ "action": "delete_file", "path": "/audio/3.mp3", "id": "…", "ts": … }
```

Delete the file and republish the retained `inventory`. As with `scan`, the inventory republish is the ack — no `cmd/result` (§11.1).

Currently **firmware-dependent**: the server sends this happily and the button exists in the UI, but nothing verifies the device implements it ([audio.ts:396-397](server/src/routes/audio.ts#L396-L397)). If it is unimplemented, the operator sees a delete that silently does nothing.

### 6.4 `ota` — firmware update

```json
{
  "action": "ota",
  "url": "/firmware/monophone_btn-1.1.0.bin",
  "sha256": "…",
  "size": 1146880,
  "variant": "monophone_btn",
  "id": "…", "ts": …
}
```

Required sequence:

1. **Variant guard, before downloading.** If `variant` ≠ the variant compiled into this firmware, ack `variant_mismatch` and stop. This is the last line of defence against flashing button-panel firmware onto a plain handset.
2. `esp_ota_begin(next_partition, size)`. Failure here (no OTA slot, bad size) ⇒ ack `invalid_arg`.
3. Ack `{"status":"downloading","progress":0}`.
4. `GET <base><url>` (note: `/firmware/…`, **not** under `/api`). Stream through `esp_ota_write`, hashing as you go.
5. Verify SHA-256 over the full image. Mismatch ⇒ `esp_ota_abort`, ack `sha_mismatch`, **do not** set the boot partition.
6. `esp_ota_end` → `esp_ota_set_boot_partition`.
7. Ack `{"status":"done","progress":100}` and **wait for the PUBACK** (or ~500 ms) before rebooting — a `done` lost in the reboot leaves the operator's UI stuck at 99 %.
8. Reboot.
9. **Self-test on the new image**, with rollback enabled (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`): if MQTT connects and the SD mounts within a bounded window (~30 s), call `esp_ota_mark_app_valid_cancel_rollback()`. Otherwise `esp_ota_mark_app_invalid_rollback_and_reboot()`.
10. Publish a fresh `status` with the new `fw` string.

**Firmware image constraints:**

* `.bin` only, filename matching `^[A-Za-z0-9._-]+\.bin$`, max **16 MB** at upload ([audio.ts:25](server/src/routes/audio.ts#L25), [audio.ts:30](server/src/routes/audio.ts#L30)).
* Filename **must** be `<variant>-<version>.bin` — e.g. `monophone_btn-1.1.0.bin`. The server parses the variant from the prefix and refuses to accept an image it can't classify ([audio.ts:32-38](server/src/routes/audio.ts#L32-L38)).
* Images are stored in a **shared** firmware repo keyed by filename — re-uploading the same filename overwrites it for every device. Bump the version in the filename on every build.

### 6.5 Ack payload (`cmd/result`)

```jsonc
{
  "id": "…",                // echo of the command id
  "action": "update_file",  // or "ota"
  "status": "downloading",  // see below
  "progress": 42,           // int 0-100
  "error": null             // string on failure, else null/omitted
}
```

`status` vocabulary the server/UI understands ([mqttClient.ts:274-284](server/src/services/mqttClient.ts#L274-L284)):

| `status` | Server behaviour | UI |
|---|---|---|
| `downloading`, `verifying`, `writing`, or any other string | Merges `status`/`progress` into the stored transfer | Progress bar + label |
| `done` | **Clears** the stored transfer | Success toast, list refresh |
| `error` | Stores `error`, keeps the transfer for retry | Red banner + Retry/Dismiss |

`action` routing matters: `action: "ota"` updates `config.otaTransfer`; **every other value** updates `config.currentTransfer`. There is no third bucket.

### 6.6 Progress throttling

Every ack costs the server a Postgres write plus a WebSocket broadcast. **Emit at most ~1 ack per second**, or on every 5 % of progress, whichever is less frequent. Always emit the terminal `done`/`error` regardless of throttling.

### 6.7 Error vocabulary

The admin UI maps error substrings to plain-English explanations ([Esp32AgentTab.tsx:70-87](admin/src/components/agent/Esp32AgentTab.tsx#L70-L87)). Use strings containing these tokens so operators get a useful message instead of a raw code:

| Contains | Rendered as |
|---|---|
| `invalid_arg` | no OTA partition, or bad size/handle arg — failed *before* downloading |
| `validate` | image failed validation — corrupt, wrong chip, or wrong flash config |
| `no_mem` | ran out of memory during the update |
| `rollback` | new image booted but failed self-check — rolled back |
| `sha` / `mismatch` | downloaded bytes don't match the expected SHA-256 |
| `http` / `status` | download returned a non-200 HTTP status |
| `variant` | firmware variant does not match this device |
| `flash` | flash write failed while applying the image |

Suggested additional codes (no special UI mapping, shown verbatim): `no_space`, `sd_fault`, `timeout`, `rename_failed`, `path_invalid`, `size_mismatch`.

---

## 7. HTTP client requirements

Both downloads are **unauthenticated** — there is no token, header, or API key. Authorisation is purely "the request came from a private/LAN source address". Do not send an `Authorization` header; it is ignored.

| Endpoint | Auth | Rate limit | Timeout |
|---|---|---|---|
| `GET /api/audio/blob/<deviceId>` | source IP private, or exact match on `devices.ip_address` | **200 req/min per IP** ([app.ts:320-327](server/src/app.ts#L320-L327)) | 10 min |
| `GET /firmware/<name>.bin` | source IP private | none (outside `/api/`) | default |

Client requirements:

* **HTTP/1.1**, and handle `Content-Length`-terminated bodies. Both endpoints send `Content-Length` and `Accept-Ranges: bytes`.
* **Do not send `If-None-Match`.** Both endpoints implement ETags and will answer `304 Not Modified` with an empty body — which a naive client will happily write as a 0-byte file ([audio.ts:140-143](server/src/routes/audio.ts#L140-L143)).
* **`Range` is supported** (`206 Partial Content`, `Content-Range`, `416` on an out-of-range request). Use it to resume an interrupted transfer rather than restarting from zero — but keep total requests well under **200/min** on the blob endpoint, or the server starts returning `429 RATE_LIMITED`. Resume in large chunks (≥ 256 KB), never per-4 KB-block.
* **Treat any non-`200`/`206` as a failure** and ack `http_<code>`. Notably: `403` means the source IP was rejected (device on the wrong subnet/VLAN); `404` means the pending transfer was cleared or the firmware file was deleted server-side.
* Read timeout ~30 s per chunk with retry; overall budget can be generous (the server allows 10 minutes for `/api/audio`).
* The blob endpoint always serves **the single currently pending transfer** for that device — there is no per-file addressing. If two replaces are issued in quick succession the second overwrites the first server-side, so the device must fetch promptly on receiving the command, not lazily.

---

## 8. Boot sequence

```
1. Mount SD                      → sd_ok
2. Bring up network              → link_up, IP
3. If IP ≠ last IP in NVS        → clear retained status+inventory at the old IP topic
4. Connect MQTT (clean_session=false, LWT armed on the new status topic)
5. Subscribe lightman/devices/{ip}/cmd   ← queued commands drain here
6. Publish retained status  (online:true, fw, variant, uptime, heap, SD, link)
7. Scan SD, publish retained inventory
8. If this is the first boot of a new OTA image and self-test passed
                                 → esp_ota_mark_app_valid_cancel_rollback()
9. Enter the run loop: trigger handling + status every 30 s
```

Step 5 before step 6 matters: a command queued while the device was offline should start executing as early as possible.

---

## 9. Trigger events (only if this device also drives a browser display)

Separate from the audio control plane. Templates like [app01-monophone-audio](display/src/templates/app01-monophone-audio/README.md) listen for hardware events on a **different topic keyed by a different identity**:

```
lightman/devices/{controllerId}/events
```

`controllerId` is matched against `devices.mac_address` **or** `devices.id` — *not* the IP ([mqttClient.ts:305-311](server/src/services/mqttClient.ts#L305-L311)). Payload:

```json
{ "type": "button:press", "controllerId": "AA:BB:CC:DD:EE:FF", "timestamp": 1754812800000, "buttonId": 3 }
```

`type` ∈ `monophone:pickup` | `monophone:hangup` | `button:press` | `proximity:enter` | `proximity:leave`. `buttonId` accompanies `button:press`; `distance` accompanies proximity events.

A standalone `esp32_audio` device that plays its own audio off the SD card does **not** need to publish these — it handles its triggers internally. Only publish them if a screen elsewhere needs to react to the same handset.

---

## 10. Timing & resource budget

| Parameter | Value |
|---|---|
| Status publish interval | 30 s (**must** be < 120 s) |
| Offline threshold (server) | 120 s since last inbound message |
| MQTT keepalive | 30–60 s |
| Ack throttle | ≤ 1/s, or every 5 % progress |
| Blob rate limit | 200 req/min per source IP |
| `/api/audio` server timeout | 10 min |
| Max audio upload | 64 MB ([audio.ts:20](server/src/routes/audio.ts#L20)) |
| Max firmware image | 16 MB |
| Accepted audio formats | `.mp3 .wav .ogg .oga .aac .m4a` |
| MQTT payload ceiling | keep < 1 KB (§11.2) |

---

## 11. Known couplings and hazards

### 11.1 A `done` ack from *any* non-OTA action clears the in-flight audio transfer

The server buckets acks by `action === 'ota'` versus everything else — there is no `transferId` correlation ([mqttClient.ts:267-284](server/src/services/mqttClient.ts#L267-L284)). If the firmware acks a `scan` or `delete_file` with `status: "done"` while an `update_file` is in flight, the in-progress replace is wiped from the device record and the operator's progress bar vanishes mid-transfer.

**Firmware rule until the server disambiguates: only emit `cmd/result` for `update_file` and `ota`.** For `scan` and `delete_file`, the retained `inventory` republish is the acknowledgement.

### 11.2 Broker message size limit

Two Mosquitto configs exist in this repo. [mosquitto/config/mosquitto.conf](mosquitto/config/mosquitto.conf) (the LAN broker, no size limit) is the intended one; [server/mosquitto.conf](server/mosquitto.conf) sets `message_size_limit 1024`, and under that config **any inventory or status payload over 1 KB is silently dropped by the broker** — no error anywhere, the file list just never updates.

Firmware mitigation: keep `status` compact, and omit `sha256` from inventory entries once the listing grows. Deployment mitigation: confirm which config the running broker uses.

### 11.3 Commands are not retried by the server

`publishAudioCommand` is fire-and-forget: it returns a command id and the API responds `201`. If the device never acks, the transfer sits at `pending` forever until an operator hits **Retry** or **Dismiss**. There is no server-side timeout that gives up and reports failure. A firmware that dies mid-transfer without an `error` ack therefore looks like a hung UI. **Always emit a terminal ack**, including from an error path or a watchdog handler.

### 11.4 Retained state outlives the device

Because `status` and `inventory` are retained and the broker has `persistence true`, a device that is physically removed keeps reporting its last state to the server on every server restart. Decommissioning a device means publishing zero-length retained messages to both topics.

---

## 12. Acceptance checklist

Run from the server host. Watch everything:

```bash
mosquitto_sub -h 127.0.0.1 -t 'lightman/devices/#' -v
docker logs lightman-app -f | grep -E '\[MQTT\]|\[OTA\]'
```

| # | Check | Expected |
|---|---|---|
| 1 | Power on the device | Retained `status` appears at `lightman/devices/<ip>/status` within 15 s; device shows **Online** in the admin UI |
| 2 | `docker logs` after boot | `[MQTT] status <ip>: offline -> online (fw=… variant=… heap=… uptime=…)` |
| 3 | Retained `inventory` published | `[MQTT] inventory <ip>: N file(s)`; the file panel lists them with correct sizes |
| 4 | Admin → **Fetch** | `scan` arrives on `…/cmd`; a fresh retained inventory follows; **no** `cmd/result` |
| 5 | Admin → **Replace** on an existing file | `update_file` arrives; device fetches `/api/audio/blob/<uuid>`; `[OTA] …`-style pull visible in server logs; progress acks ≤ 1/s; `done`; inventory republished with the new size |
| 6 | Pull the network cable mid-transfer | Device recovers, emits `error` (or resumes via `Range`); the old file still plays |
| 7 | Corrupt the blob (edit the stored file server-side, then **Retry**) | Device acks `sha_mismatch`; **old file intact and still playing** |
| 8 | Fill the card, then replace a large file | Device acks `no_space` **before** downloading |
| 9 | Power-cut the device mid-write, then reboot | No `.part`/temp file left visible in the inventory; target path is the old complete file |
| 10 | Unplug the device (ungraceful) | LWT lands within keepalive×1.5; UI flips to Offline without waiting the full 2 minutes |
| 11 | Leave it unplugged > 2 min | `device_offline` alert raised at severity `high` |
| 12 | Admin → upload `monophone_btn-1.1.0.bin` to a `monophone` device | Device acks `variant_mismatch` **without downloading** |
| 13 | Admin → upload the correct variant | `downloading` → progress → `done` → reboot → status returns with the new `fw` |
| 14 | Flash a deliberately broken image | Rollback fires, device comes back on the **previous** `fw`, acks contain `rollback` |
| 15 | Queue an OTA while the device is powered off, then power on | Command drains from the persistent session and executes (verifies `clean_session=false`) |
| 16 | Change the device's IP without updating the DB | Confirms the failure mode is understood: commands stop arriving, status is dropped — this is expected, not a firmware bug |
| 17 | Trigger the handset / buttons during a transfer | Audio plays normally; transfer completes |

---

## 13. Not implemented / open questions

* **`delete_file` is unverified end-to-end.** Server and UI are in place; firmware support is unconfirmed. Confirm or implement.
* **Parent-directory creation on `update_file`** — currently assumed to be absent; the UI warns operators accordingly.
* **No per-command timeout server-side** (§11.3).
* **No `transferId` correlation on acks** (§11.1) — a server-side fix would remove the firmware restriction on acking `scan`/`delete_file`.
* **No playback telemetry.** Nothing in the current contract reports "track N played at time T". `esp32_audio` devices contribute nothing to the Analytics/engagement pipeline, unlike browser-based templates. If visitor engagement metrics are wanted for handsets, this needs a new topic and a server-side ingest path — worth deciding before the firmware API ossifies.
* **No volume/playback control from the admin UI.** No command exists for volume, play, stop, or "test this track from the desk". Likely the first feature request from operations; a `set_volume` / `play` action would slot into the existing `cmd` topic cleanly.
* **Security posture:** anonymous MQTT and IP-based HTTP authorisation are deliberate LAN-only choices. Any move to a routed or shared network requires broker credentials plus a real device token on the blob/firmware endpoints, and would change this contract.
