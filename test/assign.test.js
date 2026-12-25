const test = require('node:test');
const assert = require('node:assert/strict');
const { browser, until, wait, ROWS, A, EDU } = require('./helpers');
const ASSIGN = EDU + '/manageassignments';
const assignTabs = e => e.tabs.filter(t => t.url === ASSIGN);

test('after importing, NREMT opens the page for assigning courses', async () => {
  const e = await browser({ rows: ROWS });
  await e.import(); await e.go(); await e.done();
  await until(() => assignTabs(e).length === 1);
  assert.equal(e.tabs.length, 2); // the tab already in use, not another one
  assert.ok(e.shown('#doneNote'));
  assert.match(e.$('#doneNote').textContent, /Open a category.*Pick a course.*Assign/s);
  assert.ok(!e.shown('#errorBox'));
});

test('after a failure it stays put until Retry succeeds; the button still works', async () => {
  let bad = true;
  const e = await browser({ rows: ROWS, server: () => ({ status: bad ? 400 : 200 }) });
  await e.import(); await e.go(); await e.done(); await wait(100);
  assert.equal(assignTabs(e).length, 0);
  e.$('#assignBtn').click(); await wait(100);
  assert.equal(assignTabs(e).length, 1);
  bad = false;
  e.$('#retryBtn').click();
  await until(() => assignTabs(e).length === 2);
});

test('nothing sent: no page change, but the button is offered', async () => {
  const e = await browser({ rows: [ROWS[0]], nremt: [A] });
  await e.import(); await e.go(); await e.done(); await wait(100);
  assert.equal(assignTabs(e).length, 0);
  assert.ok(e.shown('#doneNote'));
});
