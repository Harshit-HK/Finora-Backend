import { Router } from 'express';
import { getOverviewReport, getPortfolioReport } from '../controllers/reports.controller.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/overview', getOverviewReport);
router.get('/portfolio', getPortfolioReport);

export default router;
