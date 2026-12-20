'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// ---- chrome.* stub (must exist before requiring background.js) ----

const TEST_PROFILE = {
  apiKey: 'test-key',
  model: 'openrouter/free',
  cv: { name: 'cv.txt', text: 'Jane Doe — Senior Engineer, 10 years exp.' },
  docs: [{ name: 'projects.md', text: 'Built a Kafka pipeline at Acme.' }],
  letters: [{ name: 'old-letter.txt', text: 'Dear Hiring Manager, ...' }],
  personalization: 'Prefers concise, warm tone.',
  style: 'formal',
};

let storedProfile = TEST_PROFILE;
let storedUsage = null;

globalThis.chrome = {
  runtime: {
    onMessage: {
      addListener(fn) {
        globalThis.__onMessage = fn;
      },
    },
  },
  sidePanel: {
    setPanelBehavior: async () => {},
  },
  storage: {
    local: {
      get: async () => ({ profile: storedProfile, usage: storedUsage }),
      set: async (obj) => {
        if (obj && obj.usage !== undefined) storedUsage = obj.usage;
      },
    },
  },
  scripting: {
    executeScript: async () => {
      throw new Error('unused in these tests');
    },
  },
};

const bg = require('../background.js');

const {
  DEFAULT_MODEL,
  buildContextSections,
  buildMessages,
  parseGapsJson,
  openRouterError,
  extractMessageText,
  openRouterChat,
  handleMatchCv,
  handleGenerate,
  handleAnalyzeGaps,
  handleAnalyzeCv,
  buildCvAssessmentMessages,
  buildCvRewriteMessages,
  parseCvAssessmentJson,
} = bg;

// ---- fetch helpers ----

const REAL_FETCH = globalThis.fetch;

function setFetch(impl) {
  globalThis.fetch = impl;
}

test.afterEach(() => {
  globalThis.fetch = REAL_FETCH;
  storedProfile = TEST_PROFILE;
  storedUsage = null;
});

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) => (name in headers ? headers[name] : null),
    },
    json: async () => body,
  };
}

function chatResponse(content, model) {
  return jsonResponse(200, {
    model: model === undefined ? null : model,
    choices: [{ message: { content } }],
  });
}

const URL_JOB = {
  source: 'url',
  title: 'Backend Engineer',
  url: 'https://example.com/jobs/123',
  text: 'We need someone who knows Kafka and Go.',
};

const PASTED_JOB = {
  source: 'pasted',
  title: 'Backend Engineer',
  text: 'We need someone who knows Kafka and Go.',
};

// ---- DEFAULT_MODEL ----

test('DEFAULT_MODEL is openrouter/free', () => {
  assert.equal(DEFAULT_MODEL, 'openrouter/free');
});

// ---- buildContextSections ----

test('buildContextSections includes all populated sections', () => {
  const sections = buildContextSections(TEST_PROFILE);
  const joined = sections.join('\n\n');
  assert.match(joined, /## CV \/ Resume \(cv\.txt\)/);
  assert.match(joined, /## Experience, projects & examples of work/);
  assert.match(joined, /### projects\.md/);
  assert.match(joined, /## Past cover letters \(writing-style examples\)/);
  assert.match(joined, /### old-letter\.txt/);
  assert.match(joined, /## Personalisation notes/);
});

test('buildContextSections returns empty array for empty profile', () => {
  assert.deepEqual(buildContextSections({}), []);
});

test('buildContextSections omits absent sections', () => {
  const sections = buildContextSections({ cv: { text: 'only cv' } });
  assert.equal(sections.length, 1);
  assert.match(sections[0], /## CV \/ Resume/);
});

// ---- buildMessages ----

test('buildMessages includes all context sections and system+user roles', () => {
  const messages = buildMessages(TEST_PROFILE, URL_JOB);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[1].role, 'user');
  const content = messages[1].content;
  assert.match(content, /## CV \/ Resume \(cv\.txt\)/);
  assert.match(content, /## Experience, projects & examples of work/);
  assert.match(content, /## Past cover letters \(writing-style examples\)/);
  assert.match(content, /## Personalisation notes/);
  assert.match(content, /Write a cover letter for the following job posting/);
});

test('buildMessages labels pasted job source', () => {
  const messages = buildMessages(TEST_PROFILE, PASTED_JOB);
  assert.match(messages[1].content, /## Job description \(pasted by user\)/);
  assert.doesNotMatch(messages[1].content, /## Job posting \(from/);
});

test('buildMessages labels URL job source', () => {
  const messages = buildMessages(TEST_PROFILE, URL_JOB);
  assert.match(
    messages[1].content,
    /## Job posting \(from https:\/\/example\.com\/jobs\/123\)/
  );
  assert.doesNotMatch(messages[1].content, /pasted by user/);
});

test('buildMessages includes style preferences when provided', () => {
  const messages = buildMessages(TEST_PROFILE, URL_JOB, 'Use bullet points');
  assert.match(messages[1].content, /## Style preferences\nUse bullet points/);
});

test('buildMessages omits style section when not provided', () => {
  const messages = buildMessages(TEST_PROFILE, URL_JOB);
  assert.doesNotMatch(messages[1].content, /## Style preferences/);
});

test('buildMessages adds revision block when feedback and currentLetter present', () => {
  const messages = buildMessages(
    TEST_PROFILE,
    URL_JOB,
    null,
    'Make it shorter',
    'Dear Hiring Manager, ...'
  );
  const content = messages[1].content;
  assert.match(content, /## Previous draft\nDear Hiring Manager, \.\.\./);
  assert.match(content, /## Revision request\nMake it shorter/);
  assert.match(content, /Rewrite the cover letter incorporating this feedback/);
});

test('buildMessages adds additional instructions for feedback-only', () => {
  const messages = buildMessages(TEST_PROFILE, URL_JOB, null, 'Emphasize Go');
  const content = messages[1].content;
  assert.match(content, /## Additional instructions\nEmphasize Go/);
  assert.doesNotMatch(content, /## Previous draft/);
});

test('buildMessages handles empty profile context', () => {
  const messages = buildMessages({}, URL_JOB);
  assert.match(messages[1].content, /\(no context provided\)/);
});

// ---- parseGapsJson ----

test('parseGapsJson parses plain JSON object', () => {
  const raw = JSON.stringify({
    gaps: [{ area: 'Kubernetes', severity: 'missing', detail: 'No k8s experience.' }],
  });
  const gaps = parseGapsJson(raw);
  assert.deepEqual(gaps, [
    { area: 'Kubernetes', severity: 'missing', detail: 'No k8s experience.' },
  ]);
});

test('parseGapsJson strips ```json fences', () => {
  const raw = '```json\n{"gaps":[{"area":"Go","severity":"weak","detail":"thin"}]}\n```';
  const gaps = parseGapsJson(raw);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].area, 'Go');
  assert.equal(gaps[0].severity, 'weak');
});

test('parseGapsJson returns null for malformed JSON', () => {
  assert.equal(parseGapsJson('not json at all'), null);
  assert.equal(parseGapsJson('{"gaps": ['), null);
});

test('parseGapsJson returns null for empty input', () => {
  assert.equal(parseGapsJson(''), null);
  assert.equal(parseGapsJson(null), null);
});

test('parseGapsJson normalizes unknown severity to weak', () => {
  const raw = JSON.stringify({
    gaps: [
      { area: 'a', severity: 'critical', detail: 'x' },
      { area: 'b', severity: 'missing', detail: 'y' },
      { area: 'c', detail: 'no severity' },
    ],
  });
  const gaps = parseGapsJson(raw);
  assert.equal(gaps[0].severity, 'weak');
  assert.equal(gaps[1].severity, 'missing');
  assert.equal(gaps[2].severity, 'weak');
});

test('parseGapsJson truncates to 8 items', () => {
  const gaps = Array.from({ length: 12 }, (_, i) => ({
    area: `gap-${i}`,
    severity: 'weak',
    detail: 'd',
  }));
  const parsed = parseGapsJson(JSON.stringify({ gaps }));
  assert.equal(parsed.length, 8);
  assert.equal(parsed[0].area, 'gap-0');
  assert.equal(parsed[7].area, 'gap-7');
});

test('parseGapsJson returns empty array for non-array gaps', () => {
  assert.deepEqual(parseGapsJson('{"gaps": "none"}'), []);
  assert.deepEqual(parseGapsJson('{"other": 1}'), []);
  assert.deepEqual(parseGapsJson('{}'), []);
});

test('parseGapsJson filters items without string area and defaults detail', () => {
  const raw = JSON.stringify({
    gaps: [
      { severity: 'weak' },
      null,
      'junk',
      { area: 'Valid', severity: 'missing' },
    ],
  });
  const gaps = parseGapsJson(raw);
  assert.deepEqual(gaps, [{ area: 'Valid', severity: 'missing', detail: '' }]);
});

// ---- openRouterError ----

function fakeRes(status, headers = {}, err = undefined) {
  return { status, headers: { get: (n) => (n in headers ? headers[n] : null) }, __err: err };
}

test('openRouterError maps 401 to invalid API key message', () => {
  const r = openRouterError(fakeRes(401), undefined);
  assert.equal(r.error, 'Invalid API key. Check your key in the profile settings.');
  assert.equal(r.code, 401);
  assert.equal(r.retryAfter, null);
});

test('openRouterError maps 402 to credits message', () => {
  const r = openRouterError(fakeRes(402), undefined);
  assert.match(r.error, /Insufficient credits/);
  assert.equal(r.code, 402);
});

test('openRouterError maps 429 with Retry-After to seconds message', () => {
  const r = openRouterError(fakeRes(429, { 'Retry-After': '30' }), undefined);
  assert.match(r.error, /Rate limited\. Try again in ~30 s\./);
  assert.equal(r.retryAfter, 30);
  assert.equal(r.code, 429);
});

test('openRouterError maps 429 without Retry-After', () => {
  const r = openRouterError(fakeRes(429), undefined);
  assert.equal(r.error, 'Rate limited. Try again in a moment.');
  assert.equal(r.retryAfter, null);
});

test('openRouterError maps 503 to model unavailable message', () => {
  const r = openRouterError(fakeRes(503), undefined);
  assert.match(r.error, /model is currently unavailable/);
  assert.match(r.error, /openrouter\/free/);
});

test('openRouterError prefers err.message and err.code for unknown codes', () => {
  const r = openRouterError(fakeRes(500), { code: 502, message: 'upstream blew up' });
  assert.equal(r.error, 'upstream blew up');
  assert.equal(r.code, 502);
});

test('openRouterError falls back to HTTP status when no error info', () => {
  const r = openRouterError(fakeRes(418), undefined);
  assert.equal(r.error, 'HTTP 418');
  assert.equal(r.code, 418);
});

// ---- openRouterChat ----

test('openRouterChat returns content on success and sends auth headers', async () => {
  let captured;
  setFetch(async (url, opts) => {
    captured = { url, opts };
    return chatResponse('Hello letter');
  });
  const result = await openRouterChat(TEST_PROFILE, [{ role: 'user', content: 'hi' }], 0.7);
  assert.deepEqual(result, { ok: true, content: 'Hello letter', model: null });
  assert.equal(captured.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(captured.opts.headers.Authorization, 'Bearer test-key');
  const body = JSON.parse(captured.opts.body);
  assert.equal(body.model, 'openrouter/free');
  assert.equal(body.temperature, 0.7);
});

test('openRouterChat returns ok:false when response contains data.error', async () => {
  setFetch(async () =>
    jsonResponse(200, { error: { code: 401, message: 'bad key' } })
  );
  const result = await openRouterChat(TEST_PROFILE, [], 0.7);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Invalid API key. Check your key in the profile settings.');
  assert.equal(result.code, 401);
});

test('openRouterChat maps TimeoutError to timeout message', async () => {
  const timeoutErr = new Error('timed out');
  timeoutErr.name = 'TimeoutError';
  setFetch(async () => {
    throw timeoutErr;
  });
  const result = await openRouterChat(TEST_PROFILE, [], 0.7);
  assert.equal(result.ok, false);
  assert.match(result.error, /timed out/i);
  assert.equal(result.code, 408);
  assert.equal(result.retryAfter, null);
});

test('openRouterChat maps generic fetch failure to network error', async () => {
  setFetch(async () => {
    throw new Error('ECONNREFUSED');
  });
  const result = await openRouterChat(TEST_PROFILE, [], 0.7);
  assert.equal(result.ok, false);
  assert.match(result.error, /Network error reaching OpenRouter: ECONNREFUSED/);
  assert.equal(result.code, null);
});

test('openRouterChat uses DEFAULT_MODEL when profile.model missing', async () => {
  let captured;
  setFetch(async (url, opts) => {
    captured = JSON.parse(opts.body);
    return chatResponse('x');
  });
  await openRouterChat({ apiKey: 'k' }, [], 0.5);
  assert.equal(captured.model, DEFAULT_MODEL);
});

test('openRouterChat extracts text from array-of-parts content', async () => {
  setFetch(async () =>
    chatResponse([
      { type: 'text', text: 'Dear ' },
      'Hiring Manager',
      { type: 'output_text', text: ', here is my letter.' },
    ])
  );
  const result = await openRouterChat(TEST_PROFILE, [], 0.7);
  assert.equal(result.ok, true);
  assert.equal(result.content, 'Dear Hiring Manager, here is my letter.');
});

test('openRouterChat returns resolved model id from response', async () => {
  setFetch(async () => chatResponse('letter', 'openai/gpt-4o-mini'));
  const result = await openRouterChat(TEST_PROFILE, [], 0.7);
  assert.deepEqual(result, { ok: true, content: 'letter', model: 'openai/gpt-4o-mini' });
});

test('openRouterChat returns model null when response has no model field', async () => {
  setFetch(async () => jsonResponse(200, { choices: [{ message: { content: 'x' } }] }));
  const result = await openRouterChat(TEST_PROFILE, [], 0.7);
  assert.equal(result.model, null);
});

// ---- extractMessageText ----

test('extractMessageText returns string content as-is', () => {
  assert.equal(extractMessageText({ content: 'hello' }), 'hello');
});

test('extractMessageText joins array-of-parts content', () => {
  assert.equal(
    extractMessageText({
      content: [
        { type: 'text', text: 'part one ' },
        'raw string',
        { type: 'output_text', text: 'part three' },
        { type: 'image', url: 'x' },
      ],
    }),
    'part one raw stringpart three'
  );
});

test('extractMessageText returns empty string for missing/non-string content', () => {
  assert.equal(extractMessageText(null), '');
  assert.equal(extractMessageText({}), '');
  assert.equal(extractMessageText({ content: null }), '');
  assert.equal(extractMessageText({ content: 42 }), '');
});

// ---- handleGenerate ----

test('handleGenerate returns error when no API key configured (no fetch call)', async () => {
  storedProfile = null;
  let fetchCalled = false;
  setFetch(async () => {
    fetchCalled = true;
    return chatResponse('should not happen');
  });
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, false);
  assert.match(result.error, /No API key configured/);
  assert.equal(fetchCalled, false);
});

test('handleGenerate returns letter on success', async () => {
  setFetch(async () => chatResponse('  Dear team, here is my letter.  '));
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, true);
  assert.equal(result.letter, 'Dear team, here is my letter.');
  assert.equal(result.plan.plan, 'free');
  assert.equal(result.plan.used, 1);
  assert.equal(result.plan.limit, null);
  assert.equal(result.plan.remaining, null);
});

test('handleGenerate propagates API error contract', async () => {
  setFetch(async () =>
    jsonResponse(429, { error: { code: 429, message: 'slow down' } }, { 'Retry-After': '10' })
  );
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, false);
  assert.match(result.error, /Rate limited\. Try again in ~10 s\./);
  assert.equal(result.retryAfter, 10);
});

test('handleGenerate returns error on empty model content', async () => {
  setFetch(async () => chatResponse('   '));
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, false);
  assert.match(result.error, /empty response/);
});

test('handleGenerate empty-content error names the resolved model', async () => {
  setFetch(async () => chatResponse('', 'openrouter/free -> some/reasoner'));
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, false);
  assert.match(result.error, /"openrouter\/free -> some\/reasoner" returned an empty response/);
  assert.match(result.error, /pick a specific model in settings instead of openrouter\/free/);
});

test('handleGenerate empty-content error falls back to profile model', async () => {
  setFetch(async () => jsonResponse(200, { choices: [{ message: { content: '' } }] }));
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, false);
  assert.match(result.error, /"openrouter\/free" returned an empty response/);
});

// ---- handleGenerate plan quota ----

test('handleGenerate records usage on success', async () => {
  setFetch(async () => chatResponse('letter'));
  await handleGenerate({ job: URL_JOB });
  assert.equal(storedUsage.generations, 1);
  assert.ok(storedUsage.month);
});

test('handleGenerate is unlimited on the free plan pre-monetization', async () => {
  const Entitlement = require('../entitlement.js');
  storedUsage = { month: Entitlement.monthKey(), generations: 9999 };
  setFetch(async () => chatResponse('letter'));
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, true);
  assert.equal(result.letter, 'letter');
});

test('handleGenerate allows Pro plan past the free limit', async () => {
  const Entitlement = require('../entitlement.js');
  storedProfile = { ...TEST_PROFILE, plan: 'pro' };
  storedUsage = { month: Entitlement.monthKey(), generations: 999 };
  setFetch(async () => chatResponse('pro letter'));
  const result = await handleGenerate({ job: URL_JOB });
  assert.equal(result.ok, true);
  assert.equal(result.letter, 'pro letter');
  assert.equal(result.plan.plan, 'pro');
  assert.equal(result.plan.limit, null);
});

// ---- handleAnalyzeGaps ----

test('handleAnalyzeGaps returns normalized gaps from model JSON', async () => {
  const modelJson = JSON.stringify({
    gaps: [
      { area: 'Kubernetes', severity: 'missing', detail: 'No k8s anywhere.' },
      { area: 'Go', severity: 'weird', detail: 'Only mentioned briefly.' },
    ],
  });
  setFetch(async () => chatResponse(modelJson));
  const result = await handleAnalyzeGaps({ job: URL_JOB, letter: 'Dear team...' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.gaps, [
    { area: 'Kubernetes', severity: 'missing', detail: 'No k8s anywhere.' },
    { area: 'Go', severity: 'weak', detail: 'Only mentioned briefly.' },
  ]);
});

test('handleAnalyzeGaps handles fenced JSON response', async () => {
  setFetch(async () => chatResponse('```json\n{"gaps":[]}\n```'));
  const result = await handleAnalyzeGaps({ job: PASTED_JOB, letter: 'letter' });
  assert.deepEqual(result, { ok: true, gaps: [] });
});

test('handleAnalyzeGaps returns error when response is unparseable', async () => {
  setFetch(async () => chatResponse('I could not analyze this, sorry!'));
  const result = await handleAnalyzeGaps({ job: URL_JOB, letter: 'letter' });
  assert.equal(result.ok, false);
  assert.match(result.error, /Could not parse the gap analysis response/);
});

test('handleAnalyzeGaps returns error when no API key', async () => {
  storedProfile = { cv: { text: 'x' } };
  setFetch(async () => {
    throw new Error('should not be called');
  });
  const result = await handleAnalyzeGaps({ job: URL_JOB, letter: 'letter' });
  assert.equal(result.ok, false);
  assert.match(result.error, /No API key configured/);
});

// ---- parseCvAssessmentJson ----

test('parseCvAssessmentJson parses plain JSON object', () => {
  const raw = JSON.stringify({
    needsImprovement: true,
    summary: 'CV buries relevant Go experience.',
    issues: [{ area: 'Noise', detail: 'Too many unrelated roles.' }],
  });
  assert.deepEqual(parseCvAssessmentJson(raw), {
    needsImprovement: true,
    summary: 'CV buries relevant Go experience.',
    issues: [{ area: 'Noise', detail: 'Too many unrelated roles.' }],
  });
});

test('parseCvAssessmentJson strips ```json fences', () => {
  const raw = '```json\n{"needsImprovement":false,"summary":"Fine.","issues":[]}\n```';
  const parsed = parseCvAssessmentJson(raw);
  assert.equal(parsed.needsImprovement, false);
  assert.equal(parsed.summary, 'Fine.');
  assert.deepEqual(parsed.issues, []);
});

test('parseCvAssessmentJson returns null for malformed JSON', () => {
  assert.equal(parseCvAssessmentJson('not json at all'), null);
  assert.equal(parseCvAssessmentJson('{"needsImprovement":'), null);
});

test('parseCvAssessmentJson returns null for empty/non-object input', () => {
  assert.equal(parseCvAssessmentJson(''), null);
  assert.equal(parseCvAssessmentJson(null), null);
  assert.equal(parseCvAssessmentJson('"just a string"'), null);
  assert.equal(parseCvAssessmentJson('42'), null);
});

test('parseCvAssessmentJson coerces non-boolean needsImprovement to false', () => {
  const parsed = parseCvAssessmentJson('{"needsImprovement":"yes","summary":"s"}');
  assert.equal(parsed.needsImprovement, false);
});

test('parseCvAssessmentJson filters bad issues and caps at 6', () => {
  const issues = Array.from({ length: 9 }, (_, i) => ({ area: `a${i}`, detail: 'd' }));
  issues.push(null, { detail: 'no area' }, 'junk');
  const parsed = parseCvAssessmentJson(
    JSON.stringify({ needsImprovement: true, issues })
  );
  assert.equal(parsed.issues.length, 6);
  assert.equal(parsed.issues[0].area, 'a0');
  assert.equal(parsed.issues[5].area, 'a5');
});

// ---- buildCvAssessmentMessages ----

test('buildCvAssessmentMessages returns system+user with CV and job', () => {
  const messages = buildCvAssessmentMessages(TEST_PROFILE, URL_JOB);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[1].role, 'user');
  const content = messages[1].content;
  assert.match(content, /## CV \/ Resume \(cv\.txt\)/);
  assert.match(content, /Jane Doe — Senior Engineer/);
  assert.match(content, /## Job posting \(from https:\/\/example\.com\/jobs\/123\)/);
  assert.match(content, /needsImprovement/);
});

test('buildCvAssessmentMessages labels pasted job source', () => {
  const messages = buildCvAssessmentMessages(TEST_PROFILE, PASTED_JOB);
  assert.match(messages[1].content, /## Job description \(pasted by user\)/);
});

// ---- buildCvRewriteMessages ----

test('buildCvRewriteMessages includes no-fabrication rules and sources', () => {
  const assessment = {
    needsImprovement: true,
    summary: 'Too noisy.',
    issues: [{ area: 'Noise', detail: 'Trim unrelated roles.' }],
  };
  const messages = buildCvRewriteMessages(TEST_PROFILE, URL_JOB, assessment);
  assert.equal(messages.length, 2);
  const content = messages[1].content;
  assert.match(content, /NEVER invent experience, employers, dates, degrees, skills, projects, or metrics/);
  assert.match(content, /Output ONLY the Markdown CV/);
  assert.match(content, /## Assessment notes \(what to fix\)\nVerdict: Too noisy\.\n- Noise: Trim unrelated roles\./);
  assert.match(content, /## Original CV\nJane Doe — Senior Engineer/);
  assert.match(content, /## Job posting \(from/);
});

test('buildCvRewriteMessages tolerates empty assessment', () => {
  const messages = buildCvRewriteMessages(TEST_PROFILE, URL_JOB, {
    needsImprovement: true,
    summary: '',
    issues: [],
  });
  assert.match(messages[1].content, /## Assessment notes \(what to fix\)\n\(none\)/);
});

// ---- handleAnalyzeCv ----

test('handleAnalyzeCv skips silently when no CV uploaded', async () => {
  storedProfile = { apiKey: 'k', model: 'm' };
  let fetchCalled = false;
  setFetch(async () => {
    fetchCalled = true;
    return chatResponse('{}');
  });
  const result = await handleAnalyzeCv({ job: URL_JOB });
  assert.deepEqual(result, { ok: true, skipped: true });
  assert.equal(fetchCalled, false);
});

test('handleAnalyzeCv returns assessment without rewrite when CV fits', async () => {
  let calls = 0;
  setFetch(async () => {
    calls++;
    return chatResponse(JSON.stringify({
      needsImprovement: false,
      summary: 'Well focused.',
      issues: [],
    }));
  });
  const result = await handleAnalyzeCv({ job: URL_JOB });
  assert.equal(calls, 1);
  assert.equal(result.ok, true);
  assert.equal(result.needsImprovement, false);
  assert.equal(result.summary, 'Well focused.');
  assert.deepEqual(result.issues, []);
  assert.equal(result.selectedCv.name, 'cv.txt');
  assert.ok(Array.isArray(result.deterministic.checks));
});

test('handleAnalyzeCv returns tailored Markdown CV when flagged', async () => {
  const responses = [
    JSON.stringify({
      needsImprovement: true,
      summary: 'Buried relevant experience.',
      issues: [{ area: 'Ordering', detail: 'Relevant roles are last.' }],
    }),
    '# Jane Doe\n\n## Experience\n- Led Go services at Acme',
  ];
  let calls = 0;
  setFetch(async () => chatResponse(responses[calls++]));
  const result = await handleAnalyzeCv({ job: URL_JOB });
  assert.equal(calls, 2);
  assert.equal(result.ok, true);
  assert.equal(result.needsImprovement, true);
  assert.equal(result.summary, 'Buried relevant experience.');
  assert.equal(result.markdown, '# Jane Doe\n\n## Experience\n- Led Go services at Acme');
});

test('handleAnalyzeCv strips code fences around Markdown CV', async () => {
  const responses = [
    '{"needsImprovement":true,"summary":"s","issues":[]}',
    '```markdown\n# CV\n```',
  ];
  let calls = 0;
  setFetch(async () => chatResponse(responses[calls++]));
  const result = await handleAnalyzeCv({ job: URL_JOB });
  assert.equal(result.markdown, '# CV');
});

test('handleAnalyzeCv keeps assessment when rewrite call fails', async () => {
  let calls = 0;
  setFetch(async () => {
    calls++;
    if (calls === 1) {
      return chatResponse(JSON.stringify({
        needsImprovement: true, summary: 's', issues: [],
      }));
    }
    return jsonResponse(429, { error: { code: 429, message: 'slow down' } });
  });
  const result = await handleAnalyzeCv({ job: URL_JOB });
  assert.equal(calls, 2);
  assert.equal(result.ok, true);
  assert.equal(result.needsImprovement, true);
  assert.equal(result.markdown, null);
  assert.match(result.rewriteError, /Rate limited/);
});

test('handleAnalyzeCv returns error when assessment unparseable', async () => {
  setFetch(async () => chatResponse('sorry, cannot help'));
  const result = await handleAnalyzeCv({ job: URL_JOB });
  assert.equal(result.ok, false);
  assert.match(result.error, /Could not parse the CV assessment response/);
});

test('handleAnalyzeCv returns error when no API key but CV exists', async () => {
  storedProfile = { cv: { name: 'cv.txt', text: 'Jane' } };
  setFetch(async () => {
    throw new Error('should not be called');
  });
  const result = await handleAnalyzeCv({ job: URL_JOB });
  assert.equal(result.ok, false);
  assert.match(result.error, /No API key configured/);
});

// ---- CV pool integration ----

test('parseCvAssessmentJson preserves priority and manual suggestion when present', () => {
  const raw = JSON.stringify({
    needsImprovement: true,
    summary: 'Add metrics.',
    issues: [
      {
        area: 'Metrics',
        priority: 'high',
        detail: 'Bullets lack numbers.',
        suggestion: 'Add p99 latency improvement percentage.',
      },
      {
        area: 'Summary',
        priority: 'invalid',
        detail: 'Too generic.',
      },
    ],
  });
  const parsed = parseCvAssessmentJson(raw);
  assert.deepEqual(parsed.issues, [
    {
      area: 'Metrics',
      priority: 'high',
      detail: 'Bullets lack numbers.',
      suggestion: 'Add p99 latency improvement percentage.',
    },
    {
      area: 'Summary',
      detail: 'Too generic.',
    },
  ]);
});

test('handleMatchCv and handleGenerate use auto-matched CV from pool and respect manual override', async () => {
  storedProfile = {
    apiKey: 'test-key',
    model: 'openrouter/free',
    cvPool: [
      {
        id: 'fe',
        label: 'Frontend',
        tags: ['react', 'typescript'],
        name: 'fe.pdf',
        text: 'Frontend CV content',
        version: 1,
      },
      {
        id: 'be',
        label: 'Java Backend',
        tags: ['java', 'kafka'],
        name: 'be.pdf',
        text: 'Backend Java Kafka CV content',
        version: 2,
      },
    ],
  };

  const matched = await handleMatchCv({ job: URL_JOB });
  assert.equal(matched.ok, true);
  assert.equal(matched.selectedCv.id, 'be');
  assert.equal(matched.selectedCv.version, 2);

  let capturedBody;
  setFetch(async (_url, opts) => {
    capturedBody = JSON.parse(opts.body);
    return chatResponse('Generated letter');
  });

  await handleGenerate({ job: URL_JOB });
  assert.match(capturedBody.messages[1].content, /Backend Java Kafka CV content/);

  await handleGenerate({ job: URL_JOB, selectedCvId: 'fe' });
  assert.match(capturedBody.messages[1].content, /Frontend CV content/);
});
