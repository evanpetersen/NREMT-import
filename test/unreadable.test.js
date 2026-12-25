// Waits out the real 15-second timeout, so it has a file (and process) of its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browser, until, ROWS } = require('./helpers');

test('unreadable transcript: asks before sending', { timeout: 30000 }, async () => {
  const e = await browser({ rows: ROWS, readable: false });
  await e.import(); e.submit();
  await until(() => e.shown('#reviewBox'), 20000);
  assert.equal(e.posts.length, 0);
  assert.ok(e.$('#unreadableNote'));
  e.$('#reviewContinue').click(); await e.done();
  assert.equal(e.posts.length, 3);
});
