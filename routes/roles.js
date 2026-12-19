const { permissions } = require('../middleware/auth');
const { check, str } = require('../lib/input');
function change(db, { body: b, params: { id } }) {
  check(
    Array.isArray(b.permissions) &&
      b.permissions.every((k) => typeof k === 'string' && Object.hasOwn(permissions, k)),
    'Unknown permission',
  );
  const data = { name: str(b.name, 80, true), permissions: [...new Set(b.permissions)] };
  return id ? db.edit('roles', id, data) : db.create('roles', data);
}
module.exports = ({ route }) => {
  route('get', 'roles/meta/permissions', 'admin', () =>
    Object.entries(permissions).map(([key, label]) => ({ key, label })),
  );
  route('get', 'roles', 'admin', (db) => db.all('roles'));
  route('post', 'roles', 'admin', change);
  route('put', 'roles/:id', 'admin', change);
  route('delete', 'roles/:id', 'admin', async (db, { params: { id } }) => {
    for (const u of await db.all('users'))
      if (u.customRoleId === id) await db.edit('users', u.id, { customRoleId: '' });
    return db.remove('roles', id);
  });
  route('get', 'audit', 'admin', (db) =>
    db.q(
      'SELECT event,actor,target,happened FROM duesk.audit WHERE firm=$1 ORDER BY happened DESC LIMIT 500',
      [db.firm],
    ),
  );
};
