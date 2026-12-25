const test = require('node:test');
const assert = require('node:assert/strict');
const { browser, until, wait, ROWS, A } = require('./helpers');

test('approver starts as Colorado, and a change is remembered', async () => {
  const local = {};
  const e = await browser({ rows: ROWS, local });
  await e.import();
  assert.equal(e.$('#globalApprovedBy').value, 'Colorado');
  e.set('#globalApprovedBy', 'White House Medical Unit');
  await wait(20);
  assert.equal(local.approver, 'White House Medical Unit');
  await e.go(); await e.done();
  assert.ok(e.posts.every(p => p.payload.approvedBy === 'White House Medical Unit' && p.payload.approvedById === '0'));
});

test('one record can have its own approver', async () => {
  const e = await browser({ rows: ROWS });
  await e.import();
  e.$('.change-approver').click();
  e.set('.row-approved-by', 'Utah');
  assert.match(e.$('.record').textContent, /Approved by Utah/);
  e.set('#globalApprovedBy', 'Texas'); // leaves the individual choice alone
  e.submit(); await until(() => e.shown('#reviewBox'));
  assert.match(e.$('#sendSummary').textContent.replace(/\s+/g, ' '), /Approved by Texas \(2\), Utah \(1\)/);
  await e.send(); await e.done();
  assert.deepEqual(e.posts.map(p => p.payload.approvedBy), ['Utah', 'Texas', 'Texas']);
});

test('select none and all', async () => {
  const e = await browser({ rows: ROWS });
  await e.import();
  e.$('#selectNone').click();
  assert.equal(e.$$('.row-check:checked').length, 0);
  assert.equal(e.$('#submitBtn').disabled, true);
  e.$('#selectAll').click();
  assert.equal(e.$$('.row-check:checked').length, 3);
});

test('records outside the dates are hidden, never sent, and keep their choice', async () => {
  const e = await browser({ rows: ROWS });
  await e.import();
  e.set('#dateFrom', '2026-04-05'); e.set('#dateTo', '2026-04-05'); // both ends included
  assert.equal(e.$$('.record').length, 1);
  assert.match(e.$('#recordCount').textContent, /1 of 3 selected · 1h · 2 outside dates/);
  e.$('#selectNone').click(); // only affects what is shown
  e.$('#clearDates').click();
  assert.equal(e.$$('.row-check:checked').length, 2);
  e.$('#selectAll').click();
  e.set('#dateTo', '2026-04-05');
  await e.go(); await e.done();
  assert.deepEqual(e.posts.map(p => p.title), ['Class A', 'Class B']);
});

test('date filter survives reopening the panel', async () => {
  const e = await browser({ rows: ROWS });
  await e.import();
  e.set('#dateFrom', '2026-04-06'); await wait(20);
  e.killPanel(); await e.openPanel();
  assert.equal(e.$('#dateFrom').value, '2026-04-06');
  assert.equal(e.$$('.record').length, 1);
});

test('final check shows totals, follows the choices, and sends nothing before the click', async () => {
  const e = await browser({ rows: ROWS, nremt: [A] });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'));
  const text = () => e.$('#sendSummary').textContent.replace(/\s+/g, ' ');
  assert.match(text(), /2 records, 1.25 hours/);
  assert.equal(e.$('#reviewContinue').textContent, 'Send 2 records to NREMT');
  assert.match(e.$('#recordsNote').textContent.replace(/\s+/g, ' '), /correct, in the right category and not already in NREMT/);
  e.set('.review-check', true);
  assert.match(text(), /3 records, 1.75 hours 2026-04-04 to 2026-04-06 Approved by Colorado 03 Trauma1h04 Medical0.5h05 Operations0.25h/);
  await wait(300);
  assert.equal(e.posts.length, 0);
  e.$('#backToConfigBtn').click(); await wait(100);
  assert.equal(e.posts.length, 0);
  assert.equal(e.$$('.record').length, 3);
});

test('nothing left to send finishes cleanly', async () => {
  const e = await browser({ rows: [ROWS[0]], nremt: [A] });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'));
  assert.equal(e.$('#reviewContinue').textContent, 'Finish without sending');
  await e.send(); await e.done();
  assert.equal(e.posts.length, 0);
  assert.match(e.$('#doneSummary').textContent, /1 skipped/);
});
