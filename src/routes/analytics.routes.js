import { Router } from 'express';
import {
  getDeveloperAnalyticsSummary,
  trackFeatureEvent,
} from '../controllers/analytics.controller.js';
import { requireAuth, requireDeveloper } from '../middleware/auth.js';

const router = Router();

// Any authenticated user can emit anonymous allowlisted usage events (no financial data).
router.post('/event', requireAuth, trackFeatureEvent);

// STRICTLY developer-only — normal users receive 403 FORBIDDEN.
router.get('/summary', requireAuth, requireDeveloper, getDeveloperAnalyticsSummary);

export default router;
