'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Entitlement = require('../entitlement.js');

const NOW = new Date(2026, 11, 19); // Dec 19 2026 local
const NEXT_MONTH = new Date(2027, 0, 5); // Jan 5 2027 local

// ---- monthKey ----

test('monthKey formats YYYY-MM', () => {
  assert.equal(Entitlement.monthKey(NOW), '2026-12');
  assert.equal(Entitlement.monthKey(NEXT_MONTH), '2027-01');
});

// ---- normalizeUsage ----

test('normalizeUsage returns fresh month for missing/invalid raw', () => {
  assert.deepEqual(Entitlement.normalizeUsage(null, NOW), { month: '2026-12', generations: 0 });
  assert.deepEqual(Entitlement.normalizeUsage('junk', NOW), { month: '2026-12', generations: 0 });
  assert.deepEqual(Entitlement.normalizeUsage({}, NOW), { month: '2026-12', generations: 0 });
});

test('normalizeUsage keeps same-month count', () => {
  const raw = { month: '2026-12', generations: 4 };
  assert.deepEqual(Entitlement.normalizeUsage(raw, NOW), { month: '2026-12', generations: 4 });
});

test('normalizeUsage resets count on month rollover', () => {
  const raw = { month: '2026-12', generations: 10 };
  assert.deepEqual(Entitlement.normalizeUsage(raw, NEXT_MONTH), { month: '2027-01', generations: 0 });
});

test('normalizeUsage sanitizes bad generation counts', () => {
  assert.equal(Entitlement.normalizeUsage({ month: '2026-12', generations: -3 }, NOW).generations, 0);
  assert.equal(Entitlement.normalizeUsage({ month: '2026-12', generations: 'x' }, NOW).generations, 0);
  assert.equal(Entitlement.normalizeUsage({ month: '2026-12', generations: 2.9 }, NOW).generations, 2);
});

// ---- getPlan ----

test('getPlan returns pro only for explicit pro flag', () => {
  assert.equal(Entitlement.getPlan({ plan: 'pro' }), 'pro');
  assert.equal(Entitlement.getPlan({ plan: 'free' }), 'free');
  assert.equal(Entitlement.getPlan({}), 'free');
  assert.equal(Entitlement.getPlan(null), 'free');
});

// ---- usageStatus ----
// FREE_MONTHLY_GENERATIONS is currently null (unlimited pre-monetization),
// so Free and Pro both report limit/remaining null. When the cap is enabled
// these tests need updating alongside the constant.

test('usageStatus is unlimited on the free plan pre-monetization', () => {
  const status = Entitlement.usageStatus({}, { month: '2026-12', generations: 500 }, NOW);
  assert.deepEqual(status, {
    plan: 'free',
    month: '2026-12',
    used: 500,
    limit: null,
    remaining: null,
    allowed: true,
  });
});

test('usageStatus is unlimited for pro regardless of usage', () => {
  const status = Entitlement.usageStatus(
    { plan: 'pro' },
    { month: '2026-12', generations: 500 },
    NOW
  );
  assert.equal(status.plan, 'pro');
  assert.equal(status.limit, null);
  assert.equal(status.remaining, null);
  assert.equal(status.allowed, true);
});

// ---- recordGeneration ----

test('recordGeneration increments within the same month', () => {
  const next = Entitlement.recordGeneration({ month: '2026-12', generations: 4 }, NOW);
  assert.deepEqual(next, { month: '2026-12', generations: 5 });
});

test('recordGeneration starts a fresh count in a new month', () => {
  const next = Entitlement.recordGeneration({ month: '2026-12', generations: 10 }, NEXT_MONTH);
  assert.deepEqual(next, { month: '2027-01', generations: 1 });
});
