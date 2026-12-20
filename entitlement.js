(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Entitlement = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PLAN_FREE = 'free';
  const PLAN_PRO = 'pro';

  // Free tier: cover-letter generations per calendar month. Each call to
  // generateCoverLetter (draft or regenerate) counts as one generation; the
  // follow-up gap/CV analyses ride along without extra charges.
  // null = unlimited — the extension is free while it finds users; set a
  // number to enable the freemium cap later (see issue #12).
  const FREE_MONTHLY_GENERATIONS = null;

  // Placeholder until the paid SaaS exists — the upgrade CTA points here for now.
  const PRO_UPGRADE_URL = 'https://github.com/adrianmikula/CoverLetterDrafter';

  function monthKey(date) {
    const d = date instanceof Date ? date : new Date(date || Date.now());
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  // Stored shape: { month: 'YYYY-MM', generations: n }. Anything else is
  // treated as a fresh month with zero usage.
  function normalizeUsage(raw, now) {
    const current = monthKey(now);
    if (!raw || typeof raw !== 'object') {
      return { month: current, generations: 0 };
    }
    const count = Number(raw.generations);
    const generations = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
    if (raw.month === current) {
      return { month: current, generations };
    }
    return { month: current, generations: 0 };
  }

  function getPlan(profile) {
    return profile && profile.plan === PLAN_PRO ? PLAN_PRO : PLAN_FREE;
  }

  // Returns { plan, month, used, limit, remaining, allowed }.
  // limit/remaining are null when unlimited (Pro, or Free pre-monetization).
  function usageStatus(profile, usage, now) {
    const plan = getPlan(profile);
    const normalized = normalizeUsage(usage, now);
    if (plan === PLAN_PRO || FREE_MONTHLY_GENERATIONS === null) {
      return {
        plan,
        month: normalized.month,
        used: normalized.generations,
        limit: null,
        remaining: null,
        allowed: true,
      };
    }
    const remaining = Math.max(0, FREE_MONTHLY_GENERATIONS - normalized.generations);
    return {
      plan,
      month: normalized.month,
      used: normalized.generations,
      limit: FREE_MONTHLY_GENERATIONS,
      remaining,
      allowed: remaining > 0,
    };
  }

  function recordGeneration(usage, now) {
    const normalized = normalizeUsage(usage, now);
    return { month: normalized.month, generations: normalized.generations + 1 };
  }

  return {
    PLAN_FREE,
    PLAN_PRO,
    FREE_MONTHLY_GENERATIONS,
    PRO_UPGRADE_URL,
    monthKey,
    normalizeUsage,
    getPlan,
    usageStatus,
    recordGeneration,
  };
});
