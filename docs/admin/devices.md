---
title: Device Management
description: Managing display devices in LIGHTMAN — device list with filters, bulk actions, device detail with Overview and Agent tabs, health monitoring, and remote commands.
---

# Device Management

The device management section covers the full lifecycle of physical display devices: registration, monitoring, app assignment, power control, agent management, and log viewing.

## Device List Page

**Route:** `/devices`

### Table Columns

| Column | Description | Responsive |
|--------|-------------|-----------|
| Checkbox | Row selection for bulk actions | Always |
| Status | Color-coded badge (Online / Error / Offline) | Always |
| Name | Device display name | Always |
| App | Assigned app name or `--` | Hidden on mobile |
| Type | Device type (kiosk, projector, etc.) | Always |
| Agent | Connected status + version or `--` | Hidden on mobile |
| Zone | Floor/zone assignment | Hidden on small screens |
| Last Seen | Relative timestamp | Hidden on small screens |

### Filtering

Three filter controls are available above the table:

- **Search** -- Text search on device display name
- **Status** -- Dropdown: Online, Offline, Error
- **Type** -- Dynamic dropdown populated from device types in the current dataset

A "Clear" button appears when any filter is active.

### Bulk Actions

When one or more devices are selected via checkboxes, the following action buttons appear:

**Power Actions:**
- Power On
- Power Off
- Restart

**Agent Actions** (separated by a divider):
- Reboot -- Sends `system:reboot` to connected agents (with confirmation dialog)
- Browser -- Sends `kiosk:restart` to restart the display browser
- Screenshot -- Captures screenshots from selected agents

::: warning Agent Actions
Agent bulk actions only target devices with `agent_connected = true`. If no selected devices have agents connected, a warning toast is shown.
:::

### Real-Time Updates

Device status changes arrive via the `device:status` WebSocket event and update the table immediately through React Query cache mutations -- no polling required.

## Device Detail Page

**Route:** `/devices/:id`

The detail page has a breadcrumb navigation (`Devices > Device Name`) and two tabs: **Overview** and **Agent**.

### Display URL Banner

If the device has a slug, a blue banner shows the display URL (`/display/{slug}`) with a **Copy URL** button for clipboard access.

### Pairing Code Banner

For unpaired devices (status not online), an amber banner displays the pairing code in large monospace type with a **Confirm Pairing** button.

### Overview Tab

#### Device Info Section

Editable fields:
- **Name** -- Inline editable with a Save button

Read-only fields displayed in a 4-column grid:
- Type, Slug, MAC Address, IP Address, Hostname

#### App Assignment Section

A dropdown selector lists all active apps for the site. Changing the selection shows a **Save Assignment** button. A link to "Edit app configuration" navigates to the app editor.

#### Device Logs Section

A paginated log table with:

| Column | Description |
|--------|-------------|
| Level | Badge: error (red), warn (amber), info (blue), debug (gray) |
| Message | Log message text |
| Timestamp | Formatted datetime |

**Controls:**
- Level filter dropdown (All / Error / Warning / Info / Debug)
- Auto-refresh toggle (5-second interval when enabled, shows "Live" indicator)
- Pagination (25 logs per page, Prev/Next buttons)

#### Alerts Section

Lists all alerts for this device with severity badges, messages, timestamps, and acknowledgement status.

#### Sidebar

The right sidebar contains:

| Card | Content |
|------|---------|
| Status | Online/Offline badge, last seen, connection state, created date |
| Actions | Power On, Power Off, Restart App, Wake Device (Wake-on-LAN) |
| Agent | Connection status, version, link to Agent tab |
| Metadata | Device ID, Site ID, Floor/Zone (all in monospace) |

### Agent Tab

The Agent tab provides remote management via the LIGHTMAN agent installed on the device.

#### Agent Status Bar

Displays connection status (Connected/Disconnected) and agent version, with a **Send Command** button that opens the full command dialog.

#### System Health (HealthGauges)

Four SVG arc gauges showing real-time metrics:

| Gauge | Metric | Source |
|-------|--------|--------|
| CPU | CPU usage percentage | `systeminformation` |
| Memory | RAM usage percentage | `systeminformation` |
| Disk | Disk usage percentage | `systeminformation` |
| Temperature | CPU temperature | `systeminformation` |

::: info Real-Time Health
Health data is delivered via both React Query polling and WebSocket push (`agent:health` event). The `useAgentHealth` hook combines both sources for instant updates.
:::

#### Quick Actions

Four buttons in a 2x4 grid:

| Action | Command | Variant |
|--------|---------|---------|
| Restart Browser | `kiosk:restart` | Default |
| Restart Agent | `restart-agent` | Default |
| Reboot | `system:reboot` | Danger (with confirmation) |
| Shutdown | `system:shutdown` | Danger (with confirmation) |

All quick actions are disabled when the agent is disconnected.

#### Screenshot Viewer

Allows capturing and viewing remote screenshots from the device's display. Includes a lightbox for full-size viewing.

#### Agent Command Dialog

A modal dialog (`AgentCommandDialog`) with:
- Grouped command picker (power, display, kiosk, system, network, maintenance, update categories)
- Argument inputs for commands that require parameters
- Command result display via WebSocket (`CommandResultPanel`)

## Source Files

| File | Path |
|------|------|
| Device List Page | `admin/src/pages/DeviceListPage.tsx` |
| Device Detail Page | `admin/src/pages/DeviceDetailPage.tsx` |
| Device Create Page | `admin/src/pages/DeviceCreatePage.tsx` |
| Agent Tab | `admin/src/components/agent/AgentTab.tsx` |
| Health Gauges | `admin/src/components/agent/HealthGauges.tsx` |
| Screenshot Viewer | `admin/src/components/agent/ScreenshotViewer.tsx` |
| Agent Command Dialog | `admin/src/components/agent/AgentCommandDialog.tsx` |
| Command Result Panel | `admin/src/components/agent/CommandResultPanel.tsx` |
| Agent Health Hook | `admin/src/hooks/useAgentHealth.ts` |
| Agent API | `admin/src/lib/agentApi.ts` |
