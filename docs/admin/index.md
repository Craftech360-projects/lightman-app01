---
title: Admin UI Overview
description: Architecture and technology stack of the LIGHTMAN Admin UI — a React 19 single-page application for managing museum display infrastructure.
---

# Admin UI Overview

The LIGHTMAN Admin UI is a single-page application that provides full management of sites, devices, content, exhibitions, schedules, and users within the LIGHTMAN museum display system.

## Technology Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Framework | React | 19 |
| Build Tool | Vite | latest |
| CSS | TailwindCSS | v4 |
| Routing | React Router | v6+ |
| State (Auth) | Zustand | latest |
| Data Fetching | TanStack React Query | latest |
| Icons | Lucide React | latest |

## Build Output

The production build produces a compact bundle served by the Express backend at the `/` root path:

- **JavaScript**: ~563 KB
- **CSS**: ~43 KB

::: tip Deployment Model
The Admin UI is built as static assets and served directly by the CMS Express server. There is no separate web server for the admin frontend. In production on a closed LAN, the Express server at port 3001 serves both the API and the admin SPA.
:::

## Application Structure

### Pages (23 total)

| Page | Route | Purpose |
|------|-------|---------|
| Dashboard | `/` | Site overview, device health grid, alerts, activity feed |
| Login | `/login` | JWT authentication |
| Change Password | `/change-password` | Forced password change flow |
| Device List | `/devices` | Filterable device table with bulk actions |
| Device Create | `/devices/new` | Register new devices |
| Device Detail | `/devices/:id` | Overview + Agent tabs, logs, alerts |
| App List | `/apps` | Display app configurations |
| App Editor | `/apps/:id` | Template-based app configuration |
| Content List | `/content` | Media library with grid/list views |
| Content Detail | `/content/:id` | File details, version history |
| Playlist List | `/playlists` | Playlist management |
| Playlist Editor | `/playlists/:id` | Drag-and-drop playlist builder |
| Exhibition List | `/exhibitions` | Time-bounded exhibition management |
| Exhibition Editor | `/exhibitions/:id` | Device-to-content assignment builder |
| Schedule List | `/schedules` | Cron-based automation rules |
| Schedule Editor | `/schedules/new` | Visual cron builder form |
| Floor Map | `/map` | Spatial device layout |
| Groups | `/groups` | Device grouping |
| Alerts | `/alerts` | Alert history with acknowledge actions |
| Logs | `/logs` | System-wide log viewer |
| Users | `/users` | User CRUD (super_admin only) |
| Settings | `/settings` | Site configuration |

### UI Components

Located in `admin/src/components/ui/`:

- **Badge** -- Color-coded status/type labels (variants: success, info, warning, danger, neutral)
- **Button** -- Primary/secondary/danger/ghost buttons with loading state
- **ConfirmDialog** -- Modal confirmation with danger/primary variants
- **EmptyState** -- Illustrated empty state with optional action button
- **Spinner** -- Loading indicator (sm/md/lg sizes)
- **Toast** -- Toast notification container (success/error/warning/info)

### Agent Components

Located in `admin/src/components/agent/`:

- **AgentTab** -- Full agent management panel with health gauges and quick actions
- **AgentCommandDialog** -- Grouped command picker with argument support
- **CommandResultPanel** -- WebSocket-driven command result display
- **HealthGauges** -- SVG arc gauges for CPU, memory, disk, and temperature
- **ScreenshotViewer** -- Remote screenshot capture with lightbox

### Stores (Zustand)

| Store | File | Purpose |
|-------|------|---------|
| `useAuthStore` | `stores/auth.ts` | JWT token, user object, login/logout, background refresh |
| `useSiteStore` | `stores/site.ts` | Active site selection, persisted to localStorage |
| `useToastStore` | `stores/toast.ts` | Toast notification queue |

### Data Fetching

React Query is configured with sensible defaults:

```ts
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000, // 30 seconds
    },
  },
});
```

All API calls go through a centralized `api` helper (`lib/api.ts`) that attaches the JWT `Authorization` header automatically.

## Authentication Flow

1. User submits credentials on `/login`
2. `useAuthStore.login()` calls `POST /api/auth/login`
3. On success: JWT token + user stored in Zustand and `sessionStorage`
4. WebSocket connection established via `adminWs.connect(token)`
5. Background JWT refresh runs every **14 minutes**
6. On 401 responses, automatic retry with refreshed token

::: warning Forced Password Change
If the server returns `must_change_password: true`, the `ProtectedRoute` wrapper redirects to `/change-password` before allowing access to any protected page.
:::

## Real-Time Updates

The admin UI maintains a WebSocket connection (`adminWs`) that receives:

- `device:status` -- Live device online/offline/error transitions
- `alert:created` -- New alert notifications
- `agent:health` -- Real-time agent health data push
- `command:result` -- Agent command execution results

These events trigger React Query cache updates or invalidations for instant UI updates without polling.
