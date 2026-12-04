import { AppDataSource } from '../config/data-source';
import type { Contact } from '../entities/contact.entity';
import type { SplitMethod } from '../entities/expense.entity';
import type { SettlementStatus } from '../entities/expense-participant.entity';
import { contactRepository } from '../repositories/contact.repository';
import { expenseParticipantRepository } from '../repositories/expense-participant.repository';
import { isForeignKeyViolation, isUniqueViolation } from '../utils/db-errors';
import { decimalToNumber } from '../utils/decimal-transformer';
import { HttpError } from '../utils/http-error';
import { fromPaise, toPaise } from '../utils/money';
import type {
  ContactExpensesQuery,
  CreateContactInput,
  SettlementInput,
  UpdateContactInput,
} from '../validators/contact.validator';

type ContactFields = Pick<Contact, 'id' | 'name' | 'createdAt' | 'updatedAt'>;

export type ContactResponse = ContactFields & {
  // Sum of this contact's PENDING shares on the user's split expenses.
  owesYou: number;
};

function toContactResponse(contact: ContactFields, owesYou: string | number): ContactResponse {
  return {
    id: contact.id,
    name: contact.name,
    owesYou: decimalToNumber.from(String(owesYou)) ?? 0,
    createdAt: contact.createdAt,
    updatedAt: contact.updatedAt,
  };
}

// One split expense this contact is on, with their share of it. The user's
// own share is never included: the payer has no participant row.
export type ContactExpenseResponse = {
  // Participant id: settle it via PATCH /expenses/:id/split/participants/:participantId.
  participantId: string;
  expense: {
    id: string;
    description: string | null;
    expenseDate: string;
    amount: number;
    splitMethod: SplitMethod;
    category: { id: string; name: string };
  };
  shareAmount: number;
  percentage: number | null;
  status: SettlementStatus;
  settledAt: Date | null;
};

export type ContactExpensesResponse = {
  // owesYou is always all dates, whatever the filter.
  contact: ContactResponse;
  // The expense-date filter applied (inclusive), null where not given.
  filter: { from: string | null; to: string | null };
  // Totals of the listed (filtered) expenses only.
  summary: {
    // Sum of this contact's PENDING shares; always equals contact.owesYou.
    pendingTotal: number;
    // Sum of this contact's PAID shares.
    settledTotal: number;
    // pendingTotal + settledTotal.
    shareTotal: number;
    // Sum of the full amounts of these expenses (everyone's shares).
    expensesTotal: number;
    pendingCount: number;
    settledCount: number;
  };
  // Newest expense first.
  expenses: ContactExpenseResponse[];
};

type MoneyCount = { count: number; total: number };

// POST /contacts/:id/settlement
export type SettlementResponse = {
  status: SettlementStatus;
  // Shares whose status changed by this request.
  updated: MoneyCount;
  // Selected shares that already had the requested status (left untouched).
  skipped: MoneyCount;
  // With the new owesYou.
  contact: ContactResponse;
};

type ShareRow = { status: SettlementStatus; shareAmount: number };

// Totals of a contact's listed shares, summed in integer paise, so they match
// the SQL SUM behind owesYou exactly.
export function summarizeShares(rows: (ShareRow & { expense: { amount: number } })[]): ContactExpensesResponse['summary'] {
  let pending = 0;
  let settled = 0;
  let expensesTotal = 0;
  let pendingCount = 0;
  for (const p of rows) {
    if (p.status === 'PENDING') {
      pending += toPaise(p.shareAmount);
      pendingCount += 1;
    } else {
      settled += toPaise(p.shareAmount);
    }
    expensesTotal += toPaise(p.expense.amount);
  }
  return {
    pendingTotal: fromPaise(pending),
    settledTotal: fromPaise(settled),
    shareTotal: fromPaise(pending + settled),
    expensesTotal: fromPaise(expensesTotal),
    pendingCount,
    settledCount: rows.length - pendingCount,
  };
}

const sharesNotFoundError = () => new HttpError(404, 'One or more shares were not found for this contact');
const settlementChangedError = () =>
  new HttpError(409, 'These shares changed since you looked at them; refresh and try again');

// Decides what a settlement changes, from the rows it locked. No I/O.
// - requestedIds: every one must have been found, else 404. Missing ids, other
//   contacts' and other users' shares all look the same, so the API never
//   reveals that a share id exists.
// - Rows already in the target status are skipped (a repeat is a no-op).
// - expected: if the shares to change differ from what the user confirmed, 409.
export function planSettlement<R extends ShareRow & { id: string }>(
  rows: R[],
  status: SettlementStatus,
  requestedIds?: string[],
  expected: { count?: number; total?: number } = {},
): { change: R[]; updated: MoneyCount; skipped: MoneyCount } {
  if (requestedIds && rows.length !== requestedIds.length) throw sharesNotFoundError();

  const change = rows.filter((r) => r.status !== status);
  const skippedRows = rows.filter((r) => r.status === status);
  const totalPaise = (list: R[]) => list.reduce((sum, r) => sum + toPaise(r.shareAmount), 0);
  const changePaise = totalPaise(change);

  if (expected.count !== undefined && expected.count !== change.length) throw settlementChangedError();
  if (expected.total !== undefined && toPaise(expected.total) !== changePaise) throw settlementChangedError();

  return {
    change,
    updated: { count: change.length, total: fromPaise(changePaise) },
    skipped: { count: skippedRows.length, total: fromPaise(totalPaise(skippedRows)) },
  };
}

const duplicateNameError =() => new HttpError(409, 'A contact with this name already exists');

// Throws 404 whether the contact doesn't exist or belongs to someone else,
// so the API never reveals which ids exist for other users.
async function findOwnedOrFail(id: string, userId: string): Promise<Contact> {
  const contact = await contactRepository.findByIdForUser(id, userId);
  if (!contact) {
    throw new HttpError(404, 'Contact not found');
  }
  return contact;
}

async function ensureNameIsFree(name: string, userId: string, exceptId?: string) {
  const existing = await contactRepository.findByNameForUser(name, userId);
  if (existing && existing.id !== exceptId) {
    throw duplicateNameError();
  }
}

export const contactService = {
  async list(userId: string): Promise<ContactResponse[]> {
    const rows = await contactRepository.findAllByUserWithOwesYou(userId);
    return rows.map((row) => toContactResponse(row, row.owesYou));
  },

  // Optional from/to filter by expense date (inclusive); the summary covers
  // the filtered expenses only, owesYou always covers all of them.
  async listExpenses(id: string, userId: string, range: ContactExpensesQuery = {}): Promise<ContactExpensesResponse> {
    const contact = await findOwnedOrFail(id, userId);
    const participants = await expenseParticipantRepository.findForContact(contact.id, userId, range);
    const summary = summarizeShares(participants);
    const filtered = Boolean(range.from || range.to);
    // Unfiltered, the listed rows are all of them, so no second query is needed.
    const owesYou = filtered ? await contactRepository.getOwesYou(contact.id, userId) : summary.pendingTotal;

    return {
      contact: toContactResponse(contact, owesYou),
      filter: { from: range.from ?? null, to: range.to ?? null },
      summary,
      expenses: participants.map((p) => ({
        participantId: p.id,
        expense: {
          id: p.expense.id,
          description: p.expense.description,
          expenseDate: p.expense.expenseDate,
          amount: p.expense.amount,
          // Only split expenses have participants, so the method is always set.
          splitMethod: p.expense.splitMethod as SplitMethod,
          category: { id: p.expense.category.id, name: p.expense.category.name },
        },
        shareAmount: p.shareAmount,
        percentage: p.percentage,
        status: p.status,
        settledAt: p.settledAt,
      })),
    };
  },

  // Marks this contact's selected shares PAID or PENDING, all or nothing, in
  // one transaction. Only the contact's shares change: the user's own share
  // has no row, and spending never depends on status.
  async settle(id: string, input: SettlementInput, userId: string): Promise<SettlementResponse> {
    const contact = await findOwnedOrFail(id, userId);
    const fromStatus: SettlementStatus = input.status === 'PAID' ? 'PENDING' : 'PAID';
    const selector = input.participantIds ? { ids: input.participantIds } : { range: input.range ?? {} };

    const plan = await AppDataSource.transaction(async (manager) => {
      const rows = await expenseParticipantRepository.lockForContact(contact.id, userId, selector, manager);
      const result = planSettlement(rows, input.status, input.participantIds, {
        count: input.expectedCount,
        total: input.expectedTotal,
      });
      const changed = await expenseParticipantRepository.updateSettlementMany(
        result.change.map((r) => r.id),
        fromStatus,
        { status: input.status, settledAt: input.status === 'PAID' ? new Date() : null },
        manager,
      );
      // The rows are locked, so this only fails if something is badly wrong;
      // throwing rolls every change back.
      if (changed !== result.change.length) throw settlementChangedError();
      return result;
    });

    return {
      status: input.status,
      updated: plan.updated,
      skipped: plan.skipped,
      contact: toContactResponse(contact, await contactRepository.getOwesYou(contact.id, userId)),
    };
  },

  async create(input: CreateContactInput, userId: string): Promise<ContactResponse> {
    await ensureNameIsFree(input.name, userId);
    try {
      const contact = await contactRepository.create({ userId, name: input.name });
      // A brand-new contact can't be on any split yet.
      return toContactResponse(contact, 0);
    } catch (err) {
      // uq_contacts_user_name (case-insensitive) catches two creates racing each other.
      if (isUniqueViolation(err)) throw duplicateNameError();
      throw err;
    }
  },

  async update(id: string, input: UpdateContactInput, userId: string): Promise<ContactResponse> {
    const contact = await findOwnedOrFail(id, userId);
    // exceptId lets a contact be renamed to a different casing of its own name.
    await ensureNameIsFree(input.name, userId, contact.id);

    contact.name = input.name;
    let saved: Contact;
    try {
      saved = await contactRepository.save(contact);
    } catch (err) {
      if (isUniqueViolation(err)) throw duplicateNameError();
      throw err;
    }
    return toContactResponse(saved, await contactRepository.getOwesYou(saved.id, userId));
  },

  async remove(id: string, userId: string): Promise<void> {
    const contact = await findOwnedOrFail(id, userId);
    try {
      await contactRepository.remove(contact);
    } catch (err) {
      // expense_participants.contact_id is ON DELETE RESTRICT.
      if (isForeignKeyViolation(err)) {
        throw new HttpError(409, 'Contact is part of split expenses; remove them from those splits first');
      }
      throw err;
    }
  },
};
