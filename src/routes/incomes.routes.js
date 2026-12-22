import { Router } from 'express';
import {
  bulkDeleteIncomes,
  createIncome,
  deleteIncome,
  listIncomes,
  updateIncome,
} from '../controllers/incomes.controller.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', listIncomes);
router.post('/', createIncome);
router.post('/bulk-delete', bulkDeleteIncomes);
router.patch('/:id', updateIncome);
router.delete('/:id', deleteIncome);

export default router;
