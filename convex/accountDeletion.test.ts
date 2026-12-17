import assert from 'node:assert/strict';
import test from 'node:test';
import { createCtx, createDb, handlerOf, type Tables } from '../tests/support/convexFakeDb';
import { accountDeletionCheck } from './users';

const check = handlerOf(accountDeletionCheck);
const clear = { walletMoney: false, paymentInProgress: false, openOrders: false };
const id = 'users|a';

function read(tables: Tables, subject: string | null = 'a') {
  const db = createDb({
    users: [
      { _id: id, clerkId: 'a', isBanned: true },
      { _id: 'users|b', clerkId: 'b' },
    ],
    ...tables,
  });
  return check(createCtx(db, subject), {});
}

test('deletion checks only the verified subject, including banned accounts', async () => {
  await assert.rejects(read({}, null), /Unauthenticated/);
  const tables = {
    wallets: [{ _id: 'w', userId: id, balance: 1 }],
    paymentOperations: [{ _id: 'p', ownerId: id, status: 'unknown' }],
    orders: [{ _id: 'o', sellerId: id, status: 'paid' }],
  };
  assert.deepEqual(await read(tables), { walletMoney: true, paymentInProgress: true, openOrders: true });
  for (const subject of ['b', 'missing']) {
    assert.deepEqual(await read(tables, subject), clear);
  }
});

test('wallet funds, legacy transactions and operation states', async () => {
  for (const field of ['balance', 'pendingBalance']) {
    for (const amount of [0, 1]) {
      assert.deepEqual(await read({ wallets: [{ _id: 'w', userId: id, [field]: amount }] }), {
        ...clear,
        walletMoney: amount > 0,
      });
    }
  }
  for (const status of ['pending', 'processing', 'successful', 'failed', 'cancelled', 'refunded']) {
    assert.deepEqual(await read({ transactions: [{ _id: 't', userId: id, status }] }), {
      ...clear,
      paymentInProgress: ['pending', 'processing'].includes(status),
    });
  }
  for (const [status, extra, paymentInProgress] of [
    ['reserved', {}, true],
    ['attempted', {}, true],
    ['unknown', {}, true],
    ['failed', {}, false],
    ['cancelled', {}, false],
    ['failed', { reviewNeeded: true }, true],
    ['succeeded', {}, true],
    ['succeeded', { accounting: { kind: 'topup_credit', appliedAt: 1 } }, false],
    ['succeeded', { kind: 'withdrawal_transfer', accounting: { kind: 'withdrawal_reversed', appliedAt: 1 } }, true],
    ['succeeded', { kind: 'withdrawal_transfer', accounting: { kind: 'withdrawal_completed', appliedAt: 1 } }, false],
    ['succeeded', { kind: 'checkout_collection', accounting: { kind: 'checkout_captured', appliedAt: 1 } }, false],
    ['succeeded', { kind: 'wallet_purchase', accountingAppliedAt: 1, walletTransactionId: 'ledger' }, false],
  ] as const) {
    assert.deepEqual(
      await read({ paymentOperations: [{ _id: 'p', ownerId: id, kind: 'top_up_collection', status, ...extra }] }),
      { ...clear, paymentInProgress },
    );
  }
});

test('either party is blocked only for open orders, returns and disputes', async () => {
  for (const [table, active, closed] of [
    [
      'orders',
      ['paid', 'processing', 'shipped', 'delivered', 'disputed'],
      ['pending_payment', 'completed', 'cancelled'],
    ],
    ['returnRequests', ['requested', 'approved', 'in_transit', 'received'], ['rejected', 'refunded', 'closed']],
    ['disputes', ['open', 'in_discussion', 'moderator_review'], ['resolved', 'closed']],
  ] as const) {
    for (const field of ['buyerId', 'sellerId']) {
      for (const status of [...active, ...closed]) {
        const rows = { [table]: [{ _id: 'row', [field]: id, status }] };
        assert.deepEqual(await read(rows), { ...clear, openOrders: active.some((value) => value === status) });
        assert.deepEqual(await read(rows, 'b'), clear);
      }
    }
  }
});

for (const source of ['withdrawal_mobile_money', 'withdrawal_bank']) {
  test(`only the owner's pending withdrawal debit blocks deletion for ${source}`, async () => {
    const debit = { _id: 'd', userId: id, type: 'debit', source, status: 'pending' };
    const ignored = [
      { ...debit, _id: 'a', status: 'completed' },
      { ...debit, _id: 'b', status: 'failed' },
      { ...debit, _id: 'c', source: 'purchase' },
      { ...debit, _id: 'e', type: 'credit' },
    ];
    assert.deepEqual(await read({ walletTransactions: ignored }), clear);
    const tables = { walletTransactions: [...ignored, debit] };
    assert.deepEqual(await read(tables, 'b'), clear);
    assert.deepEqual(await read(tables), { ...clear, paymentInProgress: true });
  });
}
