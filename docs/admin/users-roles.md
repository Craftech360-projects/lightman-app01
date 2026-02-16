---
title: Users & Roles
description: User management and role-based access control in LIGHTMAN — four roles with a permissions matrix, user CRUD, site access assignment, and account controls.
---

# Users & Roles

User management is restricted to **Super Admin** users. The Users page provides CRUD operations, role assignment, site access control, and account status management.

**Route:** `/users`

::: warning Access Control
Non-super-admin users who navigate to `/users` will see an "Access Denied" empty state with a shield icon. The page checks `currentUser.role === 'super_admin'` before rendering.
:::

## Roles

LIGHTMAN defines four roles with descending privilege levels:

| Role | Label | Badge Color | Description |
|------|-------|-------------|-------------|
| `super_admin` | Super Admin | Red (danger) | Full system access, user management |
| `site_admin` | Site Admin | Amber (warning) | Full access within assigned sites |
| `content_manager` | Content Manager | Blue (info) | Content upload, scheduling, monitoring |
| `operator` | Operator | Gray (neutral) | View-only, can acknowledge alerts |

### Permissions Matrix

| Permission | Super Admin | Site Admin | Content Manager | Operator |
|-----------|:-----------:|:----------:|:---------------:|:--------:|
| Manage users | Yes | -- | -- | -- |
| Manage sites | Yes | -- | -- | -- |
| Manage devices | Yes | Yes | -- | -- |
| Power control | Yes | Yes | -- | -- |
| Agent commands | Yes | Yes | -- | -- |
| Upload content | Yes | Yes | Yes | -- |
| Manage exhibitions | Yes | Yes | Yes | -- |
| Manage schedules | Yes | Yes | Yes | -- |
| Manage playlists | Yes | Yes | Yes | -- |
| View dashboard | Yes | Yes | Yes | Yes |
| View alerts | Yes | Yes | Yes | Yes |
| Acknowledge alerts | Yes | Yes | Yes | Yes |
| View logs | Yes | Yes | Yes | Yes |

### Site Scoping

- **Super Admin** has access to **all sites** (displayed as "All sites" in italic in the table)
- All other roles are scoped to their assigned sites via the `site_ids` array
- The site assignment field is hidden in the user form when `super_admin` is selected

## User List

### Table Columns

| Column | Description | Responsive |
|--------|-------------|-----------|
| Name | Avatar initials + full name | Always |
| Email | User email address | Always |
| Role | Color-coded role badge | Always |
| Sites | Comma-separated site names (or "All sites" for super_admin) | Hidden on small screens |
| Status | Active (green dot) / Inactive (gray dot) | Always |
| Actions | Edit, Toggle Active, Delete buttons | Always |

### Filtering

| Control | Type | Options |
|---------|------|---------|
| Search | Text input | Searches by name and email |
| Role | Dropdown | Super Admin, Site Admin, Content Manager, Operator |
| Status | Dropdown | Active, Inactive |

## User Create / Edit Dialog

The same modal dialog handles both creation and editing (distinguished by the presence of `editUser`).

### Form Fields

| Field | Required | Notes |
|-------|----------|-------|
| Name | Yes | Full name |
| Email | Yes | Validated against email regex pattern |
| Password | Yes (create) / No (edit) | Minimum 8 characters. On edit, blank = keep existing |
| Role | Yes | Dropdown of all 4 roles with description text |
| Sites | Conditional | Checkbox list of all sites. Hidden for super_admin role |

::: tip Role Descriptions
Below the role selector, a brief description updates dynamically:
- Super Admin: "Full system access, user management"
- Site Admin: "Full access within assigned sites"
- Content Manager: "Content upload, scheduling, monitoring"
- Operator: "View-only, can acknowledge alerts"
:::

### Validation Rules

| Field | Rule |
|-------|------|
| Name | Required, non-empty |
| Email | Required, valid email format (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`) |
| Password (create) | Required |
| Password (any) | Minimum 8 characters if provided |

Validation errors appear as red text below each field, and the field border turns red.

## Account Actions

### Activate / Deactivate

- **Activate** -- Immediately enables the account (no confirmation)
- **Deactivate** -- Opens a confirmation dialog: "Are you sure you want to deactivate {name}? They will no longer be able to log in."

### Delete User

Opens a danger confirmation dialog: "Are you sure you want to delete {name}? This cannot be undone."

### Force Password Change

The server supports a `must_change_password` flag on user accounts. When set:

1. The user can log in normally
2. The `ProtectedRoute` component detects `mustChangePassword` in the auth store
3. The user is redirected to `/change-password`
4. After changing their password, the flag is cleared and normal access resumes

::: info Change Password Page
The `/change-password` route is outside the `ProtectedRoute` wrapper (but after login check), ensuring users with the forced change flag can access it without being caught in a redirect loop.
:::

## API Endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/users` | List all users |
| POST | `/users` | Create a new user |
| PUT | `/users/:id` | Update user (name, email, password, role, sites, is_active) |
| DELETE | `/users/:id` | Delete a user |
| GET | `/sites` | List all sites (for site assignment picker) |

## Source Files

| File | Path |
|------|------|
| Users Page | `admin/src/pages/UsersPage.tsx` |
| Change Password Page | `admin/src/pages/ChangePasswordPage.tsx` |
| Auth Store | `admin/src/stores/auth.ts` |
| App Router (ProtectedRoute) | `admin/src/App.tsx` |
