import type { IsoDate, IsoDateTime } from './api';
import type { SettlementStatus, SplitMethod } from './split';

/** Someone you split expenses with. Not an app user. */
export type Contact = {
  id: string;
  name: string;
  /** Sum of this contact's PENDING shares on your split expenses. */
  owesYou: number;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
};

export type ContactInput = {
  name: string;
};

/** One split expense a contact is on, with their share of it (GET /contacts/:id/expenses). */
export type ContactExpense = {
  /** Participant id: use it to settle this share. */
  participantId: string;
  expense: {
    id: string;
    description: string | null;
    expenseDate: IsoDate;
    /** Full amount you paid. */
    amount: number;
    splitMethod: SplitMethod;
    category: { id: string; name: string };
  };
  /** This contact's share, calculated by the backend. Never your own share. */
  shareAmount: number;
  /** Set for PERCENTAGE splits only. */
  percentage: number | null;
  status: SettlementStatus;
  /** When the share was marked PAID; null while PENDING. */
  settledAt: IsoDateTime | null;
};

/** Expense-date filter for a contact's history, inclusive. Empty / missing side = open. */
export type DateRange = {
  from?: IsoDate;
  to?: IsoDate;
};

/** A contact's split expenses and totals. All totals are calculated by the backend. */
export type ContactExpenses = {
  /** owesYou is always the total for all dates, whatever the filter. */
  contact: Contact;
  /** The filter the backend applied; null where not given. */
  filter: { from: IsoDate | null; to: IsoDate | null };
  /** Totals of the listed (filtered) expenses only. */
  summary: {
    /** Sum of PENDING shares in the filter; equals contact.owesYou when unfiltered. */
    pendingTotal: number;
    /** Sum of PAID shares. */
    settledTotal: number;
    /** pendingTotal + settledTotal. */
    shareTotal: number;
    /** Sum of the full amounts of these expenses (everyone's shares). */
    expensesTotal: number;
    pendingCount: number;
    settledCount: number;
  };
  /** Newest expense first. */
  expenses: ContactExpense[];
};

/** POST /contacts/:id/settlement: exactly one of participantIds or range. (SettlementInput in ./split is the single-share PATCH body.) */
export type ContactSettlementInput = {
  status: SettlementStatus;
  /** expectedCount / expectedTotal are what the user confirmed; the API answers 409 if they no longer match. */
  expectedCount: number;
  expectedTotal: number;
} & ({ participantIds: string[]; range?: never } | { range: DateRange; participantIds?: never });

export type MoneyCount = { count: number; total: number };

export type SettlementResult = {
  status: SettlementStatus;
  /** Shares this request changed. */
  updated: MoneyCount;
  /** Selected shares that already had the status (left untouched). */
  skipped: MoneyCount;
  /** With the new owesYou. */
  contact: Contact;
};
