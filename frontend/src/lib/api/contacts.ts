import type { Contact, ContactExpenses, ContactInput, DateRange, ContactSettlementInput, SettlementResult } from '@/types';
import { apiRequest } from './client';

export const contactsApi = {
  /** Sorted by name, each with the amount they still owe you. */
  list: () => apiRequest<{ contacts: Contact[] }>('/contacts').then((r) => r.contacts),

  /**
   * The contact's split expenses (newest first) with their share of each, plus
   * totals. `range` filters by expense date, inclusive; the totals follow it.
   */
  expenses: (id: string, range: DateRange = {}) =>
    apiRequest<ContactExpenses>(`/contacts/${id}/expenses`, { query: { from: range.from, to: range.to } }),

  /**
   * Marks several of the contact's shares PAID or PENDING, all or nothing.
   * 404 if any id isn't this contact's share; 409 if the shares that would
   * change no longer match expectedCount / expectedTotal.
   */
  settle: (id: string, input: ContactSettlementInput) =>
    apiRequest<SettlementResult>(`/contacts/${id}/settlement`, { method: 'POST', body: input }),

  create: (input: ContactInput) =>
    apiRequest<{ contact: Contact }>('/contacts', { method: 'POST', body: input }).then(
      (r) => r.contact,
    ),

  update: (id: string, input: ContactInput) =>
    apiRequest<{ contact: Contact }>(`/contacts/${id}`, { method: 'PATCH', body: input }).then(
      (r) => r.contact,
    ),

  /** 409 if the contact is on any split expense. */
  remove: (id: string) => apiRequest<void>(`/contacts/${id}`, { method: 'DELETE' }),
};
