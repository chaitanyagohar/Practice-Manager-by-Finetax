const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { login, profile, password, cookie, settings } = require('../middleware/auth');
const { check } = require('../lib/input');
module.exports = ({ app, store, route, secure }) => {
  app.post(
    '/api/auth/login',
    rateLimit({
      windowMs: 15 * 60000,
      limit: 40,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many attempts. Try later.' },
    }),
    async (req, res) => {
      const { hash } = require('../middleware/auth');
      const name = String(req.body?.username || '')
        .trim()
        .toLowerCase()
        .slice(0, 60);
      const firm = String(req.body?.workspace || '')
        .trim()
        .toLowerCase()
        .slice(0, 40);
      await store.limit(hash('login-ip:' + req.ip), 40, 900);
      await store.limit(hash(JSON.stringify(['login', firm, name, req.ip])), 12, 900);
      return login(store, req, res, secure);
    },
  );
  route('get', 'auth/me', null, async (db) => ({
    ...db.user,
    workspace: db.firm,
    firmName: (await db.get('settings', 'firm')).firmName,
  }));
  route('post', 'auth/close-sessions', null, async (db, { digest }) => {
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND member=$2 AND token<>$3', [
      db.firm,
      db.actor,
      digest,
    ]);
    await db.audit('sessions.revoked', db.actor);
    return { ok: true };
  });
  route('post', 'auth/logout', null, async (db, r) => {
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND token=$2', [db.firm, r.digest]);
    return (res) => res.clearCookie(cookie, settings(secure)).json({ ok: true });
  });
  route('post', 'auth/change-password', null, async (db, { body: b, digest }) => {
    const u = await db.get('users', db.actor);
    check(
      typeof b.currentPassword === 'string' && (await bcrypt.compare(b.currentPassword, u.passwordHash)),
      'Check current password',
    );
    await db.edit('users', u.id, { passwordHash: await password(b.newPassword) });
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND member=$2 AND token<>$3', [
      db.firm,
      u.id,
      digest,
    ]);
    return { ok: true };
  });
};
