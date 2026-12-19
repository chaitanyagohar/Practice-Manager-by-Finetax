const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { check, str, slug } = require('../lib/input');
const { today } = require('../lib/practice-days');
const permissions = {
  'time.viewAll': 'Read team time and totals',
  'clients.manage': 'Manage all clients and their documents',
  'tasks.manage': 'Manage all tasks and see client details',
  'billing.manage': 'Manage billing and quotations, view clients',
  'work.review': 'Review services assigned to you',
  'leads.manage': 'Manage all enquiries',
};
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const profile = ({ id, name, role, customRoleId, username, email, active }) => ({
  id,
  name,
  role,
  customRoleId,
  username,
  email,
  active,
});
async function password(x) {
  check(
    typeof x === 'string' && x.length >= 12 && Buffer.byteLength(x) <= 72,
    'Use at least 12 characters and up to 72 bytes',
  );
  return bcrypt.hash(x, 11);
}
async function provision(store, firm, name, username, pw) {
  const passwordHash = await password(pw);
  return store.scope(
    firm,
    true,
    async (db) => {
      const user = await db.create('users', {
        username: str(username, 60, true).toLowerCase(),
        name: 'Partner',
        passwordHash,
        active: true,
        role: 'admin',
      });
      await db.create('settings', {
        id: 'firm',
        firmName: str(name, 120, true),
        invoicePrefix: 'INV',
        defaultGSTRate: 18,
      });
      await db.create('counters', { id: 'invoice', year: +today().slice(0, 4), seq: 0 });
      return profile(user);
    },
    true,
  );
}
const denied = 'Check your workspace, username and password';
const cookie = 'duesk_sid';
const settings = (secure) => ({ httpOnly: true, path: '/', sameSite: 'strict', secure });
const fallback = bcrypt.hashSync(crypto.randomUUID(), 11);
function sessionCookie(req) {
  const token =
    (req.headers.cookie || '')
      .split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(cookie + '='))
      ?.slice(cookie.length + 1) || '';
  const [firm, key] = token.split('.');
  check(slug(firm) && /^[0-9a-f]{64}$/.test(key), 'Sign in to continue', 401);
  return { firm, digest: hash(token) };
}
async function login(store, req, res, secure) {
  const { workspace, username, password: pw } = req.body || {};
  const firm = str(workspace, 40).toLowerCase();
  check(slug(firm) && typeof pw === 'string' && Buffer.byteLength(pw) <= 72, denied, 401);
  const token = firm + '.' + crypto.randomBytes(32).toString('hex');
  const name = str(username, 60, true).toLowerCase();
  const member = await store.scope(firm, false, async (db) => {
    const [row] = await db.q(
      "SELECT data FROM duesk.records WHERE firm=$1 AND kind='users' AND lower(data->>'username')=$2",
      [firm, name],
    );
    return row?.data;
  });
  const match = await bcrypt.compare(pw, member?.passwordHash || fallback);
  check(match && member?.active, denied, 401);
  const user = await store.scope(firm, true, async (db) => {
    const current = await db.get('users', member.id);
    check(current.active && current.passwordHash === member.passwordHash, denied, 401);
    db.actor = member.id;
    if (!(await require('../lib/factor').verify(db, member.id, req.body.code))) return null;
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND expires<=now()', [firm]);
    await db.q("INSERT INTO duesk.sessions VALUES ($1,$2,$3,now()+interval '8 hours')", [
      firm,
      hash(token),
      member.id,
    ]);
    db.actor = member.id;
    await db.audit('session.started', member.id);
    return profile(current);
  });
  if (!user) return res.status(200).json({ requiresCode: true });
  res.cookie(cookie, token, { ...settings(secure), maxAge: 8 * 3600000 }).json(user);
}
async function authenticate(db, digest) {
  const [session] = await db.q(
    'SELECT member FROM duesk.sessions WHERE firm=$1 AND token=$2 AND expires>now()',
    [db.firm, digest],
  );
  const user = session && (await db.get('users', session.member, false));
  check(user?.active, 'Sign in to continue', 401);
  const role = user.customRoleId && (await db.get('roles', user.customRoleId, false));
  db.actor = user.id;
  db.user = profile(user);
  db.can = (key) => user.role === 'admin' || (key !== 'admin' && !!role?.permissions?.includes(key));
  db.require = (key) => check(db.can(key), 'This action needs additional access', 403);
  db.user.permissions = Object.keys(permissions).filter(db.can);
}
module.exports = {
  password,
  provision,
  profile,
  login,
  authenticate,
  sessionCookie,
  permissions,
  cookie,
  settings,
  hash,
};
