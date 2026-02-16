---
title: Exhibition Management
description: Creating and managing time-bounded exhibitions in LIGHTMAN — assigning content and playlists to devices for scheduled museum shows.
---

# Exhibition Management

Exhibitions are time-bounded events that define what content plays on which devices during a specific date range. They are the primary mechanism for orchestrating museum show content.

## Exhibition List Page

**Route:** `/exhibitions`

### Exhibition Status

Each exhibition has a computed status based on its date range and active flag:

| Status | Condition | Badge |
|--------|-----------|-------|
| Active | `is_active = true` AND current date is within start/end range | Green (success) |
| Upcoming | `is_active = true` AND current date is before start date | Blue (info) |
| Expired | `is_active = true` AND current date is past end date | Gray (neutral) |
| Inactive | `is_active = false` (regardless of dates) | Amber (warning) |

### Table Columns

| Column | Description | Responsive |
|--------|-------------|-----------|
| Name | Exhibition name + optional description | Always |
| Date Range | Formatted as "MMM DD, YYYY - MMM DD, YYYY" | Hidden on mobile |
| Status | Computed status badge | Always |
| Assignments | Count of device assignments | Hidden on mobile |

### Create Exhibition Dialog

Clicking **Create Exhibition** opens a modal with:

| Field | Type | Default |
|-------|------|---------|
| Name | Text input (required) | Empty |
| Description | Textarea (optional) | Empty |
| Start Date | Date picker | Today |
| End Date | Date picker | Today + 7 days |

## Exhibition Editor Page

**Route:** `/exhibitions/:id`

The editor uses a two-column layout: settings panel on the left, assignment builder on the right.

### Settings Panel (Left Column)

Editable fields:
- **Name** -- Exhibition name
- **Description** -- Optional description textarea
- **Start Date** -- Date picker
- **End Date** -- Date picker
- **Save Settings** button

### Activate / Deactivate

The header displays the current status badge alongside action buttons:
- **Activate** -- Sets `is_active = true` (shown when inactive)
- **Deactivate** -- Sets `is_active = false` (shown when active)

### Device Assignment Builder (Right Column)

The assignment builder is a two-panel layout:

#### Available Devices Panel

Displays all site devices that are **not yet assigned** to this exhibition:

- Checkbox selection for each device
- Status dot (online/offline/error)
- Device name and type
- Search filter on device name
- Type filter dropdown
- Device count display
- **Assign** button (shows selection count)

#### Assigned Devices Panel

Lists all devices currently assigned to the exhibition. Each assignment row contains:

| Element | Description |
|---------|-------------|
| Status dot | Device online/offline/error indicator |
| Device name | Name and type |
| Content selector | Dropdown with content items and playlists (grouped via `<optgroup>`) |
| Remove button | Trash icon to remove the assignment |

::: tip Content vs Playlist
The content selector dropdown groups options under "Content" and "Playlists" headers using HTML optgroup elements. Each device can be assigned either a single content item or a single playlist.
:::

### Assignment Workflow

1. Select devices from the "Available Devices" panel using checkboxes
2. Click **Assign** to create assignments (initially with no content)
3. Use the dropdown on each assigned device to select content or a playlist
4. Content changes are saved immediately via `PUT /exhibitions/:id/assignments/:assignmentId`
5. Remove assignments with the trash icon

## API Endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/exhibitions?site_id=X` | List all exhibitions for a site |
| POST | `/exhibitions` | Create a new exhibition |
| GET | `/exhibitions/:id` | Get exhibition with embedded assignments |
| PUT | `/exhibitions/:id` | Update exhibition settings |
| POST | `/exhibitions/:id/activate` | Activate exhibition |
| POST | `/exhibitions/:id/deactivate` | Deactivate exhibition |
| POST | `/exhibitions/:id/assignments` | Add device assignment |
| PUT | `/exhibitions/:id/assignments/:aid` | Update assignment content |
| DELETE | `/exhibitions/:id/assignments/:aid` | Remove assignment |

## Source Files

| File | Path |
|------|------|
| Exhibition List Page | `admin/src/pages/ExhibitionListPage.tsx` |
| Exhibition Editor Page | `admin/src/pages/ExhibitionEditorPage.tsx` |
