import type { Request, Response } from 'express';
import { contactService } from '../services/contact.service';
import type {
  ContactExpensesQuery,
  CreateContactInput,
  SettlementInput,
  UpdateContactInput,
} from '../validators/contact.validator';

// All routes use requireAuth, so req.user is always set here.
// Route params are validated by validateParams(idParamSchema).
export const contactController = {
  async list(req: Request, res: Response) {
    const contacts = await contactService.list(req.user!.id);
    res.json({ contacts });
  },

  async listExpenses(req: Request<{ id: string }>, res: Response) {
    const query = req.query as unknown as ContactExpensesQuery;
    res.json(await contactService.listExpenses(req.params.id, req.user!.id, query));
  },

  async settle(req: Request<{ id: string }>, res: Response) {
    res.json(await contactService.settle(req.params.id, req.body as SettlementInput, req.user!.id));
  },

  async create(req: Request, res: Response) {
    const contact = await contactService.create(req.body as CreateContactInput, req.user!.id);
    res.status(201).json({ contact });
  },

  async update(req: Request<{ id: string }>, res: Response) {
    const contact = await contactService.update(
      req.params.id,
      req.body as UpdateContactInput,
      req.user!.id,
    );
    res.json({ contact });
  },

  async remove(req: Request<{ id: string }>, res: Response) {
    await contactService.remove(req.params.id, req.user!.id);
    res.status(204).end();
  },
};
