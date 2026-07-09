/// <reference path="../types/express.d.ts" />
import { Router } from 'express';
import multer from 'multer';
import { getDb } from '../lib/db.js';
import { sendSuccess } from '../lib/response.js';
import { authUser, requireRole } from '../middleware/auth.js';
import { ingestCsvImport, buildSnapshot } from '../services/ipPortfolio.js';
import { createAuditLog } from '../services/auditLog.js';
import { getClientIp } from '../lib/ip.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // CSVs are small; 50MB is ample headroom
  fileFilter: (_req, file, cb) => {
    const isCsvMime = file.mimetype === 'text/csv' || file.mimetype === 'application/vnd.ms-excel' || file.mimetype === 'application/csv';
    const isCsvName = file.originalname.toLowerCase().endsWith('.csv');
    if (isCsvMime || isCsvName) {
      cb(null, true);
      return;
    }
    cb(new Error('Only CSV files are allowed'));
  },
});

// Import patents and/or IP assets CSV (replace-all per site). Either field is
// optional so an admin can refresh just one dataset.
router.post(
  '/import',
  authUser,
  requireRole(['super_admin', 'site_admin']),
  upload.fields([
    { name: 'patents', maxCount: 1 },
    { name: 'ipAssets', maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      const files = (req.files as Record<string, Express.Multer.File[]> | undefined) ?? {};
      const patentsCsv = files.patents?.[0]?.buffer;
      const ipAssetsCsv = files.ipAssets?.[0]?.buffer;

      if (!patentsCsv && !ipAssetsCsv) {
        throw new Error('Provide at least one CSV file (patents or ipAssets)');
      }

      const siteId = typeof req.body?.site_id === 'string' && req.body.site_id ? req.body.site_id : null;

      const result = await ingestCsvImport(getDb(), {
        siteId,
        userId: req.user?.id ?? null,
        patentsCsv,
        ipAssetsCsv,
      });

      createAuditLog({
        userId: req.user?.id,
        action: 'ip_portfolio.import',
        details: {
          site_id: siteId,
          patents: result.patents,
          ip_assets: result.ipAssets,
        },
        ipAddress: getClientIp(req),
      });

      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

// Aggregated snapshot the display dashboard renders. Public read: it is
// non-sensitive portfolio data shown openly on a kiosk. Optional ?site_id filter.
router.get('/snapshot', async (req, res, next) => {
  try {
    const siteId = typeof req.query.site_id === 'string' && req.query.site_id ? req.query.site_id : null;
    const snapshot = await buildSnapshot(getDb(), siteId);
    sendSuccess(res, snapshot);
  } catch (err) {
    next(err);
  }
});

export default router;
