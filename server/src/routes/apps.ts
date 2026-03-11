/// <reference path="../types/express.d.ts" />
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../lib/db.js';
import { NotFoundError, ForbiddenError } from '../lib/errors.js';
import { sendSuccess, sendCreated } from '../lib/response.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { authUser, requireRole } from '../middleware/auth.js';
import { createAuditLog } from '../services/auditLog.js';
import { broadcastToApp } from '../services/displayWs.js';

const router = Router();

// --- Schemas ---

const TEMPLATE_TYPES = [
  // Catalog apps
  'app01-monophone-audio',
  'app01-monophone-audio-multi',
  'app02-monophone-video',
  'app03-touch-carousel',
  'app04-media-loop',
  'app05-interactive-map',
  'app06-media-browser',
  // Shared / utility
  'proximity',
  'touch-scroll',
  'multi-screen',
  'diagnostics',
  // Legacy (accepted, normalized on save)
  'video-loop',
  'slideshow',
  'media-explorer',
  'button-audio',
  'monophone-audio',
  'video-sync',
  'nav-map',
] as const;

// Map legacy template names to catalog names
const TEMPLATE_LEGACY_MAP: Record<string, string> = {
  'monophone-audio': 'app01-monophone-audio',
  'button-audio': 'app01-monophone-audio-multi',
  'video-sync': 'app02-monophone-video',
  'slideshow': 'app03-touch-carousel',
  'video-loop': 'app04-media-loop',
  'nav-map': 'app05-interactive-map',
  'media-explorer': 'app06-media-browser',
};

function normalizeTemplateType(type: string): string {
  return TEMPLATE_LEGACY_MAP[type] || type;
}

const createAppSchema = z.object({
  site_id: z.string().uuid(),
  name: z.string().min(1).max(255),
  template_type: z.enum(TEMPLATE_TYPES),
  config: z.record(z.unknown()).optional(),
});

const updateAppSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  config: z.record(z.unknown()).optional(),
  is_active: z.boolean().optional(),
});

const listAppsSchema = z.object({
  site_id: z.string().uuid(),
});

// --- Helpers ---

function checkSiteAccess(req: Express.Request & { user?: { role: string; site_ids: string[] | null } }, siteId: string): void {
  if (req.user?.role === 'super_admin') return;
  if (!req.user?.site_ids || !req.user.site_ids.includes(siteId)) {
    throw new ForbiddenError('No access to this site');
  }
}

// --- Routes ---

/**
 * GET /api/apps
 * List apps for a site with assigned device count.
 */
router.get('/', authUser, validateQuery(listAppsSchema), async (req, res, next) => {
  try {
    const { site_id } = req.query as { site_id: string };
    checkSiteAccess(req, site_id);

    const db = getDb();
    const apps = await db('apps')
      .leftJoin(
        db('devices')
          .select('app_id')
          .count('* as device_count')
          .groupBy('app_id')
          .as('dc'),
        'apps.id',
        'dc.app_id'
      )
      .select(
        'apps.*',
        db.raw('COALESCE(dc.device_count, 0)::int as device_count')
      )
      .where('apps.site_id', site_id)
      .orderBy('apps.created_at', 'desc');

    sendSuccess(res, apps);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/apps
 * Create a new app.
 */
router.post(
  '/',
  authUser,
  requireRole(['super_admin', 'site_admin', 'content_manager']),
  validateBody(createAppSchema),
  async (req, res, next) => {
    try {
      const { site_id, name, template_type: rawType, config } = req.body;
      checkSiteAccess(req, site_id);
      const template_type = normalizeTemplateType(rawType);

      const db = getDb();
      const [app] = await db('apps')
        .insert({
          site_id,
          name,
          template_type,
          config: JSON.stringify(config || {}),
          created_by: req.user?.id || null,
        })
        .returning('*');

      createAuditLog({
        userId: req.user?.id,
        siteId: site_id,
        action: 'app.created',
        entityType: 'app',
        entityId: app.id,
        details: { name, template_type },
      });

      sendCreated(res, app);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/apps/:id
 * Get app detail with device count.
 */
router.get('/:id', authUser, async (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const db = getDb();

    const app = await db('apps').where('apps.id', id).first();

    if (!app) {
      throw new NotFoundError('App', id);
    }

    checkSiteAccess(req, app.site_id);

    const countResult = await db('devices')
      .where({ app_id: id })
      .count('* as count')
      .first();

    sendSuccess(res, {
      ...app,
      device_count: parseInt(String(countResult?.count || '0'), 10),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/apps/:id
 * Update app name/config. Broadcasts config:updated to all assigned devices.
 */
router.put(
  '/:id',
  authUser,
  requireRole(['super_admin', 'site_admin', 'content_manager']),
  validateBody(updateAppSchema),
  async (req, res, next) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const db = getDb();

      const existing = await db('apps').where({ id }).first();
      if (!existing) {
        throw new NotFoundError('App', id);
      }

      checkSiteAccess(req, existing.site_id);

      const updates: Record<string, unknown> = { updated_at: db.fn.now() };

      if (req.body.name !== undefined) {
        updates.name = req.body.name;
      }
      if (req.body.config !== undefined) {
        updates.config = JSON.stringify(req.body.config);
      }
      if (req.body.is_active !== undefined) {
        updates.is_active = req.body.is_active;
      }

      const [updatedApp] = await db('apps')
        .where({ id })
        .update(updates)
        .returning('*');

      // If config changed, broadcast to all assigned devices
      if (req.body.config !== undefined) {
        broadcastToApp(id, {
          type: 'config:updated',
          payload: { config: req.body.config },
          timestamp: Date.now(),
        });
      }

      createAuditLog({
        userId: req.user?.id,
        siteId: existing.site_id,
        action: 'app.updated',
        entityType: 'app',
        entityId: id,
        details: { changes: req.body },
      });

      sendSuccess(res, updatedApp);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/apps/:id
 * Soft-delete (set is_active = false). Super admin only.
 */
router.delete(
  '/:id',
  authUser,
  requireRole(['super_admin']),
  async (req, res, next) => {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const db = getDb();

      const existing = await db('apps').where({ id }).first();
      if (!existing) {
        throw new NotFoundError('App', id);
      }

      const [updatedApp] = await db('apps')
        .where({ id })
        .update({ is_active: false, updated_at: db.fn.now() })
        .returning('*');

      createAuditLog({
        userId: req.user?.id,
        siteId: existing.site_id,
        action: 'app.deleted',
        entityType: 'app',
        entityId: id,
        details: { name: existing.name },
      });

      sendSuccess(res, { message: 'App deactivated', app: updatedApp });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
