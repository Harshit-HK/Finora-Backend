import { Router } from 'express';
import { changeMyPassword, updateMyProfile } from '../controllers/users.controller.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.patch('/me', updateMyProfile);
router.post('/me/password', changeMyPassword);

export default router;
