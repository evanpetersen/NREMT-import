const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 9000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await wait(30); }
  throw new Error('timed out: ' + fn);
}
function event() {
  const l = [];
  return { l, addListener: f => l.push(f), removeListener: f => { const i = l.indexOf(f); if (i >= 0) l.splice(i, 1); }, fire: (...a) => [...l].forEach(f => f(...a)) };
}
const SUMMARY = 'https://app.targetsolutions.com/x?fuseaction=c_pro_credentials.showUserCredentialSummary&credentialID=1';
const DETAIL = SUMMARY.replace('Summary', 'Detail');
const EDU = 'https://my.nremt.org/rwd/recertification/education';
const LOGIN = 'https://nremt.org/login?redirect=' + EDU;

// rows: [date, title, topic, credited]
function summaryHtml(rows) {
  return `<table><tr><th>Topic</th><th>Required</th></tr></table>
  <table><tr><th>Date ▼</th><th>Title</th><th>Applied Topic ▼</th><th>Provider Name</th><th>Provider Number</th><th>Credited</th></tr>
  ${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td></td><td></td><td>${r[3]}</td></tr>`).join('')}</table>`;
}
function tsPage(html) {
  const w = new JSDOM(html, { runScripts: 'outside-only', url: 'https://app.targetsolutions.com/' }).window;
  let L; w.chrome = { runtime: { onMessage: { addListener: f => { L = f; } } } };
  w.eval(src('content_scripts/targetsolutions.js'));
  return m => { let out; L(m, null, r => { out = r; }); return JSON.parse(JSON.stringify(out)); };
}

// A fake browser: side panel, service worker, TargetSolutions and NREMT.
// server(payload, auth) -> { status, body }; accepted posts join env.nremt.
async function browser({ rows = [], nremt = [], server, loggedIn = true, startUrl = SUMMARY, readable = true, local = {} } = {}) {
  const env = { nremt: [...nremt], posts: [], loggedIn, readable, tokenNo: 0, session: {}, local, tabs: [], reloads: 0 };
  const rt = event(), onUpdated = event(), onActivated = event(), onRemoved = event();
  const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
  const area = s => ({
    get: async k => Object.fromEntries([].concat(k).filter(x => x in s).map(x => [x, clone(s[x])])),
    set: async o => { Object.assign(s, clone(o)); },
    remove: async k => { [].concat(k).forEach(x => delete s[x]); },
  });
  const storage = { session: area(env.session), local: area(env.local) };

  function load(tab, url) {
    tab.url = url; tab.status = 'loading'; tab.handler = null; tab.dead = { v: true };
    onUpdated.fire(tab.id, { status: 'loading' }, tab);
    setTimeout(() => {
      if (url.startsWith(EDU) && !env.loggedIn) { tab.url = LOGIN; }
      else if (url.startsWith('https://my.nremt.org')) {
        env.session.nremtToken = 'token' + (++env.tokenNo);
        const page = new JSDOM('', { runScripts: 'outside-only', url }).window;
        const L = [];
        page.chrome = { runtime: { sendMessage: m => { rt.fire(m, {}, () => {}); return Promise.resolve(); }, onMessage: { addListener: f => L.push(f) } } };
        page.fetch = async (_u, o) => {
          const p = JSON.parse(o.body);
          const res = (await (server || (() => ({ status: 200 })))(p, o.headers.Authorization, env)) || { status: 200 };
          env.posts.push({ title: p.description, status: res.status, payload: p });
          if (res.status === 200) env.nremt.push({ date: p.dateCompleted.replace(/(\d+)-(\d+)-(\d+)/, '$2/$3/$1'), topic: p.eventName, hours: p.hours });
          return { ok: res.status === 200, status: res.status, text: async () => res.body || '' };
        };
        page.eval(src('content_scripts/nremt_submit.js'));
        tab.handler = m => { let r; L.forEach(f => f(m, null, x => { r = x; })); return r; };
        tab.rows = clone(env.nremt);
      } else if (url.includes('Summary')) tab.handler = tsPage(summaryHtml(rows));
      else if (url.includes('Detail')) tab.handler = tsPage(`<a href="${SUMMARY.replace(/&/g, '&amp;')}">print</a>`);
      tab.loadedAt = Date.now(); tab.status = 'complete';
      onUpdated.fire(tab.id, { status: 'complete' }, tab);
    }, 40);
  }
  env.load = load;
  env.open = url => { const tab = { id: env.tabs.length + 1, active: true }; env.tabs.push(tab); load(tab, url); return tab; };
  env.closeTab = tab => { env.tabs.splice(env.tabs.indexOf(tab), 1); onRemoved.fire(tab.id, {}); };
  const get = id => { const t = env.tabs.find(x => x.id === id); if (!t) throw new Error('no tab'); return t; };

  const sw = new JSDOM('', { runScripts: 'outside-only' }).window;
  sw.chrome = { sidePanel: { setPanelBehavior() {} }, webRequest: { onBeforeSendHeaders: event() }, storage, runtime: { onMessage: rt } };
  sw.eval(src('background/service_worker.js'));

  env.openPanel = async () => {
    const w = new JSDOM(src('popup/popup.html').replace(/<script.*<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://ext.test/' }).window;
    w.close = () => { env.closed = true; };
    const mine = [];
    const panelRt = { addListener: f => { mine.push(f); rt.addListener(f); }, removeListener: rt.removeListener };
    w.chrome = {
      storage, runtime: { onMessage: panelRt },
      scripting: { executeScript: async ({ target, func }) => {
        const t = get(target.tabId);
        if (!t.url.startsWith('https://my.nremt.org')) throw new Error('no access');
        if (func.name !== '_readEducationTable') return [{ result: null }];
        return [{ result: { loadedAt: t.loadedAt, ready: env.readable, rows: env.readable ? clone(t.rows) : [] } }];
      } },
      tabs: {
        query: async q => env.tabs.filter(t => !q.active || t.active),
        get: async id => ({ ...get(id) }), create: async ({ url }) => env.open(url),
        reload: async id => { env.reloads++; load(get(id), get(id).url === LOGIN ? EDU : get(id).url); },
        update: async (id, p) => { if (p.url) load(get(id), p.url); return get(id); },
        sendMessage: async (id, m) => { const t = get(id); if (!t.handler) throw new Error('no receiver'); return t.handler(m); },
        onUpdated, onActivated, onRemoved,
      },
    };
    env.killPanel = () => mine.forEach(rt.removeListener);
    // One script scope, as the page's own <script> tags share.
    w.eval(src('popup/matching.js') + '\n' + src('popup/popup.js'));
    w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
    env.w = w; env.$ = s => w.document.querySelector(s); env.$$ = s => [...w.document.querySelectorAll(s)];
    env.shown = s => { const e = env.$(s); return e && !e.classList.contains('hidden'); };
    env.set = (sel, v) => { const e = env.$(sel); if (typeof v === 'boolean') e.checked = v; else e.value = v; e.dispatchEvent(new w.Event('change')); };
    await wait(60);
  };
  if (startUrl) { env.open(startUrl); await wait(80); }
  await env.openPanel();
  env.import = async () => { await until(() => env.shown('#importBtn')); env.$('#importBtn').click(); await until(() => env.$('#recordsBody')); };
  env.submit = () => env.$('#submitBtn').click();
  env.send = async () => { await until(() => env.shown('#reviewBox')); env.$('#reviewContinue').click(); };
  env.go = async () => { env.submit(); await env.send(); };
  env.done = () => until(() => env.shown('#doneBar'));
  return env;
}
const ROWS = [
  ['Apr 4, 2026', 'Class A', '04 Medical', '0.5 hour(s)'],
  ['Apr 5, 2026', 'Class B', '03 Trauma', '1 hour(s)'],
  ['Apr 6, 2026', 'Class C', '05 Operations', '0.25 hour(s)'],
];
const SPLIT = [ROWS[0], ROWS[0]]; // one class, two identical segments
const inNremt = (date, topic, hours) => ({ date, topic: `<a href="#">${topic}</a>`, hours });
const A = inNremt('04/04/2026', '04 Medical', '0.5');
const titles = e => e.posts.map(p => p.title);
const sent = e => e.posts.filter(p => p.status === 200).map(p => p.title);

module.exports = { ROWS, SPLIT, A, inNremt, titles, sent, browser, tsPage, summaryHtml, src, wait, until, SUMMARY, DETAIL, EDU, LOGIN };
