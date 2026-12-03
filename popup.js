const $ = (id) => document.getElementById(id);

const els = {
  setupView: $('setup-view'),
  draftView: $('draft-view'),
  apiKey: $('api-key'),
  model: $('model'),
  cvFile: $('cv-file'),
  cvStatus: $('cv-status'),
  about: $('about'),
  projects: $('projects'),
  extras: $('extras'),
  saveBtn: $('save-profile'),
  saveStatus: $('save-status'),
  editProfile: $('edit-profile'),
  pageInfo: $('page-info'),
  output: $('draft-output'),
  error: $('draft-error'),
  feedback: $('feedback'),
  generateBtn: $('generate-btn'),
  copyBtn: $('copy-btn'),
  downloadBtn: $('download-btn'),
};

let cvData = null;   // { kind: 'text', name, text }
let currentLetter = '';
let lastJob = null;
let pdfjsLib = null;

async function getPdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(chrome.runtime.getURL('vendor/pdf.min.mjs'));
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      chrome.runtime.getURL('vendor/pdf.worker.min.mjs');
  }
  return pdfjsLib;
}

async function extractPdfText(dataUrl) {
  const lib = await getPdfjs();
  const binary = atob(dataUrl.split(',')[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const pdf = await lib.getDocument({ data: bytes }).promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    pages.push(content.items.map((it) => it.str).join(' '));
  }
  return pages.join('\n\n');
}

init();

async function init() {
  const { profile } = await chrome.storage.local.get('profile');
  if (!profile || !profile.apiKey) {
    showSetup(profile || {});
  } else {
    showDraft(profile);
  }
}

function showSetup(profile = {}) {
  els.setupView.classList.remove('hidden');
  els.draftView.classList.add('hidden');
  els.apiKey.value = profile.apiKey || '';
  els.model.value = profile.model || '';
  els.about.value = profile.about || '';
  els.projects.value = profile.projects || '';
  els.extras.value = profile.extras || '';
  cvData = profile.cv || null;
  updateCvStatus();
}

function showDraft(profile) {
  els.setupView.classList.add('hidden');
  els.draftView.classList.remove('hidden');
}

// ---------- Setup ----------

els.cvFile.addEventListener('change', async () => {
  const file = els.cvFile.files[0];
  if (!file) { cvData = null; updateCvStatus(); return; }

  els.cvStatus.textContent = `Reading ${file.name}…`;
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

    let text;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      text = await extractPdfText(dataUrl);
    } else {
      text = atob(dataUrl.split(',')[1] || '');
    }

    if (!text || !text.trim()) {
      throw new Error('No text could be extracted (scanned PDF?)');
    }
    cvData = { kind: 'text', name: file.name, text: text.trim() };
  } catch (err) {
    cvData = null;
    els.cvStatus.textContent = `Error: ${err.message || err}`;
    els.cvStatus.style.color = '#dc2626';
    return;
  }
  els.cvStatus.style.color = '';
  updateCvStatus();
});

function updateCvStatus() {
  els.cvStatus.textContent = cvData
    ? `${cvData.name} — ${Math.round(cvData.text.length / 1024)} KB of text extracted`
    : 'No file selected.';
}

els.saveBtn.addEventListener('click', async () => {
  const apiKey = els.apiKey.value.trim();
  if (!apiKey) {
    els.saveStatus.textContent = 'API key is required.';
    els.saveStatus.style.color = '#dc2626';
    return;
  }

  const profile = {
    apiKey,
    model: els.model.value.trim(),
    cv: cvData,
    about: els.about.value.trim(),
    projects: els.projects.value.trim(),
    extras: els.extras.value.trim(),
  };

  await chrome.storage.local.set({ profile });
  els.saveStatus.textContent = 'Saved.';
  els.saveStatus.style.color = '#16a34a';
  setTimeout(() => showDraft(profile), 400);
});

els.editProfile.addEventListener('click', async () => {
  const { profile } = await chrome.storage.local.get('profile');
  showSetup(profile || {});
});

// ---------- Draft ----------

els.generateBtn.addEventListener('click', async () => {
  await generate();
});

els.copyBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(currentLetter).then(() => {
    els.copyBtn.textContent = 'Copied!';
    setTimeout(() => { els.copyBtn.textContent = 'Copy'; }, 1500);
  });
});

els.downloadBtn.addEventListener('click', () => {
  const blob = new Blob([currentLetter], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cover-letter.txt';
  a.click();
  URL.revokeObjectURL(url);
});

async function generate() {
  clearError();
  els.generateBtn.disabled = true;
  els.generateBtn.textContent = 'Working…';

  try {
    // 1. Grab job description from the active tab.
    els.pageInfo.textContent = 'Reading page…';
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const jobResp = await chrome.runtime.sendMessage({ type: 'getJobText', tabId: tab.id });
    if (!jobResp.ok) throw new Error(jobResp.error);

    lastJob = jobResp.job;
    els.pageInfo.textContent =
      `Page: ${lastJob.title.slice(0, 80)}${lastJob.truncated ? ' (truncated)' : ''}`;

    // 2. Generate / revise.
    els.pageInfo.textContent += ' — generating…';
    const genResp = await chrome.runtime.sendMessage({
      type: 'generateCoverLetter',
      job: lastJob,
      feedback: els.feedback.value.trim() || undefined,
      currentLetter: currentLetter || undefined,
    });
    if (!genResp.ok) throw new Error(genResp.error);

    currentLetter = genResp.letter;
    els.output.textContent = currentLetter;
    els.output.classList.remove('hidden');
    els.copyBtn.classList.remove('hidden');
    els.downloadBtn.classList.remove('hidden');
    els.generateBtn.textContent = 'Regenerate';
    els.pageInfo.textContent = `Page: ${lastJob.title.slice(0, 80)}`;
  } catch (err) {
    showError(err.message || String(err));
    els.pageInfo.textContent = 'Ready.';
    els.generateBtn.textContent = currentLetter ? 'Regenerate' : 'Draft cover letter';
  } finally {
    els.generateBtn.disabled = false;
  }
}

function showError(msg) {
  els.error.textContent = msg;
  els.error.classList.remove('hidden');
}

function clearError() {
  els.error.textContent = '';
  els.error.classList.add('hidden');
}
