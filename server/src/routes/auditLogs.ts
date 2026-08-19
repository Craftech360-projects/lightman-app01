/// <reference path="../types/express.d.ts" />
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../lib/db.js';
import { ForbiddenError } from '../lib/errors.js';
import { sendSuccess } from '../lib/response.js';
import { validateQuery } from '../middleware/validate.js';
import { authUser, requireRole } from '../middleware/auth.js';

const router = Router();

// --- Schemas ---

const listAuditLogsSchema = z.object({
  site_id: z.string().uuid().optional(),
  entity_type: z.string().optional(),
  entity_id: z.string().uuid().optional(),
  user_id: z.string().uuid().optional(),
  /** Exact action, e.g. 'hilight.session_started'. */
  action: z.string().optional(),
  /**
   * Action family, e.g. 'hilight' matches every 'hilight.*'. Actions follow an
   * `entity.verb_snake_case` convention, so a family is what a human actually
   * wants to filter by — an exact-match-only filter forces them to know the
   * full string, which is why the Logs page dropdown never matched anything.
   */
  action_prefix: z.string().max(40).optional(),
  /** Free-text across action / entity type / entity id. */
  search: z.string().max(120).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().positive().optional(),
  per_page: z.coerce.number().int().positive().max(200).optional(),
});

/** Escape LIKE wildcards so a literal % or _ in user input can't widen the match. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// --- Routes ---

/**
 * GET /api/audit-logs
 * Search audit logs with filters.
 * super_admin can see all logs. site_admin sees only their sites.
 */
router.get(
  '/',
  authUser,
  requireRole(['super_admin', 'site_admin']),
  validateQuery(listAuditLogsSchema),
  async (req, res, next) => {
    try {
      const db = getDb();
      const {
        site_id,
        entity_type,
        entity_id,
        user_id,
        action,
        action_prefix,
        search,
        from,
        to,
        page: rawPage,
        per_page: rawPerPage,
      } = req.query as z.infer<typeof listAuditLogsSchema>;

      const page = rawPage || 1;
      const perPage = rawPerPage || 50;
      const offset = (page - 1) * perPage;

      // --- Site access enforcement ---
      const isSuperAdmin = req.user?.role === 'super_admin';
      const userSiteIds = req.user?.site_ids || [];

      if (!isSuperAdmin && userSiteIds.length === 0) {
        throw new ForbiddenError('No site access assigned');
      }

      // Build base query with dynamic filters
      function applyFilters(query: ReturnType<typeof db>) {
        // Site filtering
        if (site_id) {
          // Non-super_admin must have access to the requested site
          if (!isSuperAdmin && !userSiteIds.includes(site_id)) {
            throw new ForbiddenError('No access to this site');
          }
          query = query.where('audit_logs.site_id', site_id);
        } else if (!isSuperAdmin) {
          // site_admin without explicit site_id: filter by their sites
          query = query.whereIn('audit_logs.site_id', userSiteIds);
        }

        if (entity_type) {
          query = query.where('audit_logs.entity_type', entity_type);
        }
        if (entity_id) {
          query = query.where('audit_logs.entity_id', entity_id);
        }
        if (user_id) {
          query = query.where('audit_logs.user_id', user_id);
        }
        if (action) {
          query = query.where('audit_logs.action', action);
        }
        if (action_prefix) {
          query = query.whereRaw("audit_logs.action LIKE ? ESCAPE '\\'", [
            `${escapeLike(action_prefix)}.%`,
          ]);
        }
        if (search) {
          const term = `%${escapeLike(search)}%`;
          query = query.where((builder) => {
            builder
              .whereRaw("audit_logs.action ILIKE ? ESCAPE '\\'", [term])
              .orWhereRaw("audit_logs.entity_type ILIKE ? ESCAPE '\\'", [term])
              .orWhereRaw("audit_logs.entity_id::text ILIKE ? ESCAPE '\\'", [term]);
          });
        }
        if (from) {
          query = query.where('audit_logs.created_at', '>=', from);
        }
        if (to) {
          query = query.where('audit_logs.created_at', '<=', to);
        }

        return query;
      }

      // Count query
      const countQuery = applyFilters(db('audit_logs'));
      const countResult = await countQuery.count('audit_logs.id as count').first() as unknown as { count: string } | undefined;
      const total = Number(countResult?.count || 0);

      // Data query with LEFT JOIN on users for name/email
      let dataQuery = applyFilters(
        db('audit_logs')
          .leftJoin('users', 'audit_logs.user_id', 'users.id')
          .select(
            'audit_logs.id',
            'audit_logs.user_id',
            'audit_logs.site_id',
            'audit_logs.action',
            'audit_logs.entity_type',
            'audit_logs.entity_id',
            'audit_logs.details',
            'audit_logs.ip_address',
            'audit_logs.created_at',
            'users.name as user_name',
            'users.email as user_email',
          )
      );

      dataQuery = dataQuery
        .orderBy('audit_logs.created_at', 'desc')
        .limit(perPage)
        .offset(offset);

      const logs = await dataQuery;

      sendSuccess(res, {
        logs,
        total,
        page,
        per_page: perPage,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
