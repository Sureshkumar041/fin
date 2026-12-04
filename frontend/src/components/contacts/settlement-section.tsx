'use client';

import { useEffect, useId, useRef } from 'react';
import type { ReactNode, Ref } from 'react';
import { Button, CategoryIcon } from '@/components/ui';
import { SettlementBadge, SplitMethodBadge } from '@/components/expenses/split-badges';
import { ChevronDownIcon } from '@/components/icons';
import { cn } from '@/lib/cn';
import { formatDate, formatMoney, formatTimestampDate } from '@/lib/format';
import type { ContactExpense } from '@/types';

type SettlementSectionProps = {
  label: string;
  count: number;
  /** From the API summary; nothing is summed here. */
  total: number;
  open: boolean;
  onToggle: () => void;
  /** Lets the dialog return focus to this header after an action. */
  headerRef?: Ref<HTMLButtonElement>;
  children: ReactNode;
};

/**
 * One collapsible group of shares (Pending or Paid). The header is a real
 * button inside a heading (WAI-ARIA accordion pattern): Enter / Space toggle
 * it, aria-expanded says whether it is open, aria-controls points at the panel.
 */
export function SettlementSection({ label, count, total, open, onToggle, headerRef, children }: SettlementSectionProps) {
  const id = useId();
  const panelId = `${id}-panel`;
  const headerId = `${id}-header`;
  return (
    <section className="rounded-xl border border-border bg-card">
      <h3 className="m-0">
        <button
          ref={headerRef}
          type="button"
          id={headerId}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className={cn(
            'flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm transition-colors duration-150 max-sm:py-2',
            'hover:bg-muted focus-visible:outline-offset-[-2px]',
            open && 'rounded-b-none border-b border-border',
          )}
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-150', !open && '-rotate-90')}
          />
          {/* Inline text, not flex items, so the button's accessible name keeps its
              spaces ("Pending 3 shares ₹420.00"). The dots are visual only. */}
          <span className="min-w-0 text-muted-foreground">
            <span className="font-semibold text-foreground">{label}</span> <span aria-hidden="true">·</span>{' '}
            <span className="tabular-nums">{count}</span>
            <span className="sr-only">{count === 1 ? ' share' : ' shares'}</span> <span aria-hidden="true">·</span>{' '}
            <span className="font-semibold text-foreground tabular-nums">{formatMoney(total)}</span>
          </span>
        </button>
      </h3>
      <div id={panelId} role="region" aria-labelledby={headerId} hidden={!open} className="px-3 py-3 max-sm:py-2">
        {children}
      </div>
    </section>
  );
}

const CHECKBOX = 'size-4 shrink-0 cursor-pointer rounded accent-primary';

type ExpenseRowsProps = {
  expenses: ContactExpense[];
  empty: string;
  /** Ids of the selected rows of this section. */
  selected: ReadonlySet<string>;
  onSelectedChange: (next: Set<string>) => void;
  /** "Mark as paid" on a pending row, "Mark as pending" on a paid one. */
  actionLabel: string;
  onAction: (item: ContactExpense) => void;
  /** e.g. "pending shares in 1 – 31 Oct 2026", for the Select all label. */
  selectAllLabel: string;
};

/** The rows of one section, with a checkbox each, Select all, and a per-row action. */
export function ExpenseRows({
  expenses,
  empty,
  selected,
  onSelectedChange,
  actionLabel,
  onAction,
  selectAllLabel,
}: ExpenseRowsProps) {
  const allRef = useRef<HTMLInputElement>(null);
  const selectedHere = expenses.filter((e) => selected.has(e.participantId)).length;
  const all = expenses.length > 0 && selectedHere === expenses.length;

  // "Some selected" can only be set from script.
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = selectedHere > 0 && !all;
  }, [selectedHere, all]);

  if (expenses.length === 0) {
    return <p className="text-sm text-muted-foreground">{empty}</p>;
  }

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground">
        <input
          ref={allRef}
          type="checkbox"
          className={CHECKBOX}
          checked={all}
          onChange={() => onSelectedChange(all ? new Set() : new Set(expenses.map((e) => e.participantId)))}
          aria-label={`Select all ${expenses.length} ${selectAllLabel}`}
        />
        <span aria-hidden="true">Select all ({expenses.length})</span>
      </label>
      <ul className="flex flex-col divide-y divide-border">
        {expenses.map((e) => (
          <ExpenseRow
            key={e.participantId}
            item={e}
            checked={selected.has(e.participantId)}
            onToggle={() => toggle(e.participantId)}
            actionLabel={actionLabel}
            onAction={() => onAction(e)}
          />
        ))}
      </ul>
    </div>
  );
}

type ExpenseRowProps = {
  item: ContactExpense;
  checked: boolean;
  onToggle: () => void;
  actionLabel: string;
  onAction: () => void;
};

function ExpenseRow({ item, checked, onToggle, actionLabel, onAction }: ExpenseRowProps) {
  const { expense } = item;
  const paid = item.status === 'PAID';
  const title = expense.description ?? expense.category.name;
  const date = formatDate(expense.expenseDate);
  return (
    // Phones (< 640px) get a compact row, so at least 4 fit above the action bar:
    // no category icon or status badge (the section header says Pending / Paid),
    // and the date, split method and paid date wrap together as one group.
    <li className={cn('flex items-start gap-3 py-3 first:pt-1 last:pb-0 max-sm:gap-2.5 max-sm:py-1.5', checked && 'bg-primary-soft/40')}>
      <input
        type="checkbox"
        className={cn(CHECKBOX, 'mt-3 max-sm:mt-0.5')}
        checked={checked}
        onChange={onToggle}
        aria-label={`Select ${title}, ${date}, ${formatMoney(item.shareAmount)}`}
      />
      <CategoryIcon category={expense.category} className="max-sm:hidden" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground" title={title}>
          {title}
        </p>
        <div className="max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-1.5">
          <p className="text-xs text-muted-foreground tabular-nums">
            {date} · {formatMoney(expense.amount)} total
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums max-sm:mt-0">
            <SplitMethodBadge method={expense.splitMethod} />
            {item.percentage !== null && `${item.percentage}%`}
          </p>
          {paid && item.settledAt && (
            <p className="text-xs text-muted-foreground">Paid {formatTimestampDate(item.settledAt)}</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 max-sm:gap-0">
        <span className="text-sm font-semibold text-foreground tabular-nums">{formatMoney(item.shareAmount)}</span>
        <span className="contents max-sm:hidden">
          <SettlementBadge status={item.status} />
        </span>
        <Button
          variant="ghost"
          size="sm"
          // ! because cn doesn't merge: these win over the sm size and ghost colour.
          className="-mr-2 h-7! px-2! text-xs! text-primary!"
          onClick={onAction}
          aria-label={`${actionLabel}: ${title}, ${date}, ${formatMoney(item.shareAmount)}`}
        >
          {actionLabel}
        </Button>
      </div>
    </li>
  );
}
