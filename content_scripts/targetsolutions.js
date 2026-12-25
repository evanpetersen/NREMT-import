chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action !== 'scrape') return;

  const tables = document.querySelectorAll('table');
  if (tables.length < 2) {
    sendResponse({ error: 'Completions table not found on this page.' });
    return true;
  }

  const completionsTable = tables[tables.length - 1];
  const rows = completionsTable.querySelectorAll('tr');
  const records = [];

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i].querySelectorAll('td');
    if (cells.length < 6) continue;

    const dateStr = cells[0].textContent.trim();
    const title = cells[1].textContent.trim();
    const topic = cells[2].textContent.trim();
    const creditedStr = cells[5].textContent.trim();

    if (!dateStr || !creditedStr) continue;

    // Convert "Apr 4, 2026" -> "2026-04-04"
    const parsed = new Date(dateStr);
    if (isNaN(parsed.getTime())) continue;
    // Use UTC parts to avoid timezone shifting the date
    const yyyy = parsed.getUTCFullYear();
    const mm = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getUTCDate()).padStart(2, '0');
    const dateCompleted = `${yyyy}-${mm}-${dd}`;

    // Convert "0.5 hours" -> hours=0.5, whole=0, minutes=30
    const hoursFloat = parseFloat(creditedStr);
    if (isNaN(hoursFloat)) continue;
    const wholeHours = Math.floor(hoursFloat);
    const minutes = Math.round((hoursFloat - wholeHours) * 60);

    records.push({
      dateCompleted,
      eventName: topic,
      description: title,
      hours: hoursFloat.toString(),
      'course-duration-hours': wholeHours.toString(),
      'course-duration-minutes': minutes.toString(),
    });
  }

  sendResponse({ records });
  return true;
});
