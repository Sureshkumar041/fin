import type { EntityManager } from 'typeorm';
import { AppDataSource } from '../config/data-source';
import { ExpenseParticipant, type SettlementStatus } from '../entities/expense-participant.entity';
import type { SplitParticipant } from '../services/split.service';

// Pass a transaction's manager to run inside that transaction.
export type DateRange = { from?: string; to?: string };

const repo = (manager: EntityManager = AppDataSource.manager) => manager.getRepository(ExpenseParticipant);

// Participants are only reached through their expense, which is always
// loaded scoped by userId, so these queries need no userId of their own.
export const expenseParticipantRepository = {
  // Participants (with their contacts) of several expenses in a single query,
  // sorted by contact name. Scoped to the user through both the expense and
  // the contact, not only through the expense ids passed in.
  findForExpenses(expenseIds: string[], userId: string): Promise<ExpenseParticipant[]> {
    if (expenseIds.length === 0) return Promise.resolve([]);
    return repo()
      .createQueryBuilder('participant')
      .innerJoin('participant.expense', 'expense', 'expense.userId = :userId', { userId })
      .innerJoinAndSelect('participant.contact', 'contact', 'contact.userId = :userId')
      .where('participant.expenseId IN (:...expenseIds)', { expenseIds })
      .orderBy('contact.name', 'ASC')
      .getMany();
  },

  // One contact's participant rows on the user's split expenses (with each
  // expense and its category), in a single query, newest expense first.
  // Scoped to the user through both the expense and the contact. Served by
  // idx_expense_participants_contact_status.
  // Optional from/to limit it to expense dates in that range (inclusive).
  findForContact(contactId: string, userId: string, range: DateRange = {}): Promise<ExpenseParticipant[]> {
    const query = repo()
      .createQueryBuilder('participant')
      .innerJoinAndSelect('participant.expense', 'expense', 'expense.userId = :userId', { userId })
      .innerJoinAndSelect('expense.category', 'category')
      .innerJoin('participant.contact', 'contact', 'contact.userId = :userId')
      .where('participant.contactId = :contactId', { contactId });
    if (range.from) query.andWhere('expense.expenseDate >= :from', { from: range.from });
    if (range.to) query.andWhere('expense.expenseDate <= :to', { to: range.to });
    return query
      .orderBy('expense.expenseDate', 'DESC')
      .addOrderBy('expense.createdAt', 'DESC')
      .addOrderBy('expense.id', 'DESC')
      .getMany();
  },

  // Writes new share amounts onto existing rows (id, contact, status and
  // settledAt are kept). One UPDATE per participant, at most 20.
  async updateShares(
    expenseId: string,
    participants: { id: string; shareAmount: number }[],
    manager?: EntityManager,
  ) {
    for (const p of participants) {
      await repo(manager).update({ id: p.id, expenseId }, { shareAmount: p.shareAmount });
    }
  },

  // Settles or un-settles one participant of one expense, but only if it still
  // has the status the caller read (UPDATE ... WHERE status = expected).
  // Returns false when no row matched: its status changed, or it was removed,
  // since the caller looked. Nothing is overwritten in that case.
  async updateSettlement(
    id: string,
    expenseId: string,
    expectedStatus: SettlementStatus,
    changes: { status: SettlementStatus; settledAt: Date | null },
    manager?: EntityManager,
  ): Promise<boolean> {
    const result = await repo(manager).update({ id, expenseId, status: expectedStatus }, changes);
    return (result.affected ?? 0) === 1;
  },

  // Inside a transaction: locks one contact's participant rows on the user's
  // expenses until it ends, either the given ids or every row whose expense
  // date is in the range (inclusive; {} = all dates), and returns them.
  // Ids that are not this contact's rows on this user's expenses (missing,
  // another contact's, another user's) are simply not returned. Expenses are
  // matched by subquery, not a join, so FOR UPDATE locks only participant rows.
  lockForContact(
    contactId: string,
    userId: string,
    selector: { ids: string[] } | { range: DateRange },
    manager: EntityManager,
  ): Promise<Pick<ExpenseParticipant, 'id' | 'status' | 'shareAmount'>[]> {
    const expenses = ['SELECT e.id FROM expenses e WHERE e.user_id = :userId'];
    const query = repo(manager)
      .createQueryBuilder('participant')
      .select(['participant.id', 'participant.status', 'participant.shareAmount'])
      .where('participant.contactId = :contactId', { contactId });
    if ('ids' in selector) {
      // One array parameter, however many ids.
      query.andWhere('participant.id = ANY(:ids)', { ids: selector.ids });
    } else {
      if (selector.range.from) expenses.push('e.expense_date >= :from');
      if (selector.range.to) expenses.push('e.expense_date <= :to');
      query.setParameters({ from: selector.range.from, to: selector.range.to });
    }
    return query
      .andWhere(`participant.expenseId IN (${expenses.join(' AND ')})`, { userId })
      .orderBy('participant.id')
      .setLock('pessimistic_write')
      .getMany();
  },

  // Sets status/settledAt on these rows, but only those still in fromStatus.
  // Returns how many changed. Call with the rows lockForContact locked.
  async updateSettlementMany(
    ids: string[],
    fromStatus: SettlementStatus,
    changes: { status: SettlementStatus; settledAt: Date | null },
    manager: EntityManager,
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const result = await repo(manager)
      .createQueryBuilder()
      .update(ExpenseParticipant)
      .set(changes)
      .where('id = ANY(:ids) AND status = :fromStatus', { ids, fromStatus })
      .execute();
    return result.affected ?? 0;
  },

  // Inside a transaction: locks the expense's PENDING participants until it
  // ends (a settlement waits for it) and returns how many there are, so the
  // caller can tell if one was settled since it checked.
  async lockPendingForExpense(expenseId: string, manager: EntityManager): Promise<number> {
    const rows = await repo(manager)
      .createQueryBuilder('participant')
      .select('participant.id')
      .where('participant.expenseId = :expenseId AND participant.status = :status', { expenseId, status: 'PENDING' })
      .setLock('pessimistic_write')
      .getMany();
    return rows.length;
  },

  // Deletes only PENDING participants, so a PAID one can never be removed,
  // even if it was settled after the caller checked. Returns how many went.
  async deletePendingForExpense(expenseId: string, manager?: EntityManager): Promise<number> {
    const result = await repo(manager).delete({ expenseId, status: 'PENDING' });
    return result.affected ?? 0;
  },

  // One INSERT for all rows.
  createMany(expenseId: string, participants: SplitParticipant[], manager?: EntityManager) {
    const rows = participants.map((p) => repo(manager).create({ ...p, expenseId }));
    return repo(manager).save(rows);
  },
};
