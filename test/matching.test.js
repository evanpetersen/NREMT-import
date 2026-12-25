const test = require('node:test');
const assert = require('node:assert/strict');
const { browser, until, ROWS, SPLIT, A, inNremt, titles, sent } = require('./helpers');

test('empty NREMT: everything is sent with only the final check', async () => {
  const e = await browser({ rows: ROWS });
  await e.import(); await e.go(); await e.done();
  assert.deepEqual(titles(e), ['Class A', 'Class B', 'Class C']);
  assert.equal(e.$$('.review-check').length, 0);
  const p = e.posts[2].payload;
  assert.equal(p.eventName, '05 Operations');
  assert.equal(p.description, 'Class C');
  assert.equal(p['course-duration-minutes'], '15');
  assert.equal(p.approvedBy, 'Colorado');
});

test('empty NREMT: identical segments are all sent', async () => {
  const e = await browser({ rows: SPLIT });
  await e.import(); await e.go(); await e.done();
  assert.equal(e.posts.length, 2);
});

test('same topic, day and hours in NREMT: asks, and skips by default', async () => {
  const e = await browser({ rows: ROWS, nremt: [A] });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'));
  assert.equal(e.posts.length, 0);
  assert.equal(e.$$('.review-check').length, 1);
  e.$('#reviewContinue').click(); await e.done();
  assert.deepEqual(titles(e), ['Class B', 'Class C']);
  assert.match(e.$('#doneSummary').textContent, /2 submitted.*1 skipped/);
});

test('a flagged record can still be sent', async () => {
  const e = await browser({ rows: ROWS, nremt: [A] });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'));
  e.$('.review-check').checked = true;
  e.$('#reviewContinue').click(); await e.done();
  assert.equal(e.posts.length, 3);
});

test('two segments, one already in NREMT: only one is flagged', async () => {
  const e = await browser({ rows: SPLIT, nremt: [A] });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'));
  assert.equal(e.$$('.review-check').length, 1);
  e.$('#reviewContinue').click(); await e.done();
  assert.equal(e.posts.length, 1);
});

test('different topic on the same day and hours: asks, and skips by default', async () => {
  const e = await browser({ rows: [ROWS[0]], nremt: [inNremt('04/04/2026', '05 Operations', '0.5')] });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'));
  assert.match(e.$('#reviewBox').textContent, /listed in NREMT under "05 Operations"/);
  assert.equal(e.$('.review-check').checked, false);
  e.$('#reviewContinue').click(); await e.done();
  assert.equal(e.posts.length, 0);
});
