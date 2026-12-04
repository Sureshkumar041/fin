import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SettlementStatus } from '../entities/expense-participant.entity';
import { HttpError } from '../utils/http-error';
import { contactExpensesQuerySchema, MAX_SETTLEMENT_IDS, settlementSchema } from '../validators/contact.validator';
import { planSettlement, summarizeShares } from './contact.service';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, status: SettlementStatus, shareAmount: number) => ({ id: id(n), status, shareAmount });

const httpStatus = (status: number) => (err: unknown) => err instanceof HttpError && err.status === status;

describe('summarizeShares', () => {
  it('sums pending and paid shares in paise, without floating-point drift', () => {
    const s = summarizeShares([
      { status: 'PENDING', shareAmount: 0.1, expense: { amount: 0.3 } },
      { status: 'PENDING', shareAmount: 0.2, expense: { amount: 0.6 } },
      { status: 'PAID', shareAmount: 100.05, expense: { amount: 300.15 } },
    ]);
    assert.deepEqual(s, {
      pendingTotal: 0.3,
      settledTotal: 100.05,
      shareTotal: 100.35,
      expensesTotal: 301.05,
      pendingCount: 2,
      settledCount: 1,
    });
  });

  it('is all zeros for no shares (e.g. a filter with no results)', () => {
    assert.deepEqual(summarizeShares([]), {
      pendingTotal: 0,
      settledTotal: 0,
      shareTotal: 0,
      expensesTotal: 0,
      pendingCount: 0,
      settledCount: 0,
    });
  });
});

describe('planSettlement', () => {
  const rows = [row(1, 'PENDING', 120.5), row(2, 'PENDING', 79.5), row(3, 'PAID', 40)];

  it('changes only the shares not already in the target status', () => {
    const plan = planSettlement(rows, 'PAID');
    assert.deepEqual(plan.change.map((r) => r.id), [id(1), id(2)]);
    assert.deepEqual(plan.updated, { count: 2, total: 200 });
    assert.deepEqual(plan.skipped, { count: 1, total: 40 });
  });

  it('works the other way round for undo', () => {
    const plan = planSettlement(rows, 'PENDING');
    assert.deepEqual(plan.change.map((r) => r.id), [id(3)]);
    assert.deepEqual(plan.updated, { count: 1, total: 40 });
  });

  it('is a no-op when everything already has the status (idempotent repeat)', () => {
    const plan = planSettlement([row(1, 'PAID', 10), row(2, 'PAID', 5)], 'PAID', [id(1), id(2)]);
    assert.deepEqual(plan.change, []);
    assert.deepEqual(plan.updated, { count: 0, total: 0 });
    assert.deepEqual(plan.skipped, { count: 2, total: 15 });
  });

  it('is a no-op for an empty range', () => {
    const plan = planSettlement([], 'PAID', undefined, { count: 0, total: 0 });
    assert.deepEqual(plan.updated, { count: 0, total: 0 });
  });

  it('404s when any requested id was not found, the same for missing, other contact and other user', () => {
    // The repository returns only this contact's rows on this user's expenses,
    // so all three cases reach here as "fewer rows than ids".
    assert.throws(() => planSettlement([rows[0]], 'PAID', [id(1), id(99)]), httpStatus(404));
    assert.throws(() => planSettlement([], 'PAID', [id(99)]), httpStatus(404));
  });

  it('404 message does not depend on why an id was not found', () => {
    const messageFor = (fn: () => unknown) => {
      try {
        fn();
      } catch (err) {
        return (err as HttpError).message;
      }
    };
    assert.equal(
      messageFor(() => planSettlement([], 'PAID', [id(7)])),
      messageFor(() => planSettlement([rows[0]], 'PAID', [id(1), id(8)])),
    );
  });

  it('409s when the confirmed count or total no longer matches', () => {
    assert.throws(() => planSettlement(rows, 'PAID', undefined, { count: 3 }), httpStatus(409));
    assert.throws(() => planSettlement(rows, 'PAID', undefined, { total: 199.99 }), httpStatus(409));
    // Matching expectations pass; 0.1 + 0.2 style sums are compared in paise.
    const tiny = [row(1, 'PENDING', 0.1), row(2, 'PENDING', 0.2)];
    assert.equal(planSettlement(tiny, 'PAID', undefined, { count: 2, total: 0.3 }).updated.total, 0.3);
  });
});

describe('settlementSchema', () => {
  const parse = (body: unknown) => settlementSchema.safeParse(body);

  const confirmed = { expectedCount: 2, expectedTotal: 150.5 };

  it('accepts ids, a date range, and an all-dates range', () => {
    assert.ok(parse({ status: 'PAID', participantIds: [id(1)] }).success);
    assert.ok(parse({ status: 'PAID', participantIds: [id(1)], ...confirmed }).success);
    assert.ok(parse({ status: 'PAID', range: { from: '2026-10-01', to: '2026-10-31' }, ...confirmed }).success);
    assert.ok(parse({ status: 'PENDING', range: {}, expectedCount: 0, expectedTotal: 0 }).success);
  });

  it('requires expectedCount and expectedTotal with range, including range: {}', () => {
    const errorsFor = (body: unknown) => {
      const result = parse(body);
      assert.ok(!result.success);
      return result.error.issues.map((i) => i.path.join('.'));
    };
    assert.deepEqual(errorsFor({ status: 'PAID', range: {} }), ['expectedCount', 'expectedTotal']);
    assert.deepEqual(errorsFor({ status: 'PAID', range: { from: '2026-10-01' }, expectedCount: 1 }), ['expectedTotal']);
    assert.deepEqual(errorsFor({ status: 'PENDING', range: {}, expectedTotal: 0 }), ['expectedCount']);
  });

  it('requires exactly one selector, so an empty body never means "all"', () => {
    assert.ok(!parse({ status: 'PAID' }).success);
    assert.ok(!parse({ status: 'PAID', participantIds: [id(1)], range: {} }).success);
  });

  it('rejects bad statuses, ids, duplicates, too many ids and reversed ranges', () => {
    assert.ok(!parse({ status: 'SETTLED', participantIds: [id(1)] }).success);
    assert.ok(!parse({ status: 'PAID', participantIds: [] }).success);
    assert.ok(!parse({ status: 'PAID', participantIds: ['not-a-uuid'] }).success);
    assert.ok(!parse({ status: 'PAID', participantIds: [id(1), id(1)] }).success);
    const tooMany = Array.from({ length: MAX_SETTLEMENT_IDS + 1 }, (_, i) => id(i));
    assert.ok(!parse({ status: 'PAID', participantIds: tooMany }).success);
    assert.ok(parse({ status: 'PAID', participantIds: tooMany.slice(1) }).success);
    assert.ok(!parse({ status: 'PAID', range: { from: '2026-11-01', to: '2026-10-31' }, ...confirmed }).success);
    assert.ok(!parse({ status: 'PAID', range: { from: '2026-02-30' }, ...confirmed }).success);
  });

  it('rejects bad expectations', () => {
    assert.ok(!parse({ status: 'PAID', range: {}, expectedCount: -1, expectedTotal: 0 }).success);
    assert.ok(!parse({ status: 'PAID', range: {}, expectedCount: 1.5, expectedTotal: 0 }).success);
    assert.ok(!parse({ status: 'PAID', range: {}, expectedCount: 1, expectedTotal: 1.234 }).success);
  });
});

describe('contactExpensesQuerySchema', () => {
  it('accepts no filter, one side, or an inclusive range (same day allowed)', () => {
    assert.ok(contactExpensesQuerySchema.safeParse({}).success);
    assert.ok(contactExpensesQuerySchema.safeParse({ to: '2026-10-31' }).success);
    assert.ok(contactExpensesQuerySchema.safeParse({ from: '2026-10-31', to: '2026-10-31' }).success);
  });

  it('rejects from after to and invalid dates', () => {
    assert.ok(!contactExpensesQuerySchema.safeParse({ from: '2026-11-01', to: '2026-10-31' }).success);
    assert.ok(!contactExpensesQuerySchema.safeParse({ from: '01-10-2026' }).success);
  });
});
