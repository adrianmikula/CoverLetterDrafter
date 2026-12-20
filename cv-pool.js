(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.CvPool = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SYNONYM_GROUPS = [
    ['kubernetes', 'k8s'],
    ['javascript', 'js'],
    ['typescript', 'ts'],
    ['jakarta ee', 'java ee', 'j2ee'],
    ['react', 'reactjs', 'react.js'],
    ['node', 'nodejs', 'node.js'],
    ['postgres', 'postgresql'],
    ['ci/cd', 'cicd', 'github actions', 'jenkins', 'gitlab ci'],
    ['aws', 'amazon web services'],
    ['gcp', 'google cloud'],
    ['devops', 'sre', 'site reliability', 'production support'],
    ['qa', 'test automation', 'playwright', 'selenium', 'cypress'],
    ['architect', 'architecture', 'tech lead', 'principal'],
    ['pre-sales', 'presales', 'solution consultant', 'solutions architect', 'sales engineer'],
  ];

  const LABEL_STOPWORDS = new Set([
    'cv', 'resume', 'pdf', 'txt', 'md', 'markdown', 'default', 'general', 'updated', 'final', 'v1', 'v2',
  ]);

  const TECH_STOPWORDS = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'you', 'your', 'will', 'our', 'have',
    'has', 'had', 'was', 'were', 'been', 'being', 'about', 'into', 'over', 'such', 'role', 'team', 'work',
    'working', 'years', 'year', 'experience', 'strong', 'skills', 'ability', 'including', 'using',
    'build', 'building', 'design', 'develop', 'developing', 'support', 'across', 'within', 'well',
    'must', 'nice', 'plus', 'preferred', 'required', 'requirements', 'responsibilities', 'company',
    'join', 'looking', 'seeking', 'candidate', 'senior', 'engineer', 'developer', 'software', 'lead',
    'we', 'us', 'they', 'them', 'their', 'who', 'what', 'when', 'where', 'which', 'while', 'how', 'why',
    'can', 'could', 'would', 'should', 'may', 'might', 'need', 'needs', 'needed', 'someone', 'anyone',
    'know', 'knows', 'known', 'able', 'also', 'only', 'more', 'most', 'best', 'good', 'great', 'not',
    'but', 'all', 'any', 'some', 'each', 'every', 'both', 'than', 'then', 'use', 'used', 'make', 'made',
    'help', 'like', 'want', 'wanted', 'etc', 'other', 'new', 'high', 'part', 'full', 'time', 'based',
  ]);

  const GENERIC_PHRASES = [
    'results-driven',
    'results driven',
    'hardworking',
    'hard-working',
    'team player',
    'self-starter',
    'self starter',
    'detail-oriented',
    'detail oriented',
    'go-getter',
    'dynamic professional',
    'proven track record',
    'fast-paced environment',
    'think outside the box',
  ];

  const STANDARD_HEADINGS = [
    { key: 'summary', label: 'Summary / Profile', re: /(?:^|\n)\s*(?:#+\s*)?(?:professional\s+)?(?:summary|profile|about(?:\s+me)?|objective)\b/i },
    { key: 'experience', label: 'Experience', re: /(?:^|\n)\s*(?:#+\s*)?(?:work\s+|professional\s+)?(?:experience|employment(?:\s+history)?|career\s+history)\b/i },
    { key: 'skills', label: 'Skills', re: /(?:^|\n)\s*(?:#+\s*)?(?:technical\s+)?(?:skills|technologies|tech\s+stack|core\s+competencies)\b/i },
    { key: 'education', label: 'Education', re: /(?:^|\n)\s*(?:#+\s*)?(?:education|qualifications|academic|certifications)\b/i },
  ];

  function parseTags(input) {
    const raw = Array.isArray(input)
      ? input
      : typeof input === 'string'
        ? input.split(',')
        : [];
    const seen = new Set();
    const out = [];
    for (const part of raw) {
      const tag = String(part || '').trim().toLowerCase();
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        out.push(tag);
      }
    }
    return out;
  }

  function defaultLabelFromName(name) {
    const base = String(name || 'Default CV')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    return base || 'Default CV';
  }

  function normalizeCvEntry(entry, index = 0) {
    if (!entry || typeof entry.text !== 'string' || !entry.text.trim()) return null;
    const name = String(entry.name || 'cv.txt').trim() || 'cv.txt';
    const label = String(entry.label || '').trim() || defaultLabelFromName(name);
    const versionNum = Number(entry.version);
    const version = Number.isInteger(versionNum) && versionNum >= 1 ? versionNum : 1;
    const updatedNum = Number(entry.updatedAt);
    const updatedAt = Number.isFinite(updatedNum) && updatedNum > 0 ? updatedNum : 0;
    const id = String(entry.id || '').trim() || `cv-${index + 1}`;
    return {
      id,
      label,
      tags: parseTags(entry.tags),
      name,
      text: entry.text,
      version,
      updatedAt,
    };
  }

  // Normalize profile CV storage into an array of pool entries, migrating any
  // legacy single `profile.cv` transparently.
  function normalizeCvPool(profile) {
    if (!profile || typeof profile !== 'object') return [];
    if (Array.isArray(profile.cvPool) && profile.cvPool.length) {
      const normalized = profile.cvPool
        .map((entry, idx) => normalizeCvEntry(entry, idx))
        .filter(Boolean);
      if (normalized.length) return normalized;
    }
    if (profile.cv && typeof profile.cv.text === 'string' && profile.cv.text.trim()) {
      const legacy = normalizeCvEntry({
        id: 'legacy-cv',
        label: profile.cv.label || defaultLabelFromName(profile.cv.name),
        tags: profile.cv.tags || [],
        name: profile.cv.name || 'cv.txt',
        text: profile.cv.text,
        version: 1,
        updatedAt: 0,
      }, 0);
      return legacy ? [legacy] : [];
    }
    return [];
  }

  // Replace an existing CV's file/text with a newer version, deleting the older
  // version's text while keeping its id, label, and tags intact.
  function replaceCvVersion(pool, id, fileData, now = Date.now()) {
    if (!Array.isArray(pool)) return [];
    if (!fileData || typeof fileData.text !== 'string' || !fileData.text.trim()) {
      throw new Error('Replacement CV must contain extracted text.');
    }
    let found = false;
    const next = pool.map((entry) => {
      if (entry.id !== id) return entry;
      found = true;
      return {
        ...entry,
        name: String(fileData.name || entry.name || 'cv.txt'),
        text: fileData.text,
        version: (Number.isInteger(entry.version) && entry.version >= 1 ? entry.version : 1) + 1,
        updatedAt: now,
      };
    });
    if (!found) {
      throw new Error(`CV entry "${id}" not found in pool.`);
    }
    return next;
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function expandTermWithSynonyms(term) {
    const lower = String(term || '').trim().toLowerCase();
    if (!lower) return [];
    const forms = new Set([lower]);
    for (const group of SYNONYM_GROUPS) {
      if (group.includes(lower)) {
        for (const peer of group) forms.add(peer);
      }
    }
    return Array.from(forms);
  }

  function containsTerm(haystackLower, term) {
    if (!haystackLower || !term) return false;
    const escaped = escapeRegex(term);
    // Allow tech tokens with symbols like c++, c#, .net, ci/cd, node.js.
    const re = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i');
    return re.test(haystackLower);
  }

  function tokenizeTerms(text) {
    if (!text) return [];
    const tokens = String(text).toLowerCase().match(/[a-z][a-z0-9+#./-]{1,}/g) || [];
    const out = [];
    const seen = new Set();
    for (const tok of tokens) {
      const clean = tok.replace(/^[./-]+|[./-]+$/g, '');
      if (clean.length < 2 || TECH_STOPWORDS.has(clean) || LABEL_STOPWORDS.has(clean)) continue;
      if (!seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
    return out;
  }

  function scoreCvMatch(cvEntry, job) {
    const titleLower = String((job && job.title) || '').toLowerCase();
    const textLower = String((job && job.text) || '').toLowerCase();
    let score = 0;
    const matchedTags = [];

    for (const tag of cvEntry.tags || []) {
      const forms = expandTermWithSynonyms(tag);
      const inTitle = forms.some((f) => containsTerm(titleLower, f));
      const inText = forms.some((f) => containsTerm(textLower, f));
      if (inTitle || inText) {
        matchedTags.push(tag);
        score += (inTitle ? 6 : 0) + (inText ? 3 : 0);
      }
    }

    const labelTokens = tokenizeTerms(cvEntry.label);
    for (const tok of labelTokens) {
      const forms = expandTermWithSynonyms(tok);
      if (forms.some((f) => containsTerm(titleLower, f))) score += 3;
      else if (forms.some((f) => containsTerm(textLower, f))) score += 1;
    }

    // Light keyword overlap against job title so even untagged CVs match role focus.
    const titleTokens = tokenizeTerms(titleLower);
    const cvLower = String(cvEntry.text || '').toLowerCase();
    let titleOverlap = 0;
    for (const tok of titleTokens) {
      const forms = expandTermWithSynonyms(tok);
      if (forms.some((f) => containsTerm(cvLower, f))) {
        titleOverlap += 1;
      }
    }
    score += Math.min(4, titleOverlap);

    return { score, matchedTags };
  }

  function selectCvForJob(profile, job, selectedCvId) {
    const pool = normalizeCvPool(profile);
    if (!pool.length) {
      return {
        cv: null,
        mode: 'none',
        score: 0,
        matchedTags: [],
        reason: 'No CV uploaded.',
        candidates: [],
      };
    }

    const scored = pool.map((entry, idx) => {
      const { score, matchedTags } = scoreCvMatch(entry, job);
      return { entry, idx, score, matchedTags };
    });

    const candidates = scored
      .slice()
      .sort((a, b) => (
        b.score - a.score ||
        (b.entry.updatedAt || 0) - (a.entry.updatedAt || 0) ||
        a.idx - b.idx
      ))
      .map((c) => ({
        id: c.entry.id,
        label: c.entry.label,
        name: c.entry.name,
        version: c.entry.version,
        tags: c.entry.tags,
        score: c.score,
        matchedTags: c.matchedTags,
      }));

    if (selectedCvId && selectedCvId !== 'auto') {
      const manual = scored.find((c) => c.entry.id === selectedCvId);
      if (manual) {
        return {
          cv: manual.entry,
          mode: 'manual',
          score: manual.score,
          matchedTags: manual.matchedTags,
          reason: `Selected manually (${manual.entry.label})`,
          candidates,
        };
      }
    }

    const sorted = scored.slice().sort((a, b) => (
      b.score - a.score ||
      (b.entry.updatedAt || 0) - (a.entry.updatedAt || 0) ||
      a.idx - b.idx
    ));
    const best = sorted[0];
    let reason;
    if (pool.length === 1) {
      reason = best.matchedTags.length
        ? `Only CV in pool (matched: ${best.matchedTags.join(', ')})`
        : 'Only CV in pool';
    } else if (best.matchedTags.length) {
      reason = `Auto-matched tags: ${best.matchedTags.join(', ')}`;
    } else if (best.score > 0) {
      reason = `Auto-matched by title/keyword overlap (${best.entry.label})`;
    } else {
      reason = `Defaulted to ${best.entry.label} (no tag/keyword match)`;
    }

    return {
      cv: best.entry,
      mode: 'auto',
      score: best.score,
      matchedTags: best.matchedTags,
      reason,
      candidates,
    };
  }

  function analyzeCvDeterministic(cvText, job) {
    const text = String(cvText || '');
    const words = text.trim() ? text.trim().split(/\s+/) : [];
    const wordCount = words.length;
    const estimatedPages = wordCount ? Math.max(1, Math.round((wordCount / 500) * 10) / 10) : 0;

    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const bulletLines = lines.filter((l) => /^(?:[-*•●▪◦]|\d+[.)])\s+/.test(l));
    const metricRe = /(?:\d+(?:\.\d+)?%|\$\s*\d|\b\d+[kKmMbB+]\b|\b\d+(?:\.\d+)?\s*(?:ms|s|sec|secs|seconds|minutes|mins|hrs|hours|days|weeks|months|years|yrs|users|customers|requests|rps|qps|tps|x)\b)/i;
    const metricBulletCount = bulletLines.filter((l) => metricRe.test(l)).length;
    const bulletCount = bulletLines.length;
    const metricRatio = bulletCount ? Math.round((metricBulletCount / bulletCount) * 100) / 100 : 0;

    const checks = [];

    // 1. Standard ATS headings
    const missingHeadings = STANDARD_HEADINGS.filter((h) => !h.re.test(text)).map((h) => h.label);
    if (missingHeadings.length === 0) {
      checks.push({
        id: 'ats-headings',
        status: 'pass',
        label: 'ATS headings',
        detail: 'Standard sections (Summary, Experience, Skills, Education) detected.',
      });
    } else {
      checks.push({
        id: 'ats-headings',
        status: 'warn',
        label: 'ATS headings',
        detail: `Missing or non-standard section headings: ${missingHeadings.join(', ')}.`,
      });
    }

    // 2. Length discipline (1 page <10y, max 2 pages senior)
    if (wordCount < 180) {
      checks.push({
        id: 'length',
        status: 'warn',
        label: 'Length',
        detail: `Only ~${wordCount} words — may lack concrete scope and evidence.`,
      });
    } else if (wordCount > 1100) {
      checks.push({
        id: 'length',
        status: 'warn',
        label: 'Length',
        detail: `~${wordCount} words (~${estimatedPages} pages) — consider trimming to 1–2 pages of recent, relevant evidence.`,
      });
    } else {
      checks.push({
        id: 'length',
        status: 'pass',
        label: 'Length',
        detail: `~${wordCount} words (~${estimatedPages} page${estimatedPages > 1 ? 's' : ''}) — within 1–2 page target.`,
      });
    }

    // 3. Measurable outcomes in bullets
    if (bulletCount >= 3 && metricRatio < 0.35) {
      checks.push({
        id: 'metrics',
        status: 'warn',
        label: 'Measurable outcomes',
        detail: `Only ${metricBulletCount} of ${bulletCount} bullets include numbers/metrics — rewrite key bullets to end with measurable impact.`,
      });
    } else if (bulletCount > 0) {
      checks.push({
        id: 'metrics',
        status: 'pass',
        label: 'Measurable outcomes',
        detail: `${metricBulletCount} of ${bulletCount} bullets include numbers/metrics.`,
      });
    } else {
      checks.push({
        id: 'metrics',
        status: 'warn',
        label: 'Measurable outcomes',
        detail: 'No bulleted achievements detected — use concise scannable bullets (action + scope + metric).',
      });
    }

    // 4. Generic buzzword check
    const cvLower = text.toLowerCase();
    const foundCliches = GENERIC_PHRASES.filter((phrase) => containsTerm(cvLower, phrase));
    if (foundCliches.length) {
      checks.push({
        id: 'summary-specificity',
        status: 'warn',
        label: 'Specificity',
        detail: `Generic phrases detected (${foundCliches.join(', ')}) — replace with concrete capabilities and production proof.`,
      });
    } else {
      checks.push({
        id: 'summary-specificity',
        status: 'pass',
        label: 'Specificity',
        detail: 'No generic resume clichés detected.',
      });
    }

    // 5. Job keyword alignment (deterministic)
    const jobText = `${(job && job.title) || ''} ${(job && job.text) || ''}`;
    const jobTerms = tokenizeTerms(jobText).slice(0, 20);
    const missingKeywords = [];
    for (const term of jobTerms) {
      const forms = expandTermWithSynonyms(term);
      if (!forms.some((f) => containsTerm(cvLower, f))) {
        missingKeywords.push(term);
      }
    }
    if (jobTerms.length) {
      const matchedCount = jobTerms.length - missingKeywords.length;
      checks.push({
        id: 'keyword-alignment',
        status: missingKeywords.length > Math.ceil(jobTerms.length * 0.5) ? 'warn' : 'pass',
        label: 'Job term alignment',
        detail: `${matchedCount}/${jobTerms.length} prominent job terms present${missingKeywords.length ? `; missing: ${missingKeywords.slice(0, 8).join(', ')}` : '.'}`,
      });
    }

    return {
      wordCount,
      estimatedPages,
      bulletCount,
      metricBulletCount,
      metricRatio,
      missingKeywords: missingKeywords.slice(0, 10),
      checks,
    };
  }

  return {
    parseTags,
    defaultLabelFromName,
    normalizeCvEntry,
    normalizeCvPool,
    replaceCvVersion,
    scoreCvMatch,
    selectCvForJob,
    analyzeCvDeterministic,
  };
});
