// Full names, exactly as NREMT's Add Course form lists them under
// "State EMS Office" (approvedById 0). It submits the name, not a code.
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
  'Upper Sioux Community',
  'US Forest Service', 'US Wildland Fire Service', 'Utah', 'Vermont',
  'Veterans Health Administration', 'Virgin Islands', 'Virginia', 'Washington',
  'West Virginia', 'White House Medical Unit', 'Wisconsin', 'Wyoming',
];

const TS_SUMMARY = 'fuseaction=c_pro_credentials.showUserCredentialSummary';
const TS_DETAIL  = 'fuseaction=c_pro_credentials.showUserCredentialDetail';
const TS_CREDENTIALS_URL = 'https://app.targetsolutions.com/tsapp/dashboard/pl_fb/index.cfm?fuseaction=c_pro_credentials.showAllUserCredentials';
const NREMT_EDUCATION_URL = 'https://my.nremt.org/rwd/recertification/education';
const NREMT_ASSIGN_URL    = 'https://my.nremt.org/rwd/recertification/education/manageassignments';

const DEFAULT_APPROVER = 'Colorado'; // most users are there

// Each record: { id, selected, approvedBy, dateCompleted, eventName, ... }
// approvedBy is '' unless it was changed for that one record.
let records    = [];
let skipped    = [];   // rows TargetSolutions listed that we could not read
let submitted  = {};   // record id -> true once NREMT accepted it
let approver   = DEFAULT_APPROVER;   // remembered once changed
let dateFilter = { from: '', to: '' };
let tabWatcher = null;
let currentRun = null;

// ── Bootstrap ──────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('donateToggle').addEventListener('click', () => {
    const panel = document.getElementById('donatePanel');
    const btn   = document.getElementById('donateToggle');
    const open  = panel.classList.toggle('hidden');
    btn.classList.toggle('active', !open);
  });

  const saved = await chrome.storage.local.get('approver');
  if (APPROVED_BY_OPTIONS.includes(saved.approver)) approver = saved.approver;

  const stored = await chrome.storage.session.get(['records', 'skipped', 'dateFilter']);
  if (stored.records && stored.records.length > 0) {
    records = stored.records;
    skipped = stored.skipped || [];
    dateFilter = stored.dateFilter || dateFilter;
    await showStep2();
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

function plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

function totalHours(list) {
  return Math.round(list.reduce((sum, r) => sum + parseFloat(r.hours), 0) * 100) / 100;
}

function approverFor(record) { return record.approvedBy || approver; }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function saveRecords() { return chrome.storage.session.set({ records }); }

async function loadSubmitted() {
  submitted = (await chrome.storage.session.get('submitted')).submitted || {};
}

async function clearImport() {
  await chrome.storage.session.remove(['records', 'skipped', 'submitted', 'dateFilter']);
  records = [];
  skipped = [];
  submitted = {};
  dateFilter = { from: '', to: '' };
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
    chrome.tabs.create({ url: TS_CREDENTIALS_URL });
  });

  document.getElementById('importBtn').addEventListener('click', () => {
    if (tabWatcher && tabWatcher.currentTab) importRecords(tabWatcher.currentTab);
  });

  function updateForTab(tab) {
    const url = (tab && tab.url) || '';
    const onTS = url.includes(TS_SUMMARY) || url.includes(TS_DETAIL);
    const notice  = document.getElementById('tsNotice');
    const openBtn = document.getElementById('openTSBtn');
    const impBtn  = document.getElementById('importBtn');
    if (!notice || !tabWatcher) return; // panel navigated away

    tabWatcher.currentTab = onTS ? tab : null;
    notice.textContent = onTS
      ? '✓ TargetSolutions credential page detected.'
      : 'Open your NREMT credential in TargetSolutions (My Credentials, then your NREMT credential).';
    notice.className = onTS ? 'notice success' : 'notice';
    impBtn.classList.toggle('hidden', !onTS);
    openBtn.classList.toggle('hidden', onTS);
  }

  const onActivated = async ({ tabId }) => {
    try { updateForTab(await chrome.tabs.get(tabId)); } catch (_) {}
  };
  const onUpdated = (_id, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.active) updateForTab(tab);
  };

  chrome.tabs.onActivated.addListener(onActivated);
  chrome.tabs.onUpdated.addListener(onUpdated);
  tabWatcher = { onActivated, onUpdated, currentTab: null };

  // Check the currently active tab immediately
  chrome.tabs.query({ active: true, currentWindow: true })
    .then(([tab]) => { if (tab) updateForTab(tab); });
}

async function waitForComplete(tabId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete' && tab.url) return tab;
    await sleep(300);
  }
  throw new Error('Timed out waiting for the page to load.');
}

async function importRecords(tab) {
  const btn    = document.getElementById('importBtn');
  const status = document.getElementById('importStatus');
  const fail = (text) => { status.textContent = text; btn.disabled = false; };
  btn.disabled = true;
  status.textContent = 'Importing…';

  try {
    // The detail page has no completion dates; the summary it links to does.
    if (tab.url.includes(TS_DETAIL)) {
      status.textContent = 'Opening the credential summary…';
      const { url } = await chrome.tabs.sendMessage(tab.id, { action: 'summaryLink' });
      if (!url) return fail('Could not find the summary. Click the print icon on the credential page, then import from there.');
      const opened = await chrome.tabs.create({ url });
      tab = await waitForComplete(opened.id, 30000);
    }

    const response = await chrome.tabs.sendMessage(tab.id, { action: 'scrape' });
    if (response.error) return fail(`Error: ${response.error}`);
    if (!response.records || response.records.length === 0) {
      return fail('No records found in the Completions table.');
    }

    await clearImport();
    skipped = response.skipped || [];
    records = response.records.map((r, i) => ({
      ...r, id: String(i), selected: true, approvedBy: '',
    }));
    await chrome.storage.session.set({ records, skipped });
    await showStep2();
  } catch (_) {
    fail('Could not reach the page. Try refreshing TargetSolutions.');
  }
}

// ── Step 2: Configure ──────────────────────────────────────────────────────

async function showStep2() {
  stopTabWatcher();
  await loadSubmitted();
  setStep(2, 'Configure');

  document.getElementById('content').innerHTML = `
    ${skipped.length ? `
      <div class="notice" id="skippedNotice">
        <strong>${skipped.length} row${skipped.length === 1 ? '' : 's'} could not be imported:</strong>
        <ul class="plain-list">${skipped.map(s => `<li>${h(s.title)}: ${h(s.reason)}</li>`).join('')}</ul>
      </div>` : ''}
    <div class="global-bar">
      <label for="globalApprovedBy">Approved by:</label>
      <select id="globalApprovedBy">${approvedByOptions(approver)}</select>
    </div>
    <div class="filter-bar">
      <label>From <input type="date" id="dateFrom" value="${h(dateFilter.from)}"></label>
      <label>To <input type="date" id="dateTo" value="${h(dateFilter.to)}"></label>
      <button id="clearDates" class="btn-link">Clear</button>
    </div>
    <div class="select-bar">
      <span class="record-count" id="recordCount"></span>
      <span>
        <button id="selectAll" class="btn-link">Select all</button>
        <button id="selectNone" class="btn-link">Select none</button>
      </span>
    </div>
    <div class="record-list" id="recordsBody"></div>
    <div class="actions">
      <button id="backBtn" class="btn secondary">← Back</button>
      <button id="submitBtn" class="btn primary">Review and send →</button>
    </div>
  `;

  renderRows();

  document.getElementById('globalApprovedBy').addEventListener('change', e => {
    approver = e.target.value;
    chrome.storage.local.set({ approver });
    renderRows();
  });

  const setDates = (from, to) => {
    dateFilter = { from, to };
    chrome.storage.session.set({ dateFilter });
    renderRows();
  };
  const from = document.getElementById('dateFrom');
  const to   = document.getElementById('dateTo');
  from.addEventListener('change', () => setDates(from.value, to.value));
  to.addEventListener('change', () => setDates(from.value, to.value));
  document.getElementById('clearDates').addEventListener('click', () => {
    from.value = '';
    to.value = '';
    setDates('', '');
  });

  const selectShown = (selected) => {
    records.filter(inDateRange).forEach(r => { r.selected = selected; });
    saveRecords();
    renderRows();
  };
  document.getElementById('selectAll').addEventListener('click', () => selectShown(true));
  document.getElementById('selectNone').addEventListener('click', () => selectShown(false));

  document.getElementById('backBtn').addEventListener('click', async () => {
    await clearImport();
    showStep1();
  });

  document.getElementById('submitBtn').addEventListener('click', () => {
    showStep3(getSelectedRecords().map(r => ({ ...r, approvedBy: approverFor(r) })));
  });
}

function inDateRange(r) {
  return (!dateFilter.from || r.dateCompleted >= dateFilter.from) &&
         (!dateFilter.to   || r.dateCompleted <= dateFilter.to);
}

function renderRows() {
  const shown = records.filter(inDateRange);
  const list = document.getElementById('recordsBody');
  list.innerHTML = shown.map(r => {
    const sent = submitted[r.id];
    const own  = r.approvedBy && r.approvedBy !== approver;
    return `
    <div class="record${sent ? ' sent' : ''}" data-id="${h(r.id)}">
      ${sent ? '<span class="record-check">✓</span>'
             : `<input type="checkbox" class="row-check record-check" id="check-${h(r.id)}"${r.selected ? ' checked' : ''}>`}
      <div class="record-body">
        <label class="record-title" for="check-${h(r.id)}">${h(r.description)}</label>
        <div class="record-meta">${h(r.dateCompleted)} · ${h(r.hours)}h · ${h(r.eventName)}</div>
        ${sent ? '<div class="record-meta">Submitted</div>' : `
        <div class="record-meta">${own ? `Approved by ${h(r.approvedBy)} · ` : ''}<button class="btn-link change-approver">Change approver</button></div>`}
      </div>
    </div>`;
  }).join('') || '<p class="empty">No records in this date range.</p>';

  const recordOf = (el) => records.find(r => r.id === el.closest('.record').dataset.id);

  list.querySelectorAll('.row-check').forEach(cb => cb.addEventListener('change', () => {
    recordOf(cb).selected = cb.checked;
    saveRecords();
    updateRecordCount();
  }));
  list.querySelectorAll('.change-approver').forEach(btn => btn.addEventListener('click', () => {
    const record = recordOf(btn);
    const select = document.createElement('select');
    select.className = 'row-approved-by';
    select.setAttribute('aria-label', `Approver for ${record.description}`);
    select.innerHTML = `<option value="">Same as above</option>${approvedByOptions(record.approvedBy)}`;
    select.addEventListener('change', () => {
      record.approvedBy = select.value;
      saveRecords();
      renderRows();
    });
    btn.parentElement.replaceChildren(select);
    select.focus();
  }));
  updateRecordCount();
}

// What will be sent: checked, inside the date range, and not sent already.
function getSelectedRecords() {
  return records.filter(r => r.selected && inDateRange(r) && !submitted[r.id]);
}

function updateRecordCount() {
  const selected = getSelectedRecords();
  const hidden = records.filter(r => !inDateRange(r)).length;
  document.getElementById('recordCount').textContent =
    `${selected.length} of ${records.length} selected · ${totalHours(selected)}h` +
    (hidden ? ` · ${hidden} outside dates` : '');
  document.getElementById('submitBtn').disabled = selected.length === 0;
}

// ── Step 3: Submit ─────────────────────────────────────────────────────────

function showStep3(selectedRecords) {
  setStep(3, 'Submit');

  document.getElementById('content').innerHTML = `
    <div class="friendly-note hidden" id="doneNote">
      <strong>One last step: assign your courses</strong>
      <p>NREMT needs you to choose which category each course counts toward. On the
        Manage Education page:</p>
      <ol>
        <li>Open a category, such as Airway.</li>
        <li>Pick a course from the list and check the credits.</li>
        <li>Click <strong>Assign</strong>, then repeat for your other courses.</li>
      </ol>
      <p>While you're there, please make sure everything looks right. You know your records best! 💙</p>
      <button id="assignBtn" class="btn-link">Open the Manage Education page</button>
    </div>
    <div class="phase-list" id="phaseList">
      <div class="phase-row" id="phase-tab">
        <span class="phase-icon">○</span><span>Opening NREMT Education page</span>
      </div>
      <div class="phase-row" id="phase-check">
        <span class="phase-icon">○</span><span>Checking what is already in NREMT</span>
      </div>
      <div class="phase-row" id="phase-submit">
        <span class="phase-icon">○</span><span>Submitting records</span>
      </div>
    </div>
    <p class="progress-msg" id="progressMsg">Starting…</p>
    <div id="reviewBox" class="auth-error-box hidden"></div>
    <div class="status-list" id="statusList">
      ${selectedRecords.map(r => `
        <div class="status-row">
          <span class="status-icon pending" id="sicon-${h(r.id)}">○</span>
          <span class="status-text" title="${h(r.description)}">${h(r.description)}
            <span class="status-error hidden" id="serr-${h(r.id)}"></span></span>
          <span class="status-sub">${h(r.dateCompleted)} · ${h(r.hours)}h</span>
        </div>
      `).join('')}
    </div>
    <div id="errorBox" class="auth-error-box hidden">
      <p id="errorMsg"></p>
      <div class="btn-row">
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

  // Kept across retries so nobody is asked the same thing twice.
  const answers = { confirmed: false, send: {} };

  document.getElementById('retryBtn').addEventListener('click', () => {
    startRun(selectedRecords, answers);
  });
  document.getElementById('backToConfigBtn').addEventListener('click', () => {
    endRun();
    showStep2();
  });
  document.getElementById('assignBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: NREMT_ASSIGN_URL });
  });
  document.getElementById('doneBtn').addEventListener('click', async () => {
    endRun();
    await clearImport();
    window.close();
  });

  startRun(selectedRecords, answers);
}

// ── Step 3 display helpers ─────────────────────────────────────────────────

function setPhase(id, state) {
  const row = document.getElementById(id);
  if (!row) return;
  row.className = `phase-row ${state}`;
  const icons = { active: '⏳', done: '✓', error: '✗' };
  row.querySelector('.phase-icon').textContent = icons[state] || '○';
}

function setProgress(text) {
  const el = document.getElementById('progressMsg');
  if (el) el.textContent = text;
}

function setRecordStatus(id, state, error) {
  const icon = document.getElementById(`sicon-${id}`);
  if (!icon) return;
  const looks = {
    pending: ['pending', '○'], sending: ['pending', '⏳'], success: ['success', '✓'],
    failed: ['failed', '✗'], auth: ['failed', '⚠'], skipped: ['pending', '–'],
  };
  icon.className = `status-icon ${looks[state][0]}`;
  icon.textContent = looks[state][1];
  const err = document.getElementById(`serr-${id}`);
  err.textContent = error || '';
  err.classList.toggle('hidden', !error);
}

function showError(msg, buttonLabel = 'Retry') {
  document.getElementById('errorMsg').textContent = msg;
  document.getElementById('retryBtn').textContent = buttonLabel;
  document.getElementById('errorBox').classList.remove('hidden');
}

// Turn whatever NREMT sent back into one short readable line.
function describeFailure({ status, error }) {
  let text = String(error || '');
  try {
    const body = JSON.parse(text);
    text = typeof body === 'string' ? body : (body.message || body.Message || body.error || body.title || text);
    if (typeof text !== 'string') text = JSON.stringify(text);
  } catch (_) {}
  text = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!status) return `Connection problem${text ? `: ${text}` : ''}`;
  return text ? `${text} (HTTP ${status})` : `HTTP ${status}`;
}

// ── NREMT page helpers ─────────────────────────────────────────────────────

// Compare the parsed address: the login page carries my.nremt.org in its query.
function isNremtUrl(url) {
  try { return new URL(url).hostname === 'my.nremt.org'; } catch (_) { return false; }
}
// Exact path only: pages below it, such as edit-course, may hold unsaved edits.
function isEducationUrl(url) {
  return isNremtUrl(url) && new URL(url).pathname.replace(/\/$/, '') === '/rwd/recertification/education';
}

// Runs in the NREMT page. Reads the transcript table, including rows that are
// paged or filtered out of view.
function _readEducationTable() {
  const out = { loadedAt: performance.timeOrigin, ready: false, rows: [] };
  const $ = window.jQuery;
  if (!$ || !$.fn || !$.fn.dataTable) return out;
  const table = Array.from(document.querySelectorAll('table')).find(t => {
    const heads = t.rows.length ? Array.from(t.rows[0].cells, c => c.textContent.trim()) : [];
    return heads[0] === 'Date' && heads[1] === 'Course Name' && heads[2] === 'Credits';
  });
  if (!table || !$.fn.dataTable.isDataTable(table)) return out;
  out.rows = $(table).DataTable().rows().data().toArray()
    .map(r => ({ date: String(r[0]), topic: String(r[1]), hours: String(r[2]) }));
  // An empty table only counts once the page has finished asking for records.
  out.ready = out.rows.length > 0 || performance.getEntriesByType('resource')
    .some(e => e.name.includes('education.nremt.org/api/v2/event') && e.responseEnd > 0);
  return out;
}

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

async function runInPage(tabId, func) {
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func });
    return (results && results[0] && results[0].result) || null;
  } catch (_) {
    return null; // page is mid-navigation
  }
}

async function getToken(run, tabId) {
  // Prefer the token the service worker saw on the page's own requests.
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { nremtToken } = await chrome.storage.session.get('nremtToken');
    if (nremtToken) return nremtToken;
    await pause(run, 400);
  }
  return runInPage(tabId, _getTokenFromPage);
}

// ── Main submission flow ───────────────────────────────────────────────────

class RunStopped extends Error {}

function checkRun(run) { if (currentRun !== run) throw new RunStopped(); }

async function pause(run, ms) {
  await sleep(ms);
  checkRun(run);
}

function endRun() {
  if (currentRun) currentRun.cleanup.forEach(fn => fn());
  currentRun = null;
}

async function startRun(selectedRecords, answers) {
  endRun();
  const run = { id: `${Date.now()}-${Math.random()}`, cleanup: [] };
  currentRun = run;

  document.getElementById('errorBox').classList.add('hidden');
  document.getElementById('reviewBox').classList.add('hidden');
  document.getElementById('doneBar').classList.add('hidden');
  document.getElementById('doneNote').classList.add('hidden');
  document.getElementById('backToConfigBtn').disabled = false;
  ['phase-tab', 'phase-check', 'phase-submit'].forEach(p => setPhase(p, ''));

  try {
    await runSubmission(run, selectedRecords, answers);
  } catch (err) {
    if (err instanceof RunStopped || currentRun !== run) return;
    failRun(run, err.message);
  }
}

function failRun(run, message) {
  if (currentRun !== run) return;
  endRun();
  const active = document.querySelector('.phase-row.active');
  if (active) setPhase(active.id, 'error');
  setProgress('Stopped.');
  document.getElementById('backToConfigBtn').disabled = false;
  showError(message);
}

async function runSubmission(run, selectedRecords, answers) {
  await loadSubmitted();
  checkRun(run);
  selectedRecords.forEach(r => setRecordStatus(r.id, submitted[r.id] ? 'success' : 'pending'));

  // ── Phase 1: a freshly loaded NREMT Education page ────────────────────
  setPhase('phase-tab', 'active');
  setProgress('Opening NREMT Education page…');
  const { tabId, table } = await openEducationPage(run);
  setPhase('phase-tab', 'done');

  // ── Phase 2: look for records that are already there ──────────────────
  setPhase('phase-check', 'active');
  await loadSubmitted();
  checkRun(run);
  const candidates = selectedRecords.filter(r => !submitted[r.id]);
  const matches = table
    ? findExisting(candidates, table, records.filter(r => submitted[r.id]))
    : {};
  const undecided = candidates.filter(r => matches[r.id] && !(r.id in answers.send));
  if (candidates.length && (!answers.confirmed || !table || undecided.length)) {
    await confirmSend(run, { candidates, matches, undecided, unreadable: !table, answers });
  }
  setPhase('phase-check', 'done');

  const toSend = candidates.filter(r => answers.send[r.id] !== false);
  candidates.filter(r => answers.send[r.id] === false).forEach(r => setRecordStatus(r.id, 'skipped'));

  // ── Phase 3: submit ───────────────────────────────────────────────────
  setPhase('phase-submit', 'active');
  if (toSend.length === 0) {
    finishRun(run, tabId, selectedRecords, 0, false);
    return;
  }

  setProgress('Connecting to NREMT…');
  const token = await getToken(run, tabId);
  checkRun(run);
  if (!token) {
    throw new Error('Could not confirm your NREMT login. Make sure you are logged in to NREMT, then click Retry.');
  }

  let failed = 0;
  const onMessage = (msg) => {
    if (msg.runId !== run.id || currentRun !== run) return;
    if (msg.action === 'progress') {
      setProgress(`Submitting ${msg.index + 1} of ${msg.total}…`);
      setRecordStatus(msg.id, 'sending');
    } else if (msg.action === 'recordSuccess') {
      submitted[msg.id] = true;
      setRecordStatus(msg.id, 'success');
    } else if (msg.action === 'recordFailed') {
      failed++;
      setRecordStatus(msg.id, 'failed', describeFailure(msg));
    } else if (msg.action === 'authError') {
      setRecordStatus(msg.id, 'auth');
      failRun(run, 'Your NREMT session expired. Click Retry to log in again and send only the remaining records.');
    } else if (msg.action === 'complete') {
      finishRun(run, tabId, selectedRecords, failed, true);
    }
  };
  const lost = 'The NREMT tab was closed or reloaded before everything was sent. Click Retry to check NREMT and send only what is missing.';
  const onRemoved = (id) => { if (id === tabId) failRun(run, lost); };
  const onUpdated = (id, info) => { if (id === tabId && info.status === 'loading') failRun(run, lost); };
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.tabs.onRemoved.addListener(onRemoved);
  chrome.tabs.onUpdated.addListener(onUpdated);
  run.cleanup.push(() => {
    chrome.runtime.onMessage.removeListener(onMessage);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    chrome.tabs.onUpdated.removeListener(onUpdated);
  });

  // Leaving now would hide a submission that keeps running in the NREMT tab.
  document.getElementById('backToConfigBtn').disabled = true;

  let reply;
  try {
    reply = await chrome.tabs.sendMessage(tabId, {
      action: 'submitRecords', runId: run.id, records: toSend, token,
    });
  } catch (_) {
    throw new Error('Lost connection to the NREMT tab. Click Retry.');
  }
  if (!reply || !reply.ok) {
    throw new Error('A submission is already running in the NREMT tab. Wait for it to finish, then click Retry.');
  }
}

// Returns { tabId, table }, where table is null if it could not be read.
async function openEducationPage(run) {
  const nremtTabs = (await chrome.tabs.query({})).filter(t => isNremtUrl(t.url));
  for (const tab of nremtTabs) {
    const status = await chrome.tabs.sendMessage(tab.id, { action: 'submissionStatus' }).catch(() => null);
    if (status && status.running) {
      throw new Error('A submission is still running in the NREMT tab. Wait for it to finish, then click Retry.');
    }
  }
  checkRun(run);

  // Always load the page anew: it refreshes both the login and the record list.
  await chrome.storage.session.remove('nremtToken');
  const startedAt = Date.now();
  let tab = nremtTabs.find(t => isEducationUrl(t.url));
  if (tab) await chrome.tabs.reload(tab.id);
  else tab = await chrome.tabs.create({ url: NREMT_EDUCATION_URL });

  let waitingSince = null; // on the education page, table not ready
  let elsewhereSince = null;
  let redirected = false;
  for (;;) {
    await pause(run, 400);
    let now;
    try {
      now = await chrome.tabs.get(tab.id);
    } catch (_) {
      throw new Error('The NREMT tab was closed. Click Retry to open it again.');
    }
    if (now.status !== 'complete') continue;

    if (isEducationUrl(now.url)) {
      elsewhereSince = null;
      const page = await runInPage(tab.id, _readEducationTable);
      checkRun(run);
      if (page && page.loadedAt < startedAt - 1000) continue; // reload not started yet
      if (page && page.ready) {
        await pause(run, 500); // let the table finish filling
        const settled = await runInPage(tab.id, _readEducationTable);
        if (settled && settled.ready && settled.rows.length === page.rows.length) {
          return { tabId: tab.id, table: settled.rows };
        }
        continue;
      }
      setProgress('Reading your NREMT transcript…');
      waitingSince = waitingSince || Date.now();
      if (Date.now() - waitingSince > 15000) return { tabId: tab.id, table: null };
    } else {
      waitingSince = null;
      setProgress('Log in to NREMT in the browser tab. This will continue on its own.');
      // Login sometimes lands on another NREMT page, such as the dashboard.
      if (isNremtUrl(now.url)) {
        elsewhereSince = elsewhereSince || Date.now();
        if (!redirected && Date.now() - elsewhereSince > 3000) {
          redirected = true;
          await chrome.tabs.update(tab.id, { url: NREMT_EDUCATION_URL });
        }
      } else {
        elsewhereSince = null;
      }
    }
  }
}

// ── Final check before sending ─────────────────────────────────────────────

function summaryHtml(list) {
  if (!list.length) return '<p>Nothing is selected to send.</p>';
  const group = (keyOf) => {
    const groups = new Map();
    list.forEach(r => groups.set(keyOf(r), [...(groups.get(keyOf(r)) || []), r]));
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  };
  const dates = list.map(r => r.dateCompleted).sort();
  const approvers = group(r => r.approvedBy);
  return `
    <p class="summary-head">${plural(list.length, 'record')}, ${plural(totalHours(list), 'hour')}</p>
    <p>${h(dates[0])}${dates[0] === dates[dates.length - 1] ? '' : ` to ${h(dates[dates.length - 1])}`}<br>
      Approved by ${approvers.map(([name, rs]) =>
        `<strong>${h(name)}</strong>${approvers.length > 1 ? ` (${rs.length})` : ''}`).join(', ')}</p>
    <ul class="topic-hours">${group(r => r.eventName).map(([topic, rs]) =>
      `<li><span>${h(topic || 'No topic')}</span><span>${totalHours(rs)}h</span></li>`).join('')}</ul>`;
}

// One pause covering everything: possible repeats, and the totals to be sent.
function confirmSend(run, { candidates, matches, undecided, unreadable, answers }) {
  setProgress('Check the details, then send.');
  const n = undecided.length;
  const box = document.getElementById('reviewBox');
  box.innerHTML = `
    ${unreadable ? `
      <p id="unreadableNote"><strong>Your NREMT transcript could not be read</strong>, so records already there can't be
         pointed out. If your transcript is empty, it is safe to continue.</p>` : ''}
    ${n ? `
      <p><strong>${plural(n, 'record')} may already be in NREMT.</strong> Check the ones you still want to send.</p>
      ${undecided.map(r => {
        const m = matches[r.id];
        const why = m.kind === 'same'
          ? 'Same topic, day and hours'
          : `Same day and hours, listed in NREMT under "${m.topic}"`;
        return `
        <label class="review-row">
          <input type="checkbox" class="review-check" data-id="${h(r.id)}">
          <span>${h(r.description)}<br>
            <span class="review-why">${h(r.eventName)} · ${h(r.dateCompleted)} · ${h(r.hours)}h<br>${h(why)}</span></span>
        </label>`;
      }).join('')}
      <hr class="divider">` : ''}
    <div id="sendSummary"></div>
    <p class="friendly-note" id="recordsNote"><strong>A quick, friendly reminder 💙</strong><br>
      This tool is here to save you typing, but your records are still yours to look after.
      Please take a moment to make sure everything is correct, in the right category and
      not already in NREMT. Thanks for double-checking!</p>
    <button id="reviewContinue" class="btn primary full"></button>
  `;

  const choices = () => Object.fromEntries(
    Array.from(box.querySelectorAll('.review-check'), cb => [cb.dataset.id, cb.checked]));
  const refresh = () => {
    const send = { ...answers.send, ...choices() };
    const list = candidates.filter(r => send[r.id] !== false);
    document.getElementById('sendSummary').innerHTML = summaryHtml(list);
    document.getElementById('reviewContinue').textContent =
      list.length ? `Send ${plural(list.length, 'record')} to NREMT` : 'Finish without sending';
  };
  box.querySelectorAll('.review-check').forEach(cb => cb.addEventListener('change', refresh));
  refresh();
  box.classList.remove('hidden');

  return new Promise((resolve, reject) => {
    run.cleanup.push(() => reject(new RunStopped()));
    document.getElementById('reviewContinue').addEventListener('click', () => {
      Object.assign(answers.send, choices());
      answers.confirmed = true;
      box.classList.add('hidden');
      resolve();
    });
  });
}

// ── Finish ─────────────────────────────────────────────────────────────────

function finishRun(run, tabId, selectedRecords, failed, sentAny) {
  if (currentRun !== run) return;
  endRun(); // also stops watching the tab, which is about to change page

  const sent = selectedRecords.filter(r => submitted[r.id]).length;
  const notSent = selectedRecords.length - sent - failed;
  setPhase('phase-submit', failed ? 'error' : 'done');
  setProgress(failed ? 'Finished, but some records were not accepted.' : 'All done!');

  const parts = [];
  if (sent)    parts.push(`<span class="ok">✓ ${sent} submitted</span>`);
  if (notSent) parts.push(`<span>– ${notSent} skipped</span>`);
  if (failed)  parts.push(`<span class="err">✗ ${failed} failed</span>`);
  document.getElementById('doneSummary').innerHTML = parts.join(' &nbsp;');
  document.getElementById('doneBar').classList.remove('hidden');
  document.getElementById('backToConfigBtn').disabled = false;
  if (failed) {
    showError('The reason is shown under each failed record. Retry sends only the ones that failed.', 'Retry failed');
  }

  // Take the user to the page where courses are assigned to categories. After a
  // failure stay put, so Retry comes first; the button in the note still works.
  document.getElementById('doneNote').classList.remove('hidden');
  document.getElementById('content').scrollTop = 0;
  if (sentAny && !failed) {
    chrome.tabs.update(tabId, { url: NREMT_ASSIGN_URL, active: true }).catch(() => {});
  }
  if (!failed && sent) {
    document.getElementById('donatePanel').classList.remove('hidden');
    document.getElementById('donateToggle').classList.add('active');
  }
}
