import { z } from 'zod';
import { SETTLEMENT_STATUSES } from '../entities/expense-participant.entity';
import { isoDate } from './common.validator';

const name = z
  .string('Name is required')
  .trim()
  .min(1, 'Name is required')
  .max(100, 'Name must be at most 100 characters');

export const createContactSchema = z.object({ name });

// Only the name can change; same rules as create.
export const updateContactSchema = z.object({ name });

// Both are YYYY-MM-DD, so plain string comparison orders them correctly.
const fromNotAfterTo = (r: { from?: string; to?: string }) => !r.from || !r.to || r.from <= r.to;
const FROM_AFTER_TO = { message: '"from" must be on or before "to"', path: ['from'] };

// GET /contacts/:id/expenses: optional expense-date filter, inclusive.
export const contactExpensesQuerySchema = z
  .object({ from: isoDate.optional(), to: isoDate.optional() })
  .refine(fromNotAfterTo, FROM_AFTER_TO);

export const MAX_SETTLEMENT_IDS = 500;

// Same limits as a share amount: NUMERIC(12,2), but 0 is allowed (nothing to change).
const expectedTotal = z
  .number('expectedTotal must be a number')
  .min(0, 'expectedTotal must be 0 or more')
  .max(9_999_999_999.99, 'expectedTotal is too large')
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(String(v)), 'expectedTotal can have at most 2 decimal places');

// POST /contacts/:id/settlement. Exactly one selector:
//   participantIds: these shares (all must be this contact's, on the user's expenses)
//   range: every share whose expense date is within from..to (inclusive);
//          {} means all dates. It is an object, not top-level from/to, so a
//          body with neither selector is rejected instead of meaning "all".
// expectedCount / expectedTotal are what the user confirmed: if the shares
// that would change differ, nothing changes (409). Required with range,
// optional with participantIds.
export const settlementSchema = z
  .object({
    status: z.enum(SETTLEMENT_STATUSES, 'status must be PENDING or PAID'),
    participantIds: z
      .array(z.uuid('Invalid participant id'), 'participantIds must be an array')
      .min(1, 'participantIds needs at least 1 id')
      .max(MAX_SETTLEMENT_IDS, `participantIds can have at most ${MAX_SETTLEMENT_IDS} ids`)
      .optional(),
    range: z
      .object({ from: isoDate.optional(), to: isoDate.optional() }, 'range must be an object')
      .refine(fromNotAfterTo, FROM_AFTER_TO)
      .optional(),
    expectedCount: z
      .number('expectedCount must be a number')
      .int('expectedCount must be a whole number')
      .min(0, 'expectedCount must be 0 or more')
      .optional(),
    expectedTotal: expectedTotal.optional(),
  })
  .superRefine((body, ctx) => {
    if ((body.participantIds === undefined) === (body.range === undefined)) {
      ctx.addIssue({ code: 'custom', message: 'Provide exactly one of participantIds or range' });
    }
    // A range can cover many shares the user never saw one by one, so it must
    // say what was confirmed. Optional for participantIds (the ids are explicit).
    if (body.range !== undefined) {
      if (body.expectedCount === undefined) {
        ctx.addIssue({ code: 'custom', path: ['expectedCount'], message: 'expectedCount is required with range' });
      }
      if (body.expectedTotal === undefined) {
        ctx.addIssue({ code: 'custom', path: ['expectedTotal'], message: 'expectedTotal is required with range' });
      }
    }
    if (body.participantIds && new Set(body.participantIds).size !== body.participantIds.length) {
      ctx.addIssue({ code: 'custom', path: ['participantIds'], message: 'participantIds must not repeat an id' });
    }
  });

export type CreateContactInput = z.infer<typeof createContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;
export type ContactExpensesQuery = z.infer<typeof contactExpensesQuerySchema>;
export type SettlementInput = z.infer<typeof settlementSchema>;
