const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { browser, src, wait, until, EDU, LOGIN, ROWS } = require('./helpers');

test('an open edit-course page is never reloaded', async () => {
  const e = await browser({ rows: ROWS });
  e.tabs[0].active = true;
  const edit = e.open(EDU + '/edit-course/1'); edit.active = false;
  await wait(80);
  const loadedAt = edit.loadedAt;
  await e.import(); e.submit(); await e.done();
  assert.equal(edit.loadedAt, loadedAt);
  assert.equal(e.posts.length, 3);
});

test('logged out: waits for login, then continues', async () => {
  const e = await browser({ rows: ROWS, loggedIn: false });
  await e.import(); e.submit();
  await until(() => /Log in to NREMT/.test(e.$('#progressMsg').textContent));
  await wait(600);
  assert.ok(!e.shown('#errorBox')); assert.equal(e.posts.length, 0);
  e.loggedIn = true;
  e.load(e.tabs.find(t => t.url === LOGIN), 'https://my.nremt.org/dashboard'); // not the page we need
  await e.done();
  assert.equal(e.posts.length, 3);
});

test('unreadable transcript: asks before sending', { timeout: 30000 }, async () => {
  const e = await browser({ rows: ROWS, readable: false });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'), 20000);
  assert.equal(e.posts.length, 0);
  e.$('#reviewContinue').click(); await e.done();
  assert.equal(e.posts.length, 3);
});

test('transcript reader finds the right table and knows empty from not loaded', () => {
  const w = new JSDOM('<table><tr><th>Select</th></tr></table><table id="t"><tr><th>Date</th><th>Course Name</th><th>Credits</th></tr></table>', { runScripts: 'outside-only' }).window;
  const code = src('popup/popup.js');
  const fn = code.slice(code.indexOf('function _readEducationTable'), code.indexOf('function _getTokenFromPage'));
  let data = [], calls = [];
  w.jQuery = t => ({ DataTable: () => ({ rows: () => ({ data: () => ({ toArray: () => t.id === 't' ? data : [] }) }) }) });
  w.jQuery.fn = { dataTable: { isDataTable: () => true } };
  w.performance.getEntriesByType = () => calls;
  const read = () => w.eval(`(${fn.trim()})()`);
  assert.equal(read().ready, false);
  calls = [{ name: 'https://education.nremt.org/api/v2/event?license=1', responseEnd: 5 }];
  assert.equal(read().ready, true);
  data = [['04/04/2026', '<a>04 Medical</a>', 0.5]];
  assert.equal(read().rows[0].hours, '0.5');
});
