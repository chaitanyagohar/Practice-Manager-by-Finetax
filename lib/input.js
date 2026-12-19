const { valid } = require('./practice-days');
function check(ok, msg = 'Invalid value', status = 400) {
  if (!ok) throw Object.assign(new Error(msg), { status, expose: true });
}
function str(x, max = 240, required = false) {
  const value = x ?? '';
  check(
    typeof value === 'string' && value.length <= max && !value.includes('\0'),
    'Check text length or format',
  );
  check(!required || value.trim(), 'Fill all required fields');
  return value.trim();
}
function date(x, required = false) {
  if (!required && !x) return '';
  check(valid(x) && x >= '1900-01-01' && x <= '2199-12-31', 'Enter a valid calendar date');
  return x;
}
function choice(x, values) {
  check(values.includes(x), 'Choose a listed value');
  return x;
}
function number(x, min, max, decimals = 2) {
  check(
    ['number', 'string'].includes(typeof x) &&
      String(x).trim() !== '' &&
      Number.isFinite(+x) &&
      +x >= min &&
      +x <= max &&
      Math.abs(Math.round(x * 10 ** decimals) - x * 10 ** decimals) < 0.00001,
    'Check the numeric value',
  );
  return +x;
}
function pick(body, keys) {
  const out = {};
  for (const key of keys.split(' '))
    if (body[key] !== undefined)
      out[key] = str(body[key], ['notes', 'summary', 'address', 'description'].includes(key) ? 4000 : 240);
  return out;
}
const uid = require('node:crypto').randomUUID;
const slug = (x) => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(x);
module.exports = { check, str, date, choice, number, pick, uid, slug };
