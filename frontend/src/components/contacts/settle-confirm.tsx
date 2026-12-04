'use client';

import { Alert, Button, Dialog } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import type { ContactSettlementInput, SettlementStatus } from '@/types';

/** One confirmed settlement: what is sent, and what the user is shown first. */
export type SettleRequest = {
  status: SettlementStatus;
  /** Always carries expectedCount / expectedTotal = count / total below. */
  input: ContactSettlementInput;
  count: number;
  total: number;
  /** What is being changed, e.g. "Team dinner (2 Dec 2026)" or "the 3 selected shares in 1 – 31 Oct 2026". */
  scope: string;
  /** Range over all dates: every pending share of the contact. */
  allPending?: boolean;
  /** The section the action started in, to return focus to afterwards. */
  from: 'pending' | 'paid';
};

type SettleConfirmProps = {
  request: SettleRequest | null;
  contactName: string;
  loading: boolean;
  error: string | null;
  /** After a 409/404 the counts shown are stale: only Close is offered. */
  stale: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

// The success token as a solid button. --card is the text colour: white on the
// dark green of light mode, dark slate on the light green of dark mode.
const SUCCESS_BUTTON = 'bg-success! font-semibold text-card! shadow-sm hover:bg-success/90!';

const shares = (n: number) => `${n} ${n === 1 ? 'share' : 'shares'}`;

/** "Are you sure?" for Mark as paid / Mark as pending, with count, total and scope. */
export function SettleConfirm({ request, contactName, loading, error, stale, onConfirm, onCancel }: SettleConfirmProps) {
  const paying = request?.status === 'PAID';
  const title = request
    ? request.allPending
      ? `Mark ALL pending shares as paid?`
      : `Mark ${shares(request.count)} as ${paying ? 'paid' : 'pending'}?`
    : 'Confirm';

  return (
    <Dialog open={request !== null} onClose={onCancel} title={title} dismissible={!loading}>
      {request && (
        <div className="flex flex-col gap-4 text-sm">
          <div className="rounded-xl border border-border bg-surface-2 px-4 py-3">
            <p className="text-muted-foreground">
              {request.allPending ? (
                <>
                  Every pending share for <span className="font-medium text-foreground">{contactName}</span>, across{' '}
                  <span className="font-medium text-foreground">all dates</span>:
                </>
              ) : (
                <>
                  {contactName}’s {request.count === 1 ? 'share' : 'shares'}: {request.scope}
                </>
              )}
            </p>
            <p className="mt-1 text-base font-semibold text-foreground tabular-nums">
              {shares(request.count)} · {formatMoney(request.total)}
            </p>
          </div>

          <p className="text-muted-foreground">
            {paying ? (
              <>
                {contactName} will owe you <span className="tabular-nums">{formatMoney(request.total)}</span> less.
              </>
            ) : (
              <>
                {contactName} will owe you <span className="tabular-nums">{formatMoney(request.total)}</span> more, and
                the <span className="font-medium text-foreground">paid date will be cleared</span>.
              </>
            )}{' '}
            Only {contactName}’s share changes; your own spending stays the same.
          </p>

          {error && <Alert variant="error">{error}</Alert>}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onCancel} disabled={loading}>
              {stale ? 'Close' : 'Cancel'}
            </Button>
            {!stale && (
              <Button
                variant={paying ? 'ghost' : 'secondary'}
                className={paying ? SUCCESS_BUTTON : undefined}
                onClick={onConfirm}
                loading={loading}
              >
                {paying ? 'Mark as paid' : 'Mark as pending'}
              </Button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
