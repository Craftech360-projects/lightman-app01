Step-by-Step for Every Installation
Step 1 — Upload Content (Admin → Server)

Operator opens Admin panel → Content page
Uploads audio files, videos, images, PDFs to server storage
Server stores files in /storage/{siteId}/..., creates content + content_versions DB records
For bulk: drag-drop 50 audio files at once, server auto-names from filename
Step 2 — Create Playlists if needed (Admin → Server)

For slideshow/carousel/media-browser templates
Operator selects content items, orders them, sets per-item duration
Server creates playlists + playlist_items records
Step 3 — Create the App (Admin → Server)

Operator goes to Apps → New App
Selects template type (e.g., monophone-audio)
Fills config form (audio URL, controller ID, mode, delay, etc.)
Server stores in apps table with JSONB config
Step 4 — Create/Register the Device (Admin → Server)

Operator goes to Devices → New Device
Enters: display name, slug (e.g., d-av03-people-garden), MAC address, type, floor, position
Server creates devices record with auto-generated API key
Step 5 — Assign App to Device (Admin → Server → Display)

Operator on Device detail → assigns the app
Server updates devices.app_id → sends config:updated via WebSocket to display
Display receives new config, TemplateRouter loads the correct template with config
Step 6 — Setup Physical Machine (Agent)

Run PowerShell script on Windows kiosk: setup-device-local.ps1 -ServerUrl "http://server:3401" -DeviceSlug "d-av03-people-garden"
Agent installs, connects to server via WebSocket, launches Chrome in kiosk mode pointing to /display/d-av03-people-garden
Display app provisions itself (fetches device config from server using slug → gets API key → stores locally)
Step 7 — It's Live

Display renders the template with the config
MQTT hardware events (monophone pickup, button press) trigger template behavior
Agent reports health, handles power schedule, restarts on crash
Admin sees device online, heartbeat, screenshots