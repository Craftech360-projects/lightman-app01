# WebGL / Unity App Integration Guide (for Claude)

**Read this whenever the user hands over a new Unity WebGL build to integrate
into LIGHTMAN.** It is a step-by-step runbook. The generic plumbing already
exists (template, hosting, admin editor framework, content endpoint) — per build
you normally only (a) drop in the build folder and (b) add one content-schema
entry. Do **not** re-architect; follow these steps.

---

## 0. Mental model (how content reaches the build)

```
Admin panel (edit media/text)
      │  saves to app.config.content = { key: value, ... }
      ▼
Server: GET /api/apps/:id/webgl-content  ->  { buildId, updatedAt, content }
      ▲
      │  build fetches this URL on startup (?cms= is forwarded to it)
Kiosk browser: /display/:slug
      → unity-webgl template renders <iframe src="/builds/<buildId>/index.html?cms=<endpoint>&deviceId=…">
      → the Unity build reads ?cms=, fetches the JSON, applies the media/text
```

Two hard truths to tell the user if relevant:

1. **Editing content only works if the build is written to fetch it.** A build
   with all assets baked into its `.data` file cannot have its media changed from
   the CMS. The build MUST contain the fetch code in §5.
2. **Build binaries never go in git** (GitHub rejects >100 MB; `.data` files are
   100–300 MB). They are gitignored and shipped to the server by `scp`. Only the
   small source changes (schema entry, etc.) go through git.

---

## 1. What to collect from the user (ask up front)

Before integrating, make sure you have:

- [ ] **The exported WebGL build** (folder with `index.html`, `Build/`, `TemplateData/`).
- [ ] **A `buildId`** — a short kebab-case name; becomes the folder name under `builds/`
      and the string typed in admin. e.g. `cat-garden`.
- [ ] **Is the build fetch-enabled?** Does it call the CMS to load media at runtime?
      - If YES → get the exact **content field list** (next bullet).
      - If NO / unknown → it can be hosted + assigned, but content editing won't do
        anything until the Unity dev adds the code in §5. Say so plainly.
- [ ] **The content field list** — for each editable item:
      `key` (exact string the build reads) · `label` (admin UI) · `type`
      (`image|video|audio|file|text|textarea|number|color|boolean`) · optional `help`.
- [ ] **Target resolution / aspect** of the build (for the responsive `index.html`).

If the field list isn't available yet, still do steps 2–4 with an empty schema so
the build can be hosted + assigned, and note the schema is pending.

---

## 2. Place the build

Copy the build into `builds/<buildId>/` (locally, for testing / staging):

```
builds/
  <buildId>/
    index.html
    Build/       (<name>.loader.js, .framework.js, .wasm, .data)
    TemplateData/
```

`builds/` is gitignored (except `builds/README.md`). Do not commit binaries.

---

## 3. Make `index.html` fill the kiosk screen

Unity's default template hard-codes a small fixed canvas. Apply this responsive
pattern to the build's `index.html`:

- Add a `<style>` block: full-viewport black `html,body`; center `#unity-container`;
  size `#unity-canvas` with `width:min(100vw, <aspectW/aspectH>*100vh)` /
  `height:min(100vh, <aspectH/aspectW>*100vw)`; hide `#unity-footer`.
- Set `config.matchWebGLToCanvasSize = false;` so the build renders at its native
  buffer and is scaled uniformly (prevents the corner-anchoring bug).
- Adjust the `min()` ratio to the build's real aspect (960×600 → `1.6`/`0.625`).

(For a real build you can instead export from Unity with a fullscreen template;
the tweak above is the reliable fallback.)

---

## 4. Add the content schema (enables media/text editing in admin)

Edit `admin/src/components/template-configs/webgl/buildSchemas.ts`. Add one entry
keyed by `buildId`. This is the **only** admin code change per build — the editor
(`WebglConfig.tsx`) renders it automatically. Example:

```ts
'cat-garden': {
  buildId: 'cat-garden',
  title: 'Cat Garden',
  description: 'Interactive garden scene.',
  groups: [
    {
      title: 'Visuals',
      fields: [
        { key: 'background', label: 'Background Image', type: 'image', help: '1920×1080' },
        { key: 'introVideo', label: 'Intro Video',      type: 'video' },
        { key: 'accentColor', label: 'Accent Colour',    type: 'color' },
      ],
    },
    {
      title: 'Copy',
      fields: [
        { key: 'title',       label: 'Title',           type: 'text' },
        { key: 'subtitle',    label: 'Subtitle',        type: 'textarea' },
        { key: 'idleSeconds', label: 'Idle Reset (s)',  type: 'number' },
        { key: 'soundOn',     label: 'Sound Enabled',   type: 'boolean' },
      ],
    },
  ],
},
```

Rules:
- `key` MUST match exactly what the Unity build reads from the JSON.
- `image/video/audio/file` render a content-library picker (store a URL).
- `text/textarea/number/color/boolean` render plain inputs (store the raw value).
- Values are saved under `app.config.content[key]` and served verbatim by the
  content endpoint.

Then run `cd admin && npx tsc --noEmit` to confirm it compiles.

> The generic framework (template registration, defaults, app-list metadata,
> config panel wiring) is already done for `unity-webgl`. A new build does NOT
> need those touched — only this schema entry.

---

## 5. Unity side — the content fetch contract (give this to the Unity dev)

For "edit media in admin" to actually change the build, the build must fetch and
apply content on startup. Contract:

- The page URL contains `?cms=<endpoint>` (LIGHTMAN forwards it automatically).
- Read it in Unity via `Application.absoluteURL` (includes the query string).
- `GET` that URL → JSON `{ "buildId": "...", "updatedAt": "...", "content": { ... } }`.
- Read each value by the agreed `key`. Media values are absolute URLs — download
  them (textures/video/audio) and apply.

Minimal C# sketch (uses Newtonsoft `com.unity.nuget.newtonsoft-json` for the dict):

```csharp
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Networking;
using Newtonsoft.Json.Linq;

public class CmsContent : MonoBehaviour {
    public SpriteRenderer background;   // wire up in the scene
    void Start() => StartCoroutine(Load());

    IEnumerator Load() {
        string cms = GetQueryParam(Application.absoluteURL, "cms");
        if (string.IsNullOrEmpty(cms)) yield break;

        using var req = UnityWebRequest.Get(cms);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success) yield break;

        var content = JObject.Parse(req.downloadHandler.text)["content"] as JObject;
        if (content == null) yield break;

        // text field:
        string title = (string)content["title"];
        // image field:
        string bgUrl = (string)content["background"];
        if (!string.IsNullOrEmpty(bgUrl)) yield return LoadSprite(bgUrl, background);
    }

    IEnumerator LoadSprite(string url, SpriteRenderer target) {
        using var req = UnityWebRequestTexture.GetTexture(url);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success) yield break;
        var tex = DownloadHandlerTexture.GetContent(req);
        target.sprite = Sprite.Create(tex, new Rect(0,0,tex.width,tex.height), new Vector2(.5f,.5f));
    }

    static string GetQueryParam(string url, string key) {
        int q = url.IndexOf('?'); if (q < 0) return null;
        foreach (var pair in url.Substring(q+1).Split('&')) {
            var kv = pair.Split('='); 
            if (kv.Length == 2 && UnityWebRequest.UnEscapeURL(kv[0]) == key)
                return UnityWebRequest.UnEscapeURL(kv[1]);
        }
        return null;
    }
}
```

To refresh on content change, LIGHTMAN reloads the whole build (see §8), so
fetching once in `Start()` is enough.

---

## 6. Deploy

**Code changes (schema entry, index.html of a build kept in-repo, etc.)** → git:
```bash
git add -A && git commit -m "webgl: add <buildId> content schema"
git push origin <branch>
# on server:
sshpass -p '12345Six' ssh wipro@100.124.40.69 \
  'cd ~/lightman-app01 && git pull && docker build -t lightman-app . && \
   docker stop lightman-app && docker rm lightman-app'
# then re-run the docker run command from CLAUDE.md
```
A Docker rebuild is only needed when **admin/server/display source** changed
(a schema entry does). Adding the volume mount is one-time (see below).

**The build folder itself (binaries)** → scp, NOT git:
```bash
sshpass -p '12345Six' scp -r builds/<buildId> \
  wipro@100.124.40.69:~/lightman-app01/builds/
```
This is served immediately (the `builds/` dir is a Docker volume mount). No rebuild.

**One-time server setup:** the `docker run` command must include the builds mount:
```
-v /home/wipro/lightman-app01/builds:/app/builds
```
If it isn't there yet, add it and recreate the container once. `BUILDS_PATH` env
var overrides the location if needed.

---

## 7. Create & assign the app in admin

1. Admin → **Apps → New → WebGL App** (`unity-webgl` template).
2. Set **Build ID** = `<buildId>` (registered builds autocomplete; any string works).
3. Edit the content fields (media/text) if a schema exists.
4. Save, then **assign the app to a device** like any other app.

Assigning works for any build, with or without a schema.

---

## 8. Verify

- **Hosting:** `GET http://<server>:3401/builds/<buildId>/index.html` → 200; the
  `.wasm` serves as `application/wasm`; `.data` supports range (206). Missing file
  → 404 (not the admin SPA).
- **Content feed:** `GET http://<server>:3401/api/apps/<appId>/webgl-content` →
  `{ buildId, updatedAt, content }` with your edited values.
- **On device:** load `/display/<slug>`; confirm the build boots and (if
  fetch-enabled) shows the CMS content. Editing content in admin + saving reloads
  the build (the existing `config-updated` path remounts the template → iframe
  reloads → build re-fetches).
- Local screenshot check: headless Chrome can confirm layout (WebGL may not render
  under SwiftShader, but canvas geometry is verifiable via CDP).

---

## 9. Files involved (reference — usually untouched per build)

| File | Role | Edit per build? |
|------|------|-----------------|
| `builds/<buildId>/` | the hosted build | add (scp) |
| `admin/src/components/template-configs/webgl/buildSchemas.ts` | per-build content schema | **yes** (one entry) |
| `admin/src/components/template-configs/WebglConfig.tsx` | schema-driven editor | no |
| `server/src/routes/apps.ts` → `GET /:id/webgl-content` | content feed | no |
| `display/src/templates/unity-webgl/UnityWebglTemplate.tsx` | iframe loader + `?cms=` | no |
| `server/src/app.ts` → `/builds` static mount | serves build files | no |
| `server/src/routes/apps.ts` `TEMPLATE_TYPES`, admin `CONFIG_PANELS` / `TEMPLATE_DEFAULTS` / `TEMPLATE_GROUPS` / app-list meta | `unity-webgl` registration | no (already done) |

---

## 10. Gotchas

- **Never commit build binaries.** Confirm `.gitignore` still ignores `builds/*`.
- **HTML is served `no-cache`; `Build/` assets cache 7 days.** If you re-export a
  build under the same `buildId`, the big cached `.data`/`.wasm` may be stale in a
  browser — bump the `buildId` (e.g. `cat-garden-v2`) or hard-reload.
- **`key` mismatch = silent no-op.** If admin edits don't show in the build, the
  schema `key` and the C# key disagree.
- **Same-origin** — build, content endpoint, and media are all served from the
  LIGHTMAN server, so there are no CORS issues.
