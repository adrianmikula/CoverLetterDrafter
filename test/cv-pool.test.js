'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseTags,
  defaultLabelFromName,
  normalizeCvPool,
  replaceCvVersion,
  selectCvForJob,
  analyzeCvDeterministic,
} = require('../cv-pool.js');

test('parseTags normalizes, deduplicates, and ignores blanks', () => {
  assert.deepEqual(
    parseTags(' Java, Spring , java, , Microservices , '),
    ['java', 'spring', 'microservices']
  );
  assert.deepEqual(parseTags([' K8s ', 'k8s', '']), ['k8s']);
  assert.deepEqual(parseTags(null), []);
});

test('defaultLabelFromName strips extension and replaces separators', () => {
  assert.equal(defaultLabelFromName('java_backend-cv.pdf'), 'java backend cv');
  assert.equal(defaultLabelFromName(''), 'Default CV');
});

test('normalizeCvPool migrates legacy profile.cv transparently', () => {
  const pool = normalizeCvPool({
    cv: { name: 'senior-resume.pdf', text: 'Jane Doe — 10 years backend.' },
  });
  assert.equal(pool.length, 1);
  assert.equal(pool[0].id, 'legacy-cv');
  assert.equal(pool[0].label, 'senior resume');
  assert.equal(pool[0].name, 'senior-resume.pdf');
  assert.equal(pool[0].version, 1);
  assert.deepEqual(pool[0].tags, []);
});

test('normalizeCvPool prefers non-empty cvPool and filters blank entries', () => {
  const pool = normalizeCvPool({
    cv: { name: 'old.txt', text: 'ignored' },
    cvPool: [
      { id: 'c1', label: 'Backend', tags: 'java, kafka', name: 'be.pdf', text: 'Java Dev', version: 2 },
      { id: 'c2', label: 'Empty', text: '   ' },
    ],
  });
  assert.equal(pool.length, 1);
  assert.equal(pool[0].id, 'c1');
  assert.deepEqual(pool[0].tags, ['java', 'kafka']);
  assert.equal(pool[0].version, 2);
});

test('replaceCvVersion replaces old text, bumps version, and preserves metadata', () => {
  const initial = [
    {
      id: 'be-1',
      label: 'Java Backend',
      tags: ['java', 'spring'],
      name: 'cv-v1.pdf',
      text: 'Old version text',
      version: 1,
      updatedAt: 100,
    },
  ];
  const updated = replaceCvVersion(initial, 'be-1', {
    name: 'cv-v2.pdf',
    text: 'New version text with metrics',
  }, 5000);

  assert.equal(updated.length, 1);
  assert.equal(updated[0].id, 'be-1');
  assert.equal(updated[0].label, 'Java Backend');
  assert.deepEqual(updated[0].tags, ['java', 'spring']);
  assert.equal(updated[0].name, 'cv-v2.pdf');
  assert.equal(updated[0].text, 'New version text with metrics');
  assert.equal(updated[0].version, 2);
  assert.equal(updated[0].updatedAt, 5000);
});

test('replaceCvVersion throws on missing id or empty text', () => {
  assert.throws(
    () => replaceCvVersion([{ id: 'a', text: 'ok' }], 'missing', { name: 'x.txt', text: 'new' }),
    /not found/
  );
  assert.throws(
    () => replaceCvVersion([{ id: 'a', text: 'ok' }], 'a', { name: 'x.txt', text: '   ' }),
    /extracted text/
  );
});

test('selectCvForJob auto-matches using tags and IT synonyms', () => {
  const profile = {
    cvPool: [
      {
        id: 'fe',
        label: 'Frontend Engineer',
        tags: ['react', 'typescript'],
        name: 'fe.pdf',
        text: 'Built React SPAs.',
        version: 1,
      },
      {
        id: 'devops',
        label: 'Platform & SRE',
        tags: ['k8s', 'ci/cd'],
        name: 'devops.pdf',
        text: 'Operated Kubernetes clusters.',
        version: 1,
      },
    ],
  };

  const job = {
    title: 'Senior Kubernetes Platform Engineer',
    text: 'Own Kubernetes reliability, GitHub Actions pipelines, and Terraform.',
  };

  const sel = selectCvForJob(profile, job);
  assert.equal(sel.mode, 'auto');
  assert.equal(sel.cv.id, 'devops');
  assert.deepEqual(sel.matchedTags, ['k8s', 'ci/cd']);
  assert.match(sel.reason, /Auto-matched tags: k8s, ci\/cd/);
});

test('selectCvForJob honors manual override and falls back when override invalid', () => {
  const profile = {
    cvPool: [
      { id: 'fe', label: 'Frontend', tags: ['react'], name: 'fe.pdf', text: 'React', version: 1 },
      { id: 'be', label: 'Backend', tags: ['java'], name: 'be.pdf', text: 'Java', version: 1 },
    ],
  };
  const job = { title: 'Java Engineer', text: 'Java Spring services' };

  const manual = selectCvForJob(profile, job, 'fe');
  assert.equal(manual.mode, 'manual');
  assert.equal(manual.cv.id, 'fe');

  const fallback = selectCvForJob(profile, job, 'non-existent');
  assert.equal(fallback.mode, 'auto');
  assert.equal(fallback.cv.id, 'be');
});

test('analyzeCvDeterministic passes well-structured 2026 IT resume and flags gaps', () => {
  const strongCv = [
    'Summary',
    'Senior Java Backend Engineer building low-latency payments and Kafka pipelines across 8 years in fintech.',
    'Experience',
    '- Migrated order settlement service to Jakarta EE and Kafka, cutting p99 latency by 42% across 120k daily txns.',
    '- Automated CI/CD deployment checks, reducing rollback incidents by 65% and saving 8 hours per week.',
    '- Led incident response and production reliability for 4 core APIs at 99.98% uptime.',
    'Skills',
    'Java, Jakarta EE, Kafka, PostgreSQL, Kubernetes, GitHub Actions',
    'Education',
    'BSc Computer Science',
    ...Array.from({ length: 180 }, (_, i) => `term${i}`),
  ].join('\n');

  const report = analyzeCvDeterministic(strongCv, {
    title: 'Senior Java Kafka Engineer',
    text: 'Build Java and Kafka microservices on Kubernetes.',
  });

  const byId = Object.fromEntries(report.checks.map((c) => [c.id, c]));
  assert.equal(byId['ats-headings'].status, 'pass');
  assert.equal(byId.length.status, 'pass');
  assert.equal(byId.metrics.status, 'pass');
  assert.equal(byId['summary-specificity'].status, 'pass');
  assert.equal(byId['keyword-alignment'].status, 'pass');

  const weakCv = 'Results-driven team player seeking opportunities.';
  const weakReport = analyzeCvDeterministic(weakCv, {
    title: 'Java Engineer',
    text: 'Java Spring Kafka',
  });
  const weakById = Object.fromEntries(weakReport.checks.map((c) => [c.id, c]));
  assert.equal(weakById['ats-headings'].status, 'warn');
  assert.equal(weakById.length.status, 'warn');
  assert.equal(weakById.metrics.status, 'warn');
  assert.equal(weakById['summary-specificity'].status, 'warn');
});
