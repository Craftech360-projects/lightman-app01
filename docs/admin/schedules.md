---
title: Scheduling
description: Creating and managing cron-based schedules in LIGHTMAN — automate power control, content pushes, playlist assignment, and maintenance tasks.
---

# Scheduling

Schedules automate recurring device actions using cron expressions. They can control power, push content, assign playlists, trigger maintenance, or handle events.

## Schedule List Page

**Route:** `/schedules`

### Table Columns

| Column | Description | Responsive |
|--------|-------------|-----------|
| Name | Schedule name + action subtitle | Always |
| Type | Color-coded badge | Always |
| Target | Target type + count of target IDs | Hidden on mobile |
| Schedule | Human-readable cron description | Hidden on small screens |
| Next Run | Upcoming execution time | Hidden on extra-small |
| Enabled | Toggle switch (inline) | Always |
| Actions | Run Now + Delete buttons | Always |

### Schedule Types

| Type | Badge Color | Available Actions |
|------|-------------|------------------|
| Power | Amber (warning) | Power On, Power Off |
| Content | Blue (info) | Push Content |
| Playlist | Green (success) | Set Playlist |
| Maintenance | Gray (neutral) | Restart, Set Config |
| Event | Red (danger) | Power On, Push Content |

### Filtering

A type dropdown filters the schedule list. Footer shows "Showing X of Y schedule(s)" when filtered.

### Inline Actions

| Action | Description |
|--------|-------------|
| Toggle switch | Enable/disable via `POST /schedules/:id/enable` or `/disable` |
| Run | Execute immediately via `POST /schedules/:id/execute` |
| Delete | Opens confirmation dialog, then `DELETE /schedules/:id` |

### Cron to Human-Readable

The list page displays cron expressions as human-readable text:

| Cron Expression | Display |
|----------------|---------|
| `0 9 * * *` | Daily at 9:00 AM |
| `0 9 * * 1-5` | Weekdays at 9:00 AM |
| `0 10 * * 0,6` | Weekends at 10:00 AM |
| `0 9 * * 1` | Mondays at 9:00 AM |
| `0 9 1 * *` | Monthly on the 1st at 9:00 AM |

## Schedule Editor Page

**Route:** `/schedules/new` (create) or `/schedules/:id/edit` (edit)

The editor is a single-column form divided into sections.

### Basic Info Section

| Field | Type | Notes |
|-------|------|-------|
| Name | Text input | Required (e.g., "Morning Power On") |
| Type | Dropdown | Changing type resets the action to the first available |
| Action | Dropdown | Options change based on selected type |
| Enabled | Toggle switch | Default: enabled |

### Target Section

| Field | Type | Notes |
|-------|------|-------|
| Target Type | Dropdown | Device, Group, or Zone |
| Target Selection | Multi-select list | Checkbox list with "Select all", at least 1 required |

::: info Target Types
Targets can be individual devices, device groups, or zones. The multi-select list dynamically fetches the appropriate entity list based on the selected target type. Changing the target type clears the selection.
:::

### Schedule Section (Cron Builder)

The cron builder has two modes selectable via tabs:

#### Preset Mode

Five preset buttons for common patterns:

| Preset | Cron Expression |
|--------|----------------|
| Daily | `0 9 * * *` |
| Weekdays | `0 9 * * 1-5` |
| Weekends | `0 10 * * 0,6` |
| Weekly | `0 9 * * 1` |
| Monthly | `0 9 1 * *` |

The active preset is highlighted when it matches the current cron value.

#### Custom Mode

Fine-grained control with:

- **Hour** dropdown -- "Every hour" or specific hour (12 AM through 11 PM)
- **Minute** dropdown -- "Every minute" or 5-minute intervals (:00, :05, ... :55)
- **Day of Week** -- Toggle buttons for Mon-Sun (no selection = every day)
- **Day of Month** -- Dropdown: "Every day" or specific day (1-31)

#### Preview Panel

Shows both the human-readable description and the raw cron expression. An "Edit raw" toggle reveals a text input for direct cron expression editing.

### Payload Section (Conditional)

Displayed only for actions that require data: `push_content`, `set_config`, `set_playlist`.

A JSON textarea for providing action-specific parameters:

```json
{
  "content_id": "...",
  "transition": "fade"
}
```

::: warning JSON Validation
The payload is validated as JSON before saving. Invalid JSON will show an error toast and prevent submission.
:::

### Form Validation

Before submission, the editor validates:
- Name is not empty
- At least one target is selected
- Cron expression is not empty
- Payload (if present) is valid JSON

## API Endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/schedules?site_id=X` | List all schedules |
| POST | `/schedules` | Create a new schedule |
| GET | `/schedules/:id` | Get schedule details |
| PUT | `/schedules/:id` | Update schedule |
| DELETE | `/schedules/:id` | Delete schedule |
| POST | `/schedules/:id/enable` | Enable schedule |
| POST | `/schedules/:id/disable` | Disable schedule |
| POST | `/schedules/:id/execute` | Execute schedule immediately |

## Source Files

| File | Path |
|------|------|
| Schedule List Page | `admin/src/pages/ScheduleListPage.tsx` |
| Schedule Editor Page | `admin/src/pages/ScheduleEditorPage.tsx` |
