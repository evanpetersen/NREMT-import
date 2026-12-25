// Isolated-world content script. The token is found by the side panel and
// passed in the message.
if (!window.__nremtSubmitLoaded) {
  window.__nremtSubmitLoaded = true;

  const NREMT_API = 'https://education.nremt.org/api/event?bypass=true';
  let running = false;

  // The side panel may be closed while we work; that must not stop the run.
  function report(message) {
    try {
      const sent = chrome.runtime.sendMessage(message);
      if (sent && sent.catch) sent.catch(() => {});
    } catch (_) {}
  }

  async function processSubmission(records, token, runId) {
    let submitted = 0;
    let failed = 0;
    const total = records.length;

    for (let i = 0; i < total; i++) {
      const record = records[i];
      const id = record.id;
      report({ action: 'progress', runId, id, index: i, total });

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
          report({ action: 'authError', runId, id });
          return;
        }

        if (response.ok) {
          submitted++;
          report({ action: 'recordSuccess', runId, id });
        } else {
          failed++;
          const text = await response.text().catch(() => '');
          report({ action: 'recordFailed', runId, id, status: response.status, error: text });
        }
      } catch (err) {
        failed++;
        report({ action: 'recordFailed', runId, id, status: 0, error: err.message });
      }
    }

    report({ action: 'complete', runId, submitted, failed });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === 'submissionStatus') {
      sendResponse({ running });
      return;
    }
    if (message.action !== 'submitRecords') return;
    if (running) {
      sendResponse({ ok: false, busy: true });
      return;
    }
    running = true;
    sendResponse({ ok: true });
    processSubmission(message.records, message.token, message.runId)
      .finally(() => { running = false; });
  });
}
