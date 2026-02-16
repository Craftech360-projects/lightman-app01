---
title: Dashboard
description: The LIGHTMAN Admin dashboard — site overview statistics, device health grid, active alerts, recent activity feed, and onboarding checklist.
---

# Dashboard

The Dashboard is the default landing page (`/` route) after login. It provides a real-time overview of the active site's infrastructure, content, and operational status.

## Prerequisites

A site must be selected from the header site picker. If no site is active, the dashboard displays a prompt to select one.

## Sections

### 1. Getting Started Checklist

First-time users see an onboarding checklist that tracks setup progress:

| Step | Completion Condition |
|------|---------------------|
| Site created | Active site ID exists |
| Content uploaded | At least 1 content item |
| Apps configured | At least 1 app |
| Devices registered | At least 1 device |
| Apps assigned to devices | At least 1 device has an `app_id` |

A progress bar shows completion percentage. The checklist can be dismissed (persisted to `localStorage` via `lightman_onboarding_dismissed`).

### 2. Status Overview Cards

Four summary cards displayed in a 2x2 (mobile) or 4-column (desktop) grid:

| Card | Metric | Subtitle |
|------|--------|----------|
| Total Devices | Device count | Online / Offline breakdown |
| Active Content | Content item count | "content items" |
| Running Schedules | Enabled schedule count | Of total schedules |
| Open Alerts | Unacknowledged alert count | High + Medium severity breakdown |

::: tip Alert Severity Coloring
The Open Alerts subtitle turns **red** when high-severity alerts exist, **amber** for medium-only, and stays neutral when all clear.
:::

### 3. Device Health Grid

A visual grid of device cards showing real-time status. Each card displays:

- Status dot (green = online, red = error, gray = offline)
- Device display name
- Device type

**Filtering** is available by:
- Zone (floor)
- Device type
- Status (online / offline / error)

Clicking a device card navigates to `/devices/:id`.

### 4. Device Status Summary Panel

A compact sidebar panel showing aggregated counts:

- Online devices
- Error devices
- Offline devices

### 5. Active Alerts Panel

Displays the 10 most recent unacknowledged alerts with:

- Severity badge (critical, high, medium, low)
- Alert message (truncated)
- Relative timestamp (e.g., "5m ago")
- **Ack** button to acknowledge individual alerts

The "View all" link navigates to `/alerts`.

### 6. Recent Activity Feed

An audit log showing the last 20 actions across the site:

- User avatar (initials)
- Action description (e.g., "created content")
- Entity type
- Relative timestamp

Auto-refreshes every **60 seconds**. Manual refresh via the rotate icon.

## Real-Time Updates

The dashboard listens for two WebSocket events:

| Event | Effect |
|-------|--------|
| `device:status` | Updates device status in the health grid immediately via React Query cache mutation |
| `alert:created` | Invalidates alert queries to refetch latest data |

::: info Data Queries
The dashboard issues 7 parallel React Query requests on mount: devices, content, schedules, alerts (unacknowledged), alert summary, apps, and audit logs. All are scoped to the active site.
:::

## Source Files

| File | Path |
|------|------|
| Dashboard Page | `admin/src/pages/DashboardPage.tsx` |
| Auth Store | `admin/src/stores/auth.ts` |
| Site Store | `admin/src/stores/site.ts` |
| WebSocket Client | `admin/src/lib/ws.ts` |
