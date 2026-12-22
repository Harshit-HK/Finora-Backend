import { Router } from 'express';
import {
  bulkDeleteInvestmentTransactions,
  createInvestment,
  createInvestmentTransaction,
  deleteInvestment,
  deleteInvestmentTransaction,
  listInvestments,
  updateInvestment,
  updateInvestmentTransaction,
} from '../controllers/investments.controller.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', listInvestments);
router.post('/', createInvestment);
router.patch('/:id', updateInvestment);
router.delete('/:id', deleteInvestment);
router.post('/transactions/bulk-delete', bulkDeleteInvestmentTransactions);
router.patch('/transactions/:id', updateInvestmentTransaction);
router.delete('/transactions/:id', deleteInvestmentTransaction);
router.post('/:id/transactions', createInvestmentTransaction);

export default router;
