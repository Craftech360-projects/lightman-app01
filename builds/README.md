# Unity / WebGL Builds (CMS-hosted shells)

This folder holds WebGL builds that the CMS serves to kiosk displays via the
`unity-webgl` display template. **The build binaries are NOT committed to git**
(`.gitignore` ignores everything here except this README) — they live on the
server disk and are placed there by `scp`.

See `../WEBGL-INTEGRATION.md` for the full per-build integration runbook.

## Layout

One folder per build. The folder name is the `buildId`:

```
builds/
  <buildId>/
    index.html            <- Unity WebGL entry (loader bootstraps here)
    Build/
      <name>.loader.js
      <name>.framework.js
      <name>.wasm
      <name>.data
    TemplateData/
```

Served at: `http://<server>:3401/builds/<buildId>/index.html`
e.g. `http://192.168.10.100:3401/builds/mygame/index.html`

## Adding a build

1. Drop the exported WebGL build under `builds/<buildId>/` (keep Unity's
   `index.html` + `Build/` + `TemplateData/` structure).
2. If it should fill the kiosk screen, make the build's `index.html` canvas
   responsive (see WEBGL-INTEGRATION.md §3 for the exact CSS override).
3. On the server, this folder is mounted into the Docker container. Add a volume
   mount to the `docker run` command (mirrors the `agent/` mount):

   ```
   -v /home/wipro/lightman-app01/builds:/app/builds
   ```

   Or point elsewhere with the `BUILDS_PATH` env var.

## Assigning a build to a device

In the admin panel, create an app of type **WebGL App** (`unity-webgl` template),
set the Build ID, edit its content, and assign the app to a device — exactly like
any other app. Config shape stored on the app:

```json
{
  "buildId": "mygame",
  "backgroundColor": "#000000",
  "content": { "background": "https://.../img.png", "title": "Hello" }
}
```

- `buildId` — folder name under `builds/` (required)
- `content` — server-editable media/text values, keyed as agreed with the build
- `buildBaseUrl` / `entryFile` — optional overrides (default `/builds`, `index.html`)
- `contentUrl` — optional override for the content feed; defaults to this app's
  `/api/apps/:id/webgl-content`

## Editable content (server-bound, per build)

Content is edited in the admin panel and served to the running build so changes
propagate without rebuilding. Two moving parts:

1. **Schema** — each build declares its editable fields in
   `admin/src/components/template-configs/webgl/buildSchemas.ts`, keyed by
   `buildId`. The admin editor renders a tailored form (media pickers + text /
   number / colour / boolean). Adding a build = adding one declarative entry;
   no other admin code changes.
2. **Feed** — the server exposes `GET /api/apps/:id/webgl-content` →
   `{ buildId, updatedAt, content }`. The display forwards this URL to the build
   as `?cms=<url>`; the build fetches it on startup (C# `UnityWebRequest`) and
   reads values by the agreed keys.

Saving content in admin reloads the build on the device (via the existing
`config-updated` path), so it re-fetches fresh content. Only builds written to
fetch (see WEBGL-INTEGRATION.md §5) can consume the content feed.

## Local dev

Serve the build from the API server (port 3401) and load the display at
`http://localhost:3403/display/<slug>` with the device assigned the
`unity-webgl` app. You can also open a build standalone for a quick check:
`http://localhost:3401/builds/<buildId>/index.html`.
