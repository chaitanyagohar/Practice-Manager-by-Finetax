const crypto = require('node:crypto');
const { TOTP, Secret } = require('otpauth');
const qr = require('qrcode');
const { check, str } = require('./input');
const bcrypt = require('bcryptjs');
const ephemeral = crypto.randomBytes(32);
function key(db) {
  const k = process.env.DUESK_MFA_KEY;
  if (!k && db.local) return ephemeral;
  check(/^[a-fA-F0-9]{64}$/.test(k || ''), 'Ask your administrator to configure the authenticator key', 503);
  return Buffer.from(k, 'hex');
}
function wrap(db, secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(db), iv);
  c.setAAD(Buffer.from(db.actor));
  const text = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), text]).toString('base64');
}
function unwrap(db, data) {
  const b = Buffer.from(data, 'base64');
  const c = crypto.createDecipheriv('aes-256-gcm', key(db), b.subarray(0, 12));
  c.setAAD(Buffer.from(db.actor));
  c.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString('utf8');
}
const otp = (name, secret) =>
  new TOTP({ issuer: 'Duesk', label: name, algorithm: 'SHA1', digits: 6, period: 30, secret });
const digest = (x) => crypto.createHash('sha256').update(x).digest('hex');
async function verify(db, id, code, confirm = false) {
  const factor = await db.get('factors', id, false);
  if (!confirm && !factor?.enabled) return true;
  const token = str(code, 48);
  if (!confirm && !token) return false;
  check(factor && (factor.enabled || factor.until > Date.now()), 'Set up the authenticator again.', 401);
  const recovery = digest(token.toLowerCase());
  if (!confirm && factor.codes.includes(recovery)) {
    await db.edit('factors', id, { codes: factor.codes.filter((c) => c !== recovery) });
    await db.audit('security.recovery-used', id);
    return true;
  }
  const current = Date.now();
  const delta = otp(id, unwrap(db, factor.secret)).validate({ token, window: 1, timestamp: current });
  const counter = Math.floor(current / 30000) + delta;
  check(delta !== null && counter > (factor.last ?? 0), 'Check the code or wait for the next one.', 401);
  await db.edit('factors', id, { last: counter });
  return true;
}
async function requirePassword(db, b) {
  const u = await db.get('users', db.actor);
  check(
    typeof b.password === 'string' &&
      Buffer.byteLength(b.password) <= 72 &&
      (await bcrypt.compare(b.password, u.passwordHash)),
    'Check your current password',
    401,
  );
}
function register({ route }) {
  route('get', 'security/status', null, async (db) => ({
    enabled: !!(await db.get('factors', db.actor, false))?.enabled,
  }));
  route('post', 'security/begin', null, async (db, { body }) => {
    await requirePassword(db, body);
    const prev = await db.get('factors', db.actor, false);
    check(!prev?.enabled, 'Already enabled', 409);
    const secret = new Secret({ size: 20 }).base32;
    const next = {
      id: db.actor,
      secret: wrap(db, secret),
      enabled: false,
      until: Date.now() + 600000,
      last: 0,
      codes: [],
    };
    if (prev) await db.edit('factors', db.actor, next);
    else await db.create('factors', next);
    const uri = otp(db.firm + ' / ' + db.user.username, secret).toString();
    return { secret, qr: await qr.toDataURL(uri, { margin: 2, width: 196 }) };
  });
  route('post', 'security/confirm', null, async (db, { body, digest: session }) => {
    const prev = await db.get('factors', db.actor);
    check(!prev.enabled, 'Already enabled', 409);
    await verify(db, db.actor, body.code, true);
    const codes = Array.from({ length: 6 }, () => crypto.randomBytes(12).toString('hex'));
    await db.edit('factors', db.actor, { enabled: true, until: 0, codes: codes.map(digest) });
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND member=$2 AND token<>$3', [
      db.firm,
      db.actor,
      session,
    ]);
    await db.audit('security.enabled', db.actor);
    return { codes };
  });
  route('post', 'security/disable', null, async (db, { body, digest: session }) => {
    await requirePassword(db, body);
    check(
      (await db.get('factors', db.actor))?.enabled && (await verify(db, db.actor, body.code)),
      'Enter your authenticator or recovery code',
      400,
    );
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND member=$2 AND token<>$3', [
      db.firm,
      db.actor,
      session,
    ]);
    await db.remove('factors', db.actor);
    await db.audit('security.disabled', db.actor);
    return { ok: true };
  });
}
module.exports = { register, verify };
