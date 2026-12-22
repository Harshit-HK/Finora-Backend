import { Router } from 'express';
import {
  bulkDeleteStockTrades,
  createStockTrade,
  deleteStockTrade,
  listHoldings,
  listStockTrades,
  updateStockTrade,
} from '../controllers/stocks.controller.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/holdings', listHoldings);
router.get('/transactions', listStockTrades);
router.post('/transactions', createStockTrade);
router.post('/transactions/bulk-delete', bulkDeleteStockTrades);
router.patch('/transactions/:id', updateStockTrade);
router.delete('/transactions/:id', deleteStockTrade);

export default router;
