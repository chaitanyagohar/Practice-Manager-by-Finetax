const { profile, password } = require('../middleware/auth');
const { str, check, choice } = require('../lib/input');
async function member(db, id) {
  const u = await db.get('users', id);
  check(u.active, 'Choose an active team member');
  return u;
}
async function change(db, { body: b, params: { id } }) {
  const prev = id ? await db.get('users', id) : {};
  const data = {
    ...profile(prev),
    name: str(b.name ?? prev.name, 120, true),
    email: str(b.email ?? prev.email, 200),
    role: choice(b.role ?? prev.role ?? 'staff', ['staff', 'admin']),
    active: b.active ?? prev.active ?? true,
    customRoleId: str(b.customRoleId ?? prev.customRoleId, 60),
  };
  delete data.id;
  check(typeof data.active === 'boolean');
  check(
    id !== db.actor || (data.active && data.role === 'admin'),
    'Keep your own administrator account active',
  );
  if (data.customRoleId) await db.get('roles', data.customRoleId);
  if (!id) data.username = str(b.username, 60, true).toLowerCase();
  if (!id || b.password) data.passwordHash = await password(b.password);
  if (id && (!data.active || b.password))
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND member=$2', [db.firm, id]);
  return profile(id ? await db.edit('users', id, data) : await db.create('users', data));
}
module.exports = ({ route }) => {
  route('get', 'users', 'admin', async (db) => (await db.all('users')).map(profile));
  route('get', 'members', null, async (db) =>
    (await db.all('users'))
      .filter((u) => u.active)
      .map(({ id, name, username, role, customRoleId }) => ({ id, name, username, role, customRoleId })),
  );
  route('post', 'users', 'admin', change);
  route('put', 'users/:id', 'admin', change);
  route('delete', 'users/:id', 'admin', async (db, r) => {
    r.body = { active: false };
    await change(db, r);
    return { ok: true };
  });
};
module.exports.member = member;
