// Compares records about to be sent with what is already in NREMT.
//
// Identical TargetSolutions rows are legitimate (one class split into several
// segments), so matches are counted: two rows here and one in NREMT flags one.

function normalizeTopic(value) {
  return String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

// "05/03/2026" -> "2026-05-03"
function normalizeNremtDate(value) {
  const m = String(value).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
}

// existing:  [{ date, topic, hours }] as shown by NREMT
// submitted: records this import already sent; they account for some of existing
// Returns { [record.id]: { kind: 'same' | 'similar', topic } }
function findExisting(toSend, existing, submitted) {
  const pool = existing.map(e => ({
    date: normalizeNremtDate(e.date),
    topic: normalizeTopic(e.topic),
    label: String(e.topic).replace(/<[^>]*>/g, '').trim(),
    hours: parseFloat(e.hours),
  }));
  const take = (record, needTopic) => {
    const i = pool.findIndex(e =>
      e.date === record.dateCompleted &&
      Math.abs(e.hours - parseFloat(record.hours)) < 0.005 &&
      (!needTopic || e.topic === normalizeTopic(record.eventName)));
    return i < 0 ? null : pool.splice(i, 1)[0];
  };

  submitted.forEach(r => take(r, true));

  const matches = {};
  toSend.forEach(r => {
    const hit = take(r, true);
    if (hit) matches[r.id] = { kind: 'same', topic: hit.label };
  });
  // TargetSolutions can move a class to another topic after it was submitted.
  toSend.filter(r => !matches[r.id]).forEach(r => {
    const hit = take(r, false);
    if (hit) matches[r.id] = { kind: 'similar', topic: hit.label };
  });
  return matches;
}
