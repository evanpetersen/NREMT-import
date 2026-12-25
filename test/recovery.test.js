const test = require('node:test');
const assert = require('node:assert/strict');
const { browser, wait, until, EDU, ROWS, SPLIT, A, titles, sent } = require('./helpers');

test('session expiry: Retry gets a new login and sends only the rest', async () => {
  let n = 0;
  const e = await browser({ rows: ROWS, server: (_p, auth) => ({ status: auth === 'Bearer token1' && ++n > 2 ? 401 : 200 }) });
  await e.import(); await e.go();
  await until(() => e.shown('#errorBox'));
  e.$('#retryBtn').click(); await e.done();
  assert.deepEqual(sent(e), ['Class A', 'Class B', 'Class C']);
  assert.ok(!e.shown('#reviewBox'));
});

test('session expiry between identical segments does not flag the unsent one', async () => {
  let n = 0;
  const e = await browser({ rows: SPLIT, server: () => ({ status: ++n === 2 ? 401 : 200 }) });
  await e.import(); await e.go();
  await until(() => e.shown('#errorBox'));
  e.$('#retryBtn').click(); await e.done();
  assert.equal(sent(e).length, 2);
});

test('rejections show the reason, and Retry sends only the failures', async () => {
  let bad = true;
  const e = await browser({ rows: ROWS, server: p => p.description === 'Class B' && bad ? { status: 400, body: '{"message":"Date outside cycle"}' } : { status: 200 } });
  await e.import(); await e.go(); await e.done();
  assert.match(e.$('#serr-1').textContent, /Date outside cycle \(HTTP 400\)/);
  assert.match(e.$('#doneSummary').textContent, /2 submitted.*1 failed/);
  bad = false;
  e.$('#retryBtn').click();
  await until(() => sent(e).length === 3); await e.done();
  assert.deepEqual(titles(e), ['Class A', 'Class B', 'Class C', 'Class B']);
});

test('Back is blocked while sending', async () => {
  const e = await browser({ rows: ROWS, server: async () => { await wait(150); return { status: 200 }; } });
  await e.import(); await e.go();
  await until(() => e.posts.length === 1);
  assert.equal(e.$('#backToConfigBtn').disabled, true);
  e.$('#backToConfigBtn').click();
  await e.done();
  assert.equal(e.posts.length, 3);
  assert.equal(e.$('#backToConfigBtn').disabled, false);
});

test('panel closed mid-run: no second run, and sent records stay marked', async () => {
  const e = await browser({ rows: ROWS, server: async () => { await wait(500); return { status: 200 }; } });
  await e.import(); await e.go();
  await until(() => e.posts.length === 1);
  e.killPanel(); await e.openPanel();
  assert.equal(e.$$('.record.sent').length, 1);
  e.submit();
  await until(() => e.shown('#errorBox'));
  assert.match(e.$('#errorMsg').textContent, /still running/);
  await until(() => e.posts.length === 3); await wait(80);
  e.$('#retryBtn').click(); await e.done();
  assert.equal(e.posts.length, 3);
});

test('NREMT tab closed mid-run: record in flight is caught on Retry', async () => {
  const e = await browser({ rows: ROWS, server: async () => { await wait(150); return { status: 200 }; } });
  await e.import(); await e.go();
  await until(() => e.posts.length === 1);
  await wait(20); // Class B is now in flight; NREMT will still accept it
  e.closeTab(e.tabs.find(t => t.url === EDU));
  e.killPanel(); // the closed tab can no longer report back
  assert.ok(e.shown('#errorBox'));
  await wait(400);
  e.session.submitted = { 0: true };
  await e.openPanel(); e.submit();
  await until(() => e.shown('#reviewBox'));
  assert.match(e.$('#reviewBox').textContent, /Class B/);
});
