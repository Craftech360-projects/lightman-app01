---
title: Content Management
description: Uploading, browsing, and managing media content in the LIGHTMAN Admin UI — images, videos, and documents with versioning and device assignment.
---

# Content Management

The content management section handles the media library used across all display apps, playlists, and exhibitions. Content items are scoped to the active site.

**Route:** `/content`

## Content Types

| Type | MIME Prefixes | Badge Color |
|------|---------------|-------------|
| Image | `image/*` | Green (success) |
| Video | `video/*` | Blue (info) |
| Document | Everything else (PDF, DOC, etc.) | Gray (neutral) |

## Content List Page

### View Modes

A toggle in the filter bar switches between two layouts:

- **Grid View** -- Responsive card grid (2-5 columns depending on screen width) showing thumbnails, type badges, version number, and file size
- **List View** -- Data table with columns: Name, Type, Version, Size, Created By, Date

::: tip Grid Thumbnails
Image content shows actual image thumbnails. Video content shows a film icon. Documents show a file icon. Video cards include a hover-visible "Display on device" button.
:::

### Filtering

| Control | Type | Options |
|---------|------|---------|
| Search | Text input | Searches content names |
| Type | Dropdown | All types / Video / Image / Document |

### Upload Dialog

Clicking the **Upload** button opens a modal dialog with:

1. **Drag-and-drop zone** -- Files can be dragged onto the zone or selected via a file browser
   - Accepted formats: `video/*`, `image/*`, `.pdf`, `.doc`, `.docx`
2. **Name field** -- Auto-populated from the filename (without extension)
3. **Description field** -- Optional text description
4. **Progress bar** -- Real-time upload progress using `XMLHttpRequest` with progress events

::: info Upload Mechanism
The upload uses `XMLHttpRequest` (not `fetch`) to support upload progress tracking. The file is sent as `multipart/form-data` to `POST /api/content` with the JWT token in the Authorization header.
:::

The upload payload includes:
- `file` -- The binary file
- `name` -- Display name
- `description` -- Optional description
- `site_id` -- Active site identifier

### Display on Device

Video content items have a "Display on device" action (monitor icon) that opens the **AssignToDeviceDialog**. This allows pushing a video directly to a specific device for immediate playback.

### Content Detail Page

**Route:** `/content/:id`

Clicking any content item in the list navigates to the detail page, which provides:

- Full file preview
- Metadata (type, size, MIME type, creation date)
- Version history with version numbers
- Created by information
- Description editing

## Version Management

Each content item tracks a `current_version` number. When content is re-uploaded or updated, the version increments. The version number is displayed in both grid and list views as `v{number}`.

## Data Flow

```
Upload → POST /api/content (multipart/form-data)
         ↓
List   → GET /api/content?site_id=X&type=Y&search=Z
         ↓
Detail → GET /api/content/:id
```

All content queries use React Query with the active site ID in the query key, ensuring data is refetched when the site changes.

## Source Files

| File | Path |
|------|------|
| Content List Page | `admin/src/pages/ContentListPage.tsx` |
| Content Detail Page | `admin/src/pages/ContentDetailPage.tsx` |
| Assign to Device Dialog | `admin/src/components/AssignToDeviceDialog.tsx` |
