import { Router } from 'express';
import { contactController } from '../controllers/contact.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate.middleware';
import { idParamSchema } from '../validators/common.validator';
import {
  contactExpensesQuerySchema,
  createContactSchema,
  settlementSchema,
  updateContactSchema,
} from '../validators/contact.validator';

const router = Router();

// Every contact route requires a logged-in user.
router.use(requireAuth);

router.post('/', validateBody(createContactSchema), contactController.create);
router.get('/', contactController.list);
// The contact's split expenses with their share of each, plus totals.
// Optional ?from=&to= filter by expense date (inclusive).
router.get(
  '/:id/expenses',
  validateParams(idParamSchema),
  validateQuery(contactExpensesQuerySchema),
  contactController.listExpenses,
);
// Mark several of the contact's shares PAID or PENDING at once (by ids or by
// expense-date range), all or nothing.
router.post(
  '/:id/settlement',
  validateParams(idParamSchema),
  validateBody(settlementSchema),
  contactController.settle,
);
router.patch(
  '/:id',
  validateParams(idParamSchema),
  validateBody(updateContactSchema),
  contactController.update,
);
router.delete('/:id', validateParams(idParamSchema), contactController.remove);

export default router;
