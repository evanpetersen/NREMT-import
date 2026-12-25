const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { browser, tsPage, summaryHtml, until, DETAIL, ROWS, A } = require('./helpers');

test('importing from the credential detail page opens the summary', async () => {
  const e = await browser({ rows: ROWS, startUrl: DETAIL });
  await e.import();
  assert.equal(e.$$('#recordsBody .record').length, 3);
});

test('choices survive Back, and the approver is remembered', async () => {
  const local = {};
  const e = await browser({ rows: ROWS, local, loggedIn: false });
  await e.import();
  e.set('#globalApprovedBy', 'Utah'); e.set('.row-check', false);
  e.submit(); e.$('#backToConfigBtn').click();
  await until(() => e.$('#recordsBody'));
  assert.equal(e.$$('.row-check:checked').length, 2);
  assert.equal(e.$('#globalApprovedBy').value, 'Utah');
  const again = await browser({ rows: ROWS, local });
  await again.import();
  assert.equal(again.$('#globalApprovedBy').value, 'Utah');
});

test('unreadable rows are reported, not dropped silently', async () => {
  const e = await browser({ rows: [...ROWS, ['', 'No date', 'x', '1 hour(s)'], ['Apr 1, 2026', 'No hours', 'x', 'User Defined hour(s)']] });
  await e.import();
  assert.equal(e.$$('#recordsBody .record').length, 3);
  assert.match(e.$('#skippedNotice').textContent, /2 rows.*No date.*No hours/s);
});

test('table is found by heading; missing table is an error', () => {
  assert.match(tsPage('<table></table><table></table>')({ action: 'scrape' }).error, /not found/);
  const after = tsPage(summaryHtml(ROWS) + '<table><tr><td>footer</td></tr></table>')({ action: 'scrape' });
  assert.equal(after.records.length, 3);
});

test('dates do not shift in any time zone', () => {
  for (const tz of ['America/Denver', 'Europe/Berlin', 'Pacific/Auckland']) {
    const out = execFileSync(process.execPath, ['-e', `process.env.TZ='${tz}';
      const {tsPage,summaryHtml}=require('./test/helpers');
      const w=new Date('Apr 4, 2026').getTimezoneOffset();
      console.log(w, tsPage(summaryHtml([['Apr 4, 2026','A','x','1 hour(s)']]))({action:'scrape'}).records[0].dateCompleted)`],
      { cwd: require('node:path').join(__dirname, '..') }).toString().trim();
    assert.match(out, /^-?[1-9]\d* 2026-04-04$/, tz);
  }
});
