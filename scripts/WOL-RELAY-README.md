# Wake-on-LAN Host Relay (Windows / Docker Desktop)

## The problem
On the production Linux server the `lightman-app` container runs in **host**
network mode, so its WoL magic-packet broadcasts hit the physical LAN directly.

On **Docker Desktop for Windows** we run the container in **bridge** mode so the
admin UI / API on port 3401 is reachable from the Windows host
(see `docker-compose.override.yml`). The downside: the container's broadcasts
stay inside the docker network and never reach the LAN, so Wake-on-LAN does
nothing — scheduled power-on and the "Wake" button silently fail to wake kiosks.

## The fix
`wol-relay.ps1` runs **on the Windows host** (which is on the LAN). It tails the
container logs and, every time the server logs

```
[WOL] Target MAC: <mac>
```

(emitted by `server/src/services/wol.ts` before it sends), it re-broadcasts the
magic packet bound to each physical LAN interface — guaranteeing the wired path
to the kiosk is covered. No server code change is required.

## Install (auto-start at login)
1. Open the Startup folder: press `Win+R`, type `shell:startup`, Enter.
2. Copy **both** `wol-relay-launch.vbs` and `wol-relay.ps1` into that folder
   (the `.vbs` looks for the `.ps1` next to itself), **or** drop a shortcut to
   `wol-relay-launch.vbs` there while keeping both files in `scripts\`.
3. Double-click the `.vbs` once to start it now (no window appears — it runs
   hidden).

## Run manually (for testing)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\wol-relay.ps1
```

## Verify
- Log file: `C:\ProgramData\Lightman-WolRelay\relay.log` — should show the
  detected LAN interfaces on start, and a `Relayed WoL for <mac>` line each time
  a wake is triggered.
- Trigger a wake from the admin UI (device "Wake" / power-on) and confirm a new
  `Relayed WoL` line appears and the kiosk powers on.

## Notes
- Ports: sends to UDP 9 and 7 (covers both common WoL ports).
- Requires the `docker` CLI on PATH (Docker Desktop provides it).
- If you rename the container, pass `-Container <name>`.
- The kiosk BIOS/NIC must have Wake-on-LAN enabled and the machine must be in a
  WoL-capable sleep/shutdown state for any of this to wake it.
