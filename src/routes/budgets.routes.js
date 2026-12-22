import { Router } from 'express';
import {
  createAllocation,
  createBudget,
  deleteAllocation,
  listBudgets,
} from '../controllers/budgets.controller.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', listBudgets);
router.post('/', createBudget);
router.post('/:id/allocations', createAllocation);
router.delete('/allocations/:id', deleteAllocation);

export default router;
