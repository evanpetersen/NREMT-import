function tsText(cell) {
  return cell ? cell.textContent.trim().replace(/\s+/g, ' ') : '';
}

// Find the completions table by its column headings rather than its position.
function tsFindCompletions() {
  for (const table of document.querySelectorAll('table')) {
    if (!table.rows.length) continue;
    const heads = Array.from(table.rows[0].cells, c => tsText(c).toLowerCase());
    const col = {
      date:     heads.findIndex(t => /^date\b/.test(t)),
      title:    heads.findIndex(t => /^title\b/.test(t)),
      topic:    heads.findIndex(t => /^applied topic\b/.test(t)),
      credited: heads.findIndex(t => /^credited\b/.test(t)),
    };
    if (Object.values(col).every(i => i >= 0)) return { table, col };
  }
  return null;
}

function tsScrape() {
  const found = tsFindCompletions();
  if (!found) return { error: 'Completions table not found on this page.' };

  const { table, col } = found;
  const records = [];
  const skipped = [];

  for (const row of Array.from(table.rows).slice(1)) {
    const dateStr     = tsText(row.cells[col.date]);
    const title       = tsText(row.cells[col.title]);
    const topic       = tsText(row.cells[col.topic]);
    const creditedStr = tsText(row.cells[col.credited]);
    if (!dateStr && !title && !creditedStr) continue; // blank or spacer row

    const parsed = new Date(dateStr);
    const hoursFloat = parseFloat(creditedStr);
    let reason = '';
    if (!dateStr) reason = 'no completion date';
    else if (isNaN(parsed.getTime())) reason = `unreadable date "${dateStr}"`;
    else if (!creditedStr) reason = 'no credited hours';
    else if (isNaN(hoursFloat)) reason = `unreadable hours "${creditedStr}"`;
    if (reason) {
      skipped.push({ title: title || '(untitled)', reason });
      continue;
    }

    // "Apr 4, 2026" parses as local midnight, so read it back in local time.
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');

    // "0.5 hour(s)" -> 0 hours, 30 minutes
    const totalMinutes = Math.round(hoursFloat * 60);

    records.push({
      dateCompleted: `${yyyy}-${mm}-${dd}`,
      eventName: topic,
      description: title,
      hours: hoursFloat.toString(),
      'course-duration-hours': Math.floor(totalMinutes / 60).toString(),
      'course-duration-minutes': (totalMinutes % 60).toString(),
    });
  }

  return { records, skipped };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'scrape') {
    sendResponse(tsScrape());
  } else if (message.action === 'summaryLink') {
    const link = document.querySelector('a[href*="c_pro_credentials.showUserCredentialSummary"]');
    sendResponse({ url: link ? link.href : null });
  }
});
