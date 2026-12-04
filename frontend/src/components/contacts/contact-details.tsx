'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { HTMLAttributes, SyntheticEvent } from 'react';
import { Alert, Button, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { CheckIcon, ReceiptIcon } from '@/components/icons';
import { useApi } from '@/hooks/use-api';
import { ApiError, contactsApi } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatMoney } from '@/lib/format';
import { fromPaise, toPaise } from '@/lib/split';
import type { Contact, ContactExpense, ContactExpenses, DateRange } from '@/types';
import { ContactHistoryFilters, isFiltered, periodLabel } from './contact-history-filters';
import { SettleConfirm, type SettleRequest } from './settle-confirm';
import { ExpenseRows, SettlementSection } from './settlement-section';

type ContactDetailsProps = {
  contact: Contact;
  onClose: () => void;
  /** Called after shares were marked paid or pending (the contacts list shows owesYou). */
  onChanged?: () => void;
};

/** Same cap as the API (MAX_SETTLEMENT_IDS). */
export const MAX_SELECTED = 500;

type Section = 'pending' | 'paid';
type Selection = Record<Section, Set<string>>;
const noSelection = (): Selection => ({ pending: new Set(), paid: new Set() });

const sharesText = (n: number) => `${n} ${n === 1 ? 'share' : 'shares'}`;
// Display and expected totals of selected rows, added in paise.
const totalOf = (rows: ContactExpense[]) => fromPaise(rows.reduce((sum, r) => sum + toPaise(r.shareAmount), 0));

// Stops a nested dialog's synthetic "cancel" (Escape) from reaching outer dialogs.
const stopCancel = { onCancel: (e: SyntheticEvent) => e.stopPropagation() } as HTMLAttributes<HTMLDivElement>;

const CHANGED_MESSAGE =
  'These shares changed since they were shown (for example in another tab), so nothing was changed. The list has been refreshed: check it and try again.';

/**
 * Classes for the Dialog that hosts ContactDetails: wider, at most 90% of the
 * viewport tall, and its body turned into a flex column so only the sections
 * scroll while the filters, totals and Close stay in view. The child
 * selectors follow Dialog's markup (dialog > div > [header, body]); Dialog
 * itself is unchanged.
 */
export const CONTACT_DETAILS_DIALOG_CLASS = cn(
  'max-w-2xl! max-h-[90dvh] overflow-hidden open:flex open:flex-col',
  '[&>div]:flex [&>div]:min-h-0 [&>div]:flex-1 [&>div]:flex-col',
  '[&>div>div:last-child]:flex [&>div>div:last-child]:min-h-0 [&>div>div:last-child]:flex-1 [&>div>div:last-child]:flex-col',
  // Phones (< 640px): the whole viewport, edge to edge, with tighter padding,
  // so the list keeps room for at least 4 rows under the filters and action bar.
  'max-sm:m-0 max-sm:h-dvh max-sm:max-h-dvh! max-sm:w-full! max-sm:max-w-none! max-sm:rounded-none! max-sm:border-0',
  'max-sm:[&>div]:p-4! max-sm:[&>div>div:last-child]:mt-3!',
  // Phones: no description line under the title, and room on the right of the
  // title for Close, which moves up there (see ContactDetails).
  'max-sm:[&>div>div:first-child_p]:hidden max-sm:[&>div>div:first-child]:pr-24',
);

// A contact's split expenses with their share of each, optionally filtered by
// expense date. Every amount and total comes from the API as-is; nothing is
// summed or recalculated here.
export function ContactDetails({ contact, onClose, onChanged }: ContactDetailsProps) {
  const [range, setRange] = useState<DateRange>({});
  // Pending starts open, Paid collapsed; both stay as the user left them when the filter changes.
  const [open, setOpen] = useState({ pending: true, paid: false });
  // Pending and paid selections are separate, and cleared when the filter changes.
  const [selection, setSelection] = useState<Selection>(noSelection);
  const [request, setRequest] = useState<SettleRequest | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const pendingHeader = useRef<HTMLButtonElement>(null);
  const paidHeader = useRef<HTMLButtonElement>(null);
  const idPrefix = useId();

  const details = useApi(() => contactsApi.expenses(contact.id, range), [contact.id, range.from, range.to]);
  const data = details.data;
  const onRangeChange = useCallback((next: DateRange) => {
    setRange(next);
    setSelection(noSelection());
  }, []);

  // Labels describe the data on screen (the filter the API applied), not a
  // filter that is still loading.
  const shownRange: DateRange = data ? { from: data.filter.from ?? undefined, to: data.filter.to ?? undefined } : {};
  const filtered = isFiltered(shownRange);
  const period = periodLabel(shownRange);
  // The API sorts newest first; splitting by status keeps that order.
  const pending = data?.expenses.filter((e) => e.status === 'PENDING') ?? [];
  const paid = data?.expenses.filter((e) => e.status === 'PAID') ?? [];
  const neverSplit = data !== undefined && !filtered && data.expenses.length === 0;
  const rows: Record<Section, ContactExpense[]> = { pending, paid };
  const selectedRows = (section: Section) => rows[section].filter((e) => selection[section].has(e.participantId));

  // Focus goes back to the header of the section the action started in: its
  // trigger (a row or the selection bar) may be gone after the refresh. It is
  // moved once the confirmation has closed (in the effect below), because the
  // native close() itself puts focus back on the trigger first.
  const focusAfterClose = useRef<Section | null>(null);
  const focusSection = (section: Section) => {
    focusAfterClose.current = section;
  };
  useEffect(() => {
    // Runs after the confirmation's own effect (a child) has closed it.
    if (request !== null || !focusAfterClose.current) return;
    (focusAfterClose.current === 'pending' ? pendingHeader : paidHeader).current?.focus();
    focusAfterClose.current = null;
  }, [request]);

  function ask(next: SettleRequest) {
    setSaveError(null);
    setStale(false);
    setRequest(next);
  }

  const askOne = (item: ContactExpense) =>
    ask({
      status: item.status === 'PENDING' ? 'PAID' : 'PENDING',
      input: {
        status: item.status === 'PENDING' ? 'PAID' : 'PENDING',
        participantIds: [item.participantId],
        expectedCount: 1,
        expectedTotal: item.shareAmount,
      },
      count: 1,
      total: item.shareAmount,
      scope: `${item.expense.description ?? item.expense.category.name} (${formatDate(item.expense.expenseDate)})`,
      from: item.status === 'PENDING' ? 'pending' : 'paid',
    });

  function askSelected(section: Section) {
    const chosen = selectedRows(section);
    const total = totalOf(chosen);
    const status = section === 'pending' ? 'PAID' : 'PENDING';
    ask({
      status,
      input: { status, participantIds: chosen.map((e) => e.participantId), expectedCount: chosen.length, expectedTotal: total },
      count: chosen.length,
      total,
      scope: `the ${chosen.length} selected ${filtered ? `in ${period}` : ''}`.trim(),
      from: section,
    });
  }

  function askRange() {
    if (!data) return;
    ask({
      status: 'PAID',
      // The filter the API applied to what is on screen, so count and total match.
      input: {
        status: 'PAID',
        range: shownRange,
        expectedCount: data.summary.pendingCount,
        expectedTotal: data.summary.pendingTotal,
      },
      count: data.summary.pendingCount,
      total: data.summary.pendingTotal,
      scope: `every pending share with an expense date in ${period}`,
      allPending: !filtered,
      from: 'pending',
    });
  }

  async function confirm() {
    if (!request) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await contactsApi.settle(contact.id, request.input);
      const done = request.status === 'PAID' ? 'marked as paid' : 'marked as pending';
      setAnnouncement(
        result.updated.count > 0
          ? `${sharesText(result.updated.count)} ${done} · ${formatMoney(result.updated.total)}`
          : `Nothing changed: ${result.skipped.count === 1 ? 'it was' : 'they were'} already ${done.replace('marked as ', '')}.`,
      );
      setRequest(null);
      setSelection(noSelection());
      details.reload();
      onChanged?.();
      focusSection(request.from);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        // The counts in the confirmation are out of date: refresh, start over.
        setSaveError(CHANGED_MESSAGE);
        setStale(true);
        setSelection(noSelection());
        details.reload();
        onChanged?.();
      } else {
        setSaveError(err instanceof Error ? err.message : 'Something went wrong');
      }
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    const from = request?.from;
    setRequest(null);
    // After a stale error the trigger may be gone; otherwise the dialog puts focus back on it.
    if (stale && from) focusSection(from);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 max-sm:gap-3">
      {details.loading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-16 w-full" />
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : details.error && !data ? (
        <ErrorState message={details.error.message} onRetry={details.reload} retrying={details.refreshing} />
      ) : neverSplit ? (
        <EmptyState
          icon={<ReceiptIcon />}
          title="No split expenses"
          description={`${contact.name} isn’t part of any split expense yet. Add them to a split from the Expenses page.`}
        />
      ) : (
        data && (
          <>
            {/* Stays in view while the sections below scroll. */}
            <div className="flex shrink-0 flex-col gap-4 max-sm:gap-3">
              <ContactHistoryFilters range={range} onChange={onRangeChange} idPrefix={idPrefix} />

              <div className="flex flex-col gap-2">
                <dl className="grid grid-cols-3 gap-2">
                  <Stat label={filtered ? 'Pending in period' : 'Pending'} value={formatMoney(data.summary.pendingTotal)} strong />
                  <Stat label={filtered ? 'Settled in period' : 'Settled'} value={formatMoney(data.summary.settledTotal)} />
                  <Stat label={filtered ? 'Share in period' : 'Total share'} value={formatMoney(data.summary.shareTotal)} />
                </dl>
                <Explanation contactName={contact.name} filtered={filtered} period={period} data={data} />
              </div>

              {details.error && (
                <Alert variant="error">
                  Couldn’t load {periodLabel(range)}: {details.error.message}{' '}
                  <button type="button" onClick={details.reload} className="font-medium underline underline-offset-2">
                    Try again
                  </button>
                </Alert>
              )}
            </div>

            {/* The only part that scrolls. aria-busy while a new filter loads (old data stays, dimmed). */}
            <div
              className={cn(
                // relative: keeps absolutely positioned sr-only text inside this scroller,
                // so it can't stretch (and scroll) the dialog itself.
                'relative -mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 pb-1 transition-opacity',
                details.refreshing && 'opacity-60',
              )}
              aria-busy={details.refreshing || undefined}
            >
              <SettlementSection
                label="Pending"
                count={data.summary.pendingCount}
                total={data.summary.pendingTotal}
                open={open.pending}
                onToggle={() => setOpen((o) => ({ ...o, pending: !o.pending }))}
                headerRef={pendingHeader}
              >
                <ExpenseRows
                  expenses={pending}
                  empty={filtered ? `No pending shares in ${period}.` : 'Nothing pending: all settled up.'}
                  selected={selection.pending}
                  onSelectedChange={(next) => setSelection((s) => ({ ...s, pending: next }))}
                  actionLabel="Mark as paid"
                  onAction={askOne}
                  selectAllLabel={filtered ? `pending shares in ${period}` : 'pending shares'}
                />
              </SettlementSection>
              <SettlementSection
                label="Paid"
                count={data.summary.settledCount}
                total={data.summary.settledTotal}
                open={open.paid}
                onToggle={() => setOpen((o) => ({ ...o, paid: !o.paid }))}
                headerRef={paidHeader}
              >
                <ExpenseRows
                  expenses={paid}
                  empty={filtered ? `No paid shares in ${period}.` : 'Nothing paid back yet.'}
                  selected={selection.paid}
                  onSelectedChange={(next) => setSelection((s) => ({ ...s, paid: next }))}
                  actionLabel="Mark as pending"
                  onAction={askOne}
                  selectAllLabel={filtered ? `paid shares in ${period}` : 'paid shares'}
                />
              </SettlementSection>
            </div>
          </>
        )
      )}

      {/* Action bar: stays in view below the scrolling list. */}
      <div className="flex shrink-0 flex-col gap-3 border-t border-border pt-3 max-sm:gap-2">
        {data && !neverSplit && (
          <>
            {(['pending', 'paid'] as const).map((section) =>
              selection[section].size > 0 ? (
                <SelectionBar
                  key={section}
                  section={section}
                  rows={selectedRows(section)}
                  onClear={() => setSelection((s) => ({ ...s, [section]: new Set() }))}
                  onAct={() => askSelected(section)}
                />
              ) : null,
            )}
            {selection.pending.size === 0 && selection.paid.size === 0 && (
              <RangeBar
                count={data.summary.pendingCount}
                total={data.summary.pendingTotal}
                filtered={filtered}
                period={period}
                disabled={details.refreshing}
                onAct={askRange}
              />
            )}
          </>
        )}
        {/* On phones Close sits top right, beside the title (the dialog is
            positioned, so absolute is relative to it), which saves a row for
            the list; the empty status line then takes no space (-mt-2 undoes
            the gap). Close stays last in the tab order. */}
        <div className={cn('flex items-center justify-between gap-3', !announcement && 'max-sm:-mt-2')}>
          {/* Announces the result of each action; always present so screen readers pick up changes. */}
          <p role="status" aria-live="polite" className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-success">
            {announcement && <CheckIcon className="size-4 shrink-0" />}
            <span className="min-w-0">{announcement}</span>
          </p>
          <Button variant="secondary" onClick={onClose} className="shrink-0 max-sm:absolute max-sm:top-3 max-sm:right-4">
            Close
          </Button>
        </div>
      </div>

      {/* The confirmation is a dialog inside this dialog's React tree, and React
          passes its Escape ("cancel") event up to the outer Dialog too, which
          would close both. Stop it here so Escape closes only the confirmation.
          React's types only list onCancel for <dialog>, hence the spread. */}
      <div className="contents" {...stopCancel}>
        <SettleConfirm
          request={request}
          contactName={contact.name}
          loading={saving}
          error={saveError}
          stale={stale}
          onConfirm={confirm}
          onCancel={cancel}
        />
      </div>
    </div>
  );
}

function SelectionBar({
  section,
  rows,
  onClear,
  onAct,
}: {
  section: Section;
  rows: ContactExpense[];
  onClear: () => void;
  onAct: () => void;
}) {
  const id = useId();
  const tooMany = rows.length > MAX_SELECTED;
  const paying = section === 'pending';
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-primary/40 bg-primary-soft px-3 py-2.5 max-sm:gap-1.5 max-sm:py-2 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p id={`${id}-summary`} className="text-sm font-semibold text-foreground tabular-nums">
          {rows.length} {paying ? 'pending' : 'paid'} selected · {formatMoney(totalOf(rows))}
        </p>
        {tooMany && (
          // Not muted: muted text on the lime selection bar is only 4.1:1 in dark.
          <p id={`${id}-hint`} className="text-xs text-foreground">
            You can change up to {MAX_SELECTED} shares at once.{' '}
            {paying ? 'Use “Mark all pending as paid” for more: clear the selection to see it.' : 'Narrow the date filter.'}
          </p>
        )}
      </div>
      {/* Wraps on phones: "Mark selected as pending" doesn't fit beside Clear at 390px. */}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear selection
        </Button>
        <Button
          variant={paying ? 'primary' : 'secondary'}
          size="sm"
          onClick={onAct}
          disabled={tooMany}
          aria-describedby={`${id}-summary${tooMany ? ` ${id}-hint` : ''}`}
        >
          {paying ? 'Mark selected as paid' : 'Mark selected as pending'}
        </Button>
      </div>
    </div>
  );
}

function RangeBar({
  count,
  total,
  filtered,
  period,
  disabled,
  onAct,
}: {
  count: number;
  total: number;
  filtered: boolean;
  period: string;
  disabled: boolean;
  onAct: () => void;
}) {
  const id = useId();
  const none = count === 0;
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <p id={id} className="min-w-0 flex-1 text-xs text-muted-foreground tabular-nums">
        {none ? (
          filtered ? (
            'No pending shares in this range.'
          ) : (
            'No pending shares.'
          )
        ) : filtered ? (
          <>
            {sharesText(count)} pending in <span className="font-medium text-foreground">{period}</span> ·{' '}
            {formatMoney(total)}
          </>
        ) : (
          <>
            <span className="font-medium text-foreground">All</span> pending shares for this contact (all dates):{' '}
            {sharesText(count)} · {formatMoney(total)}
          </>
        )}
      </p>
      <Button
        variant="secondary"
        size="sm"
        onClick={onAct}
        disabled={none || disabled}
        aria-describedby={id}
        className="h-auto! min-h-8 py-1.5 whitespace-normal! text-left sm:text-center"
      >
        {none ? 'Nothing to mark as paid' : filtered ? `Mark all pending in ${period} as paid` : 'Mark ALL pending as paid'}
      </Button>
    </div>
  );
}

function Explanation({
  contactName,
  filtered,
  period,
  data,
}: {
  contactName: string;
  filtered: boolean;
  period: string;
  data: ContactExpenses;
}) {
  const count = data.expenses.length;
  const expenses = `${count} ${count === 1 ? 'expense' : 'expenses'}`;
  return (
    <p className="text-xs text-muted-foreground" aria-live="polite">
      {filtered ? (
        <>
          <span className="font-medium text-foreground">{period}</span>: {expenses} totalling{' '}
          <span className="tabular-nums">{formatMoney(data.summary.expensesTotal)}</span>. Across all dates,{' '}
          {contactName} owes you <span className="tabular-nums">{formatMoney(data.contact.owesYou)}</span>.
        </>
      ) : (
        <>
          All time: {expenses} totalling <span className="tabular-nums">{formatMoney(data.summary.expensesTotal)}</span>.
        </>
      )}{' '}
      Only {contactName}’s share is counted, never yours.
    </p>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface-2 px-3 py-2.5 max-sm:py-1.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={strong ? 'truncate text-sm font-semibold text-foreground tabular-nums' : 'truncate text-sm text-foreground tabular-nums'}>
        {value}
      </dd>
    </div>
  );
}
