import { Router } from 'express';
import {
  bulkDeleteTransactions,
  createTransaction,
  deleteTransaction,
  listTransactions,
  updateTransaction,
} from '../controllers/transactions.controller.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', listTransactions);
router.post('/', createTransaction);
router.post('/bulk-delete', bulkDeleteTransactions);
router.patch('/:id', updateTransaction);
router.delete('/:id', deleteTransaction);

export default router;
