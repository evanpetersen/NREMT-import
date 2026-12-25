const APPROVED_BY_OPTIONS = [
  'Admin. for Strategic Preparedness and Response',
  'Air Force', 'Alabama', 'Alaska', 'American Samoa', 'Arizona', 'Arkansas',
  'Armed Forces of Europe', 'Armed Forces of the Americas', 'Armed Forces of the Pacific',
  'Army', 'Bahamas', 'Bermuda', 'California', 'Canal Zone', 'Coast Guard', 'Colorado',
  'Connecticut', 'Delaware', 'District of Columbia', 'Drug Enforcement Administration',
  'Federal Bureau of Investigation', 'Federated States of Micronesia', 'Florida',
  'Georgia', 'Guam', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Israel',
  'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Marshall Islands', 'Maryland',
  'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana',
  'National Park Service', 'National Registry', 'Navy', 'Nebraska', 'Nevada',
  'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina',
  'North Dakota', 'Northern Mariana Islands', 'Ohio', 'Oklahoma', 'Oregon',
  'Pennsylvania', 'Puerto Rico', 'Republic of Palau', 'Rhode Island', 'South Carolina',
  'South Dakota', 'Tennessee', 'Texas', 'Trinidad and Tobago',
  'U.S. Department of Homeland Security', 'U.S. Department of Justice',
  'U.S. Department of State', 'U.S. Minor Outlying Islands', 'United Arab Emirates',
  'US Forest Service', 'US Wildland Fire Service', 'Utah', 'Vermont',
  'Veterans Health Administration', 'Virgin Islands', 'Virginia', 'Washington',
  'West Virginia', 'Wisconsin', 'Wyoming',
];

const TS_URL_PATTERN  = 'fuseaction=c_pro_credentials.showUserCredentialSummary';
const NREMT_EDUCATION_URL = 'https://my.nremt.org/rwd/recertification/education';

let records    = [];
let msgListener = null;
let tabWatcher  = null;

// ── Bootstrap ──────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('donateToggle').addEventListener('click', () => {
    const panel = document.getElementById('donatePanel');
    const btn   = document.getElementById('donateToggle');
    const open  = panel.classList.toggle('hidden');
    btn.classList.toggle('active', !open);
  });

  const stored = await chrome.storage.session.get('records');
  if (stored.records && stored.records.length > 0) {
    records = stored.records;
    showStep2();
  } else {
    showStep1();
  }
});

// ── Utilities ──────────────────────────────────────────────────────────────

function h(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function setStep(n, label) {
  document.getElementById('stepIndicator').textContent = `Step ${n}: ${label}`;
}

function approvedByOptions(selected) {
  return APPROVED_BY_OPTIONS.map(
    opt => `<option value="${h(opt)}"${opt === selected ? ' selected' : ''}>${h(opt)}</option>`
  ).join('');
}

function stopTabWatcher() {
  if (!tabWatcher) return;
  chrome.tabs.onActivated.removeListener(tabWatcher.onActivated);
  chrome.tabs.onUpdated.removeListener(tabWatcher.onUpdated);
  tabWatcher = null;
}

// ── Step 1: Import ─────────────────────────────────────────────────────────

function showStep1() {
  stopTabWatcher();
  setStep(1, 'Import');

  document.getElementById('content').innerHTML = `
    <p class="step-title">Import from TargetSolutions</p>
    <div id="tsNotice" class="notice">Watching for TargetSolutions page…</div>
    <button id="openTSBtn" class="btn secondary full">Open TargetSolutions</button>
    <button id="importBtn" class="btn primary full hidden">Import Records</button>
    <div id="importStatus" class="import-status"></div>
  `;

  document.getElementById('openTSBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://app.targetsolutions.com/tsapp/dashboard/pl_fb/index.cfm?fuseaction=c_pro_credentials.showAllUserCredentials' });
  });

  document.getElementById('importBtn').addEventListener('click', () => {
    if (tabWatcher && tabWatcher.currentTab) importRecords(tabWatcher.currentTab);
  });

  function updateForTab(tab) {
    const onTS = tab && tab.url && tab.url.includes(TS_URL_PATTERN);
    const notice  = document.getElementById('tsNotice');
    const openBtn = document.getElementById('openTSBtn');
    const impBtn  = document.getElementById('importBtn');
    if (!notice) return; // panel navigated away

    if (onTS) {
      tabWatcher.currentTab = tab;
      notice.textContent = '✓ TargetSolutions credential page detected.';
      notice.className = 'notice success';
      impBtn.classList.remove('hidden');
      openBtn.classList.add('hidden');
    } else {
      tabWatcher.currentTab = null;
      notice.textContent = 'Navigate to your NREMT EMT credential page in TargetSolutions.';
      notice.className = 'notice';
      impBtn.classList.add('hidden');
      openBtn.classList.remove('hidden');
    }
  }

  const onActivated = async ({ tabId }) => {
    try { updateForTab(await chrome.tabs.get(tabId)); } catch (_) {}
  };
  const onUpdated = (_id, changeInfo, tab) => {
    if (changeInfo.status === 'complete') updateForTab(tab);
  };

  chrome.tabs.onActivated.addListener(onActivated);
  chrome.tabs.onUpdated.addListener(onUpdated);
  tabWatcher = { onActivated, onUpdated, currentTab: null };

  // Check the currently active tab immediately
  chrome.tabs.query({ active: true, currentWindow: true })
    .then(([tab]) => { if (tab) updateForTab(tab); });
}

async function importRecords(tab) {
  const btn    = document.getElementById('importBtn');
  const status = document.getElementById('importStatus');
  btn.disabled = true;
  status.textContent = 'Importing…';

  try {
    const response = await chrome.tabs.sendMessage(tab.id, { action: 'scrape' });
    if (response.error) {
      status.textContent = `Error: ${response.error}`;
      btn.disabled = false;
      return;
    }
    if (!response.records || response.records.length === 0) {
      status.textContent = 'No records found in the Completions table.';
      btn.disabled = false;
      return;
    }
    records = response.records;
    await chrome.storage.session.set({ records });
    stopTabWatcher();
    showStep2();
  } catch (_) {
    status.textContent = 'Could not reach the page. Try refreshing TargetSolutions.';
    btn.disabled = false;
  }
}

// ── Step 2: Configure ──────────────────────────────────────────────────────

function showStep2() {
  setStep(2, 'Configure');

  document.getElementById('content').innerHTML = `
    <div class="global-bar">
      <label for="globalApprovedBy">Approved By (all):</label>
      <select id="globalApprovedBy">${approvedByOptions('Colorado')}</select>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th class="col-check">☑</th>
            <th class="col-date">Date</th>
            <th class="col-title">Title</th>
            <th class="col-topic">Topic</th>
            <th class="col-cred">Hrs</th>
            <th class="col-appr">Approved By</th>
          </tr>
        </thead>
        <tbody id="recordsBody"></tbody>
      </table>
    </div>
    <div class="actions">
      <div>
        <button id="backBtn" class="btn secondary">← Back</button>
        <span class="record-count" id="recordCount"></span>
      </div>
      <button id="submitBtn" class="btn primary">Submit to NREMT →</button>
    </div>
  `;

  renderRows('Colorado');

  document.getElementById('globalApprovedBy').addEventListener('change', e => {
    document.querySelectorAll('.row-approved-by').forEach(s => { s.value = e.target.value; });
    updateRecordCount();
  });

  document.getElementById('backBtn').addEventListener('click', async () => {
    await chrome.storage.session.remove('records');
    records = [];
    showStep1();
  });

  document.getElementById('submitBtn').addEventListener('click', () => {
    const selected = getSelectedRecords();
    if (selected.length === 0) { alert('Please select at least one record.'); return; }
    showStep3(selected);
  });

  updateRecordCount();
}

function renderRows(defaultApprovedBy) {
  document.getElementById('recordsBody').innerHTML = records.map((r, i) => `
    <tr>
      <td class="col-check"><input type="checkbox" class="row-check" data-index="${i}" checked></td>
      <td class="col-date">${h(r.dateCompleted)}</td>
      <td class="col-title"><span class="truncate" title="${h(r.description)}">${h(r.description)}</span></td>
      <td class="col-topic"><span class="truncate" title="${h(r.eventName)}">${h(r.eventName)}</span></td>
      <td class="col-cred">${h(r.hours)}</td>
      <td class="col-appr"><select class="row-approved-by" data-index="${i}">${approvedByOptions(defaultApprovedBy)}</select></td>
    </tr>
  `).join('');
  document.querySelectorAll('.row-check').forEach(cb => cb.addEventListener('change', updateRecordCount));
}

function updateRecordCount() {
  const checked = document.querySelectorAll('.row-check:checked').length;
  document.getElementById('recordCount').textContent =
    checked === records.length ? `${records.length} records` : `${checked} of ${records.length} selected`;
}

function getSelectedRecords() {
  const selects = document.querySelectorAll('.row-approved-by');
  return Array.from(document.querySelectorAll('.row-check'))
    .filter(cb => cb.checked)
    .map(cb => {
      const i = parseInt(cb.dataset.index, 10);
      return { ...records[i], approvedBy: selects[i].value };
    });
}

// ── Step 3: Submit ─────────────────────────────────────────────────────────

function showStep3(selectedRecords) {
  setStep(3, 'Submit');

  document.getElementById('content').innerHTML = `
    <div class="phase-list" id="phaseList">
      <div class="phase-row" id="phase-tab">
        <span class="phase-icon">○</span><span>Opening NREMT Education page</span>
      </div>
      <div class="phase-row" id="phase-token">
        <span class="phase-icon">○</span><span>Capturing auth token</span>
      </div>
      <div class="phase-row" id="phase-submit">
        <span class="phase-icon">○</span><span>Submitting records</span>
      </div>
    </div>
    <p class="progress-msg" id="progressMsg">Starting…</p>
    <div class="status-list" id="statusList">
      ${selectedRecords.map((r, i) => `
        <div class="status-row">
          <span class="status-icon pending" id="sicon-${i}">○</span>
          <span class="status-text" title="${h(r.description)}">${h(r.description)}</span>
          <span class="status-sub">${h(r.dateCompleted)} · ${h(r.hours)}h</span>
        </div>
      `).join('')}
    </div>
    <div id="errorBox" class="auth-error-box hidden">
      <p id="errorMsg"></p>
      <div class="btn-row">
        <button id="openNremtBtn" class="btn secondary">Open NREMT Page</button>
        <button id="retryBtn" class="btn primary">Retry</button>
      </div>
    </div>
    <div id="doneBar" class="done-bar hidden">
      <span class="done-summary" id="doneSummary"></span>
      <button id="doneBtn" class="btn primary">Done</button>
    </div>
    <hr class="divider">
    <button id="backToConfigBtn" class="btn secondary full">← Back to Configure</button>
  `;

  document.getElementById('openNremtBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: NREMT_EDUCATION_URL });
  });
  document.getElementById('retryBtn').addEventListener('click', () => {
    document.getElementById('errorBox').classList.add('hidden');
    runSubmission(selectedRecords);
  });
  document.getElementById('backToConfigBtn').addEventListener('click', showStep2);
  document.getElementById('doneBtn').addEventListener('click', async () => {
    await chrome.storage.session.remove('records');
    window.close();
  });

  runSubmission(selectedRecords);
}

// ── Phase helpers ──────────────────────────────────────────────────────────

function setPhase(id, state, text) {
  const row = document.getElementById(id);
  if (!row) return;
  row.className = `phase-row ${state}`;
  const icons = { active: '⏳', done: '✓', error: '✗' };
  row.querySelector('.phase-icon').textContent = icons[state] || '○';
  if (text) row.querySelector('span:last-child').textContent = text;
}

function setProgress(text) {
  const el = document.getElementById('progressMsg');
  if (el) el.textContent = text;
}

function showError(msg) {
  const box = document.getElementById('errorBox');
  const msgEl = document.getElementById('errorMsg');
  if (box) box.classList.remove('hidden');
  if (msgEl) msgEl.textContent = msg;
}

// ── Token extraction (runs in page's MAIN world via executeScript) ──────────

function _getTokenFromPage() {
  if (window.__nremtToken) return window.__nremtToken;
  function isJWT(s) {
    return typeof s === 'string' && s.indexOf('eyJ') === 0 && s.split('.').length === 3;
  }
  function scanStore(store) {
    try {
      for (var i = 0; i < store.length; i++) {
        var val = store.getItem(store.key(i));
        if (!val) continue;
        if (isJWT(val)) return val;
        if (val.charAt(0) === '{') {
          try {
            var stack = Object.values(JSON.parse(val));
            while (stack.length) {
              var v = stack.pop();
              if (isJWT(v)) return v;
              if (v && typeof v === 'object') stack = stack.concat(Object.values(v));
            }
          } catch (e) {}
        }
      }
    } catch (e) {}
    return null;
  }
  return scanStore(localStorage) || scanStore(sessionStorage);
}

async function getToken(tabId) {
  // Primary: token captured passively by the service worker via webRequest.
  const stored = await chrome.storage.session.get('nremtToken');
  if (stored.nremtToken) return stored.nremtToken;

  // Fallback: inject interceptor and scan page storage (pre-existing tabs
  // that haven't made a request yet since the extension was loaded).
  try {
    await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN',
      files: ['content_scripts/nremt_interceptor.js'],
    });
  } catch (_) {}

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId }, world: 'MAIN', func: _getTokenFromPage,
    });
    return results[0]?.result || null;
  } catch (_) {
    return null;
  }
}

// ── Tab helpers ────────────────────────────────────────────────────────────

async function findNremtTab() {
  const all = await chrome.tabs.query({});
  return all.find(t => t.url && t.url.includes('my.nremt.org')) || null;
}

function waitForTabLoad(tabId) {
  return new Promise(resolve => {
    const listener = (id, changeInfo) => {
      if (id === tabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function pollForToken(tabId, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const token = await getToken(tabId);
    if (token) return token;
    await sleep(600);
  }
  return null;
}

// ── Main submission flow ───────────────────────────────────────────────────

async function runSubmission(selectedRecords) {
  if (msgListener) {
    chrome.runtime.onMessage.removeListener(msgListener);
    msgListener = null;
  }

  selectedRecords.forEach((_, i) => {
    const icon = document.getElementById(`sicon-${i}`);
    if (icon) { icon.className = 'status-icon pending'; icon.textContent = '○'; }
  });

  // ── Phase 1: Find or open NREMT tab ───────────────────────────────────
  setPhase('phase-tab', 'active');
  setProgress('Looking for NREMT Education page…');

  let nremtTab = await findNremtTab();

  if (!nremtTab) {
    setProgress('Opening NREMT Education page…');
    const loadPromise = new Promise(resolve => {
      const listener = (tabId, changeInfo, tab) => {
        if (tab.url && tab.url.includes('my.nremt.org') && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve(tab);
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
    });
    chrome.tabs.create({ url: NREMT_EDUCATION_URL });
    nremtTab = await loadPromise;
  } else if (nremtTab.status !== 'complete') {
    setProgress('Waiting for NREMT page to finish loading…');
    await waitForTabLoad(nremtTab.id);
  }

  setPhase('phase-tab', 'done');

  // ── Phase 2: Get token ────────────────────────────────────────────────
  setPhase('phase-token', 'active');
  setProgress('Reading auth token…');

  let token = await pollForToken(nremtTab.id, 8000);

  if (!token) {
    setProgress('Token not found — refreshing NREMT page to capture it…');

    await chrome.storage.session.remove('nremtToken');
    const loadDone = waitForTabLoad(nremtTab.id);
    chrome.tabs.reload(nremtTab.id);
    await loadDone;

    token = await pollForToken(nremtTab.id, 12000);
  }

  if (!token) {
    setPhase('phase-token', 'error');
    setProgress('Could not capture auth token.');
    showError('Could not capture your login token. Make sure you are logged in to NREMT, then click Retry.');
    return;
  }

  setPhase('phase-token', 'done');

  // ── Phase 3: Submit records ───────────────────────────────────────────
  setPhase('phase-submit', 'active');

  // Ensure isolated-world submit script is loaded
  try {
    await chrome.scripting.executeScript({
      target: { tabId: nremtTab.id },
      files: ['content_scripts/nremt_submit.js'],
    });
  } catch (_) {}

  msgListener = (msg) => {
    const pEl = document.getElementById('progressMsg');

    if (msg.action === 'progress') {
      if (pEl) pEl.textContent = `Submitting ${msg.index + 1} of ${msg.total}…`;
      const icon = document.getElementById(`sicon-${msg.index}`);
      if (icon) { icon.className = 'status-icon pending'; icon.textContent = '⏳'; }

    } else if (msg.action === 'recordSuccess') {
      const icon = document.getElementById(`sicon-${msg.index}`);
      if (icon) { icon.className = 'status-icon success'; icon.textContent = '✓'; }

    } else if (msg.action === 'recordFailed') {
      const icon = document.getElementById(`sicon-${msg.index}`);
      if (icon) { icon.className = 'status-icon failed'; icon.textContent = '✗'; }

    } else if (msg.action === 'authError') {
      const icon = document.getElementById(`sicon-${msg.index}`);
      if (icon) { icon.className = 'status-icon failed'; icon.textContent = '⚠'; }
      setPhase('phase-submit', 'error');
      if (pEl) pEl.textContent = 'Authentication error.';
      showError('The NREMT session expired mid-submission. Click Retry to resume.');

    } else if (msg.action === 'complete') {
      chrome.runtime.onMessage.removeListener(msgListener);
      msgListener = null;
      setPhase('phase-submit', 'done');
      if (pEl) pEl.textContent = 'All done!';
      const summary = document.getElementById('doneSummary');
      const parts = [];
      if (msg.submitted > 0) parts.push(`<span class="ok">✓ ${msg.submitted} submitted</span>`);
      if (msg.failed > 0)    parts.push(`<span class="err">✗ ${msg.failed} failed</span>`);
      if (summary) summary.innerHTML = parts.join(' &nbsp;');
      const doneBar = document.getElementById('doneBar');
      if (doneBar) doneBar.classList.remove('hidden');
      document.getElementById('backToConfigBtn').classList.add('hidden');
      // Navigate the NREMT tab to the education transcript so the user can verify.
      // Always reload — the tab may already be at this URL after the token refresh.
      (async () => {
        try {
          const current = await chrome.tabs.get(nremtTab.id);
          if (current.url && current.url.startsWith('https://my.nremt.org')) {
            await chrome.tabs.update(nremtTab.id, { active: true });
            chrome.tabs.reload(nremtTab.id);
          } else {
            chrome.tabs.update(nremtTab.id, { url: NREMT_EDUCATION_URL, active: true });
          }
        } catch (_) {
          // Tab was closed; open a fresh one
          chrome.tabs.create({ url: NREMT_EDUCATION_URL });
        }
      })();
      // Reveal donation panel as a thank-you nudge
      document.getElementById('donatePanel').classList.remove('hidden');
      document.getElementById('donateToggle').classList.add('active');
    }
  };
  chrome.runtime.onMessage.addListener(msgListener);

  try {
    await chrome.tabs.sendMessage(nremtTab.id, {
      action: 'submitRecords', records: selectedRecords, token,
    });
  } catch (err) {
    chrome.runtime.onMessage.removeListener(msgListener);
    msgListener = null;
    setPhase('phase-submit', 'error');
    setProgress('Could not connect to NREMT tab.');
    showError('Lost connection to the NREMT tab. Try clicking Retry.');
  }
}
