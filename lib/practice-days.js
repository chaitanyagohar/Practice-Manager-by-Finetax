'use strict';

// This release is for the India pilot. Store calendar dates as YYYY-MM-DD.
// Do arithmetic on UTC components; apply the firm zone only to real instants.
const zone = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
function today(now = new Date()) {
  const fields = Object.fromEntries(zone.formatToParts(now).map((x) => [x.type, x.value]));
  return [fields.year, fields.month, fields.day].join('-');
}
function valid(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(day + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === day;
}
function nextDate(day, cadence, history = []) {
  if (!valid(day)) throw new RangeError('Invalid due date');
  const d = new Date(day + 'T00:00:00Z');
  if (cadence === 'Weekly') {
    d.setUTCDate(d.getUTCDate() + 7);
  } else {
    const steps = new Map([
      ['Monthly', 1],
      ['Quarterly', 3],
      ['Yearly', 12],
    ]);
    const step = steps.get(cadence);
    if (!step) return null;
    // Recover a clipped day from consecutive, available history only. An
    // explicit move to a non-end-of-month date starts a new anchor.
    let anchor = d.getUTCDate();
    const prior = new Set(history);
    const cursor = new Date(d);
    for (let i = 0; i < 8; i++) {
      const last = new Date(cursor);
      last.setUTCMonth(last.getUTCMonth() + 1, 0);
      if (cursor.getUTCDate() !== last.getUTCDate()) break;
      cursor.setUTCMonth(cursor.getUTCMonth() - step + 1, 0);
      const month = cursor.toISOString().slice(0, 8);
      let candidate = null;
      for (let n = cursor.getUTCDate(); n >= anchor; n--) {
        const key = month + String(n).padStart(2, '0');
        if (prior.has(key)) {
          candidate = n;
          break;
        }
      }
      if (!candidate) break;
      cursor.setUTCDate(candidate);
      anchor = Math.max(anchor, candidate);
    }
    d.setUTCMonth(d.getUTCMonth() + step, 1);
    const last = new Date(d);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    d.setUTCDate(Math.min(anchor, last.getUTCDate()));
  }
  const result = d.toISOString().slice(0, 10);
  if (!valid(result)) throw new RangeError('Date falls outside supported years');
  return result;
}
module.exports = { today, valid, nextDate };
