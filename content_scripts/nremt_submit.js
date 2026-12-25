// Isolated-world content script. Token is extracted in the popup via
// chrome.scripting.executeScript (MAIN world) and passed in the message.
if (!window.__nremtSubmitLoaded) {
  window.__nremtSubmitLoaded = true;

  const NREMT_API = 'https://education.nremt.org/api/event?bypass=true';

  async function processSubmission(records, token) {
    let submitted = 0;
    let failed = 0;
    const total = records.length;

    for (let i = 0; i < total; i++) {
      const record = records[i];
      chrome.runtime.sendMessage({ action: 'progress', index: i, total });

      const payload = {
        'ignore-duplicate': 'true',
        'id': '0',
        'source': 'Manual',
        'postalCode': '',
        'eventTypeId': '1',
        'dateCompleted': record.dateCompleted,
        'eventName': record.eventName,
        'description': record.description,
        'setsCourseId': '',
        'certificationCourseId': '',
        'course-duration-hours': record['course-duration-hours'],
        'course-duration-minutes': record['course-duration-minutes'],
        'hours': record.hours,
        'attachments': {},
        'approvedById': '0',
        'approvedBy': record.approvedBy,
      };

      try {
        const response = await fetch(NREMT_API, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify(payload),
        });

        if (response.status === 401 || response.status === 403) {
          chrome.runtime.sendMessage({ action: 'authError', index: i });
          return;
        }

        if (response.ok) {
          submitted++;
          chrome.runtime.sendMessage({ action: 'recordSuccess', index: i });
        } else {
          failed++;
          const text = await response.text().catch(() => `HTTP ${response.status}`);
          chrome.runtime.sendMessage({ action: 'recordFailed', index: i, error: text });
        }
      } catch (err) {
        failed++;
        chrome.runtime.sendMessage({ action: 'recordFailed', index: i, error: err.message });
      }
    }

    chrome.runtime.sendMessage({ action: 'complete', submitted, failed });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action !== 'submitRecords') return;
    sendResponse({ ok: true });
    processSubmission(message.records, message.token);
  });
}
