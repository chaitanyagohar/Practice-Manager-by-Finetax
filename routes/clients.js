const { member } = require('./users');
const { visible, search, find } = require('../lib/visibility');
const { check, str, pick, choice } = require('../lib/input');
async function save(db, { params: { id }, body }) {
  const old = id ? await db.get('clients', id) : {};
  const b = { ...old, ...body };
  const owner = b.ownerId ? await member(db, b.ownerId) : null;
  const data = {
    ...pick(b, 'pan gstin email phone address state notes'),
    type: str(b.type) || 'Individual',
    name: str(b.name, 180, true),
    status: choice(b.status || 'Active', ['Active', 'Inactive']),
    ownerId: owner?.id || '',
    assignedTo: owner?.name || '',
  };
  if (data.gstin) {
    data.gstin = data.gstin.toUpperCase();
    check(
      !(await db.all('clients')).some((c) => c.id !== id && c.gstin === data.gstin),
      'GSTIN already exists',
      409,
    );
  }
  if (id && data.status === 'Inactive')
    check(
      !(await db.all('agreements')).some((a) => a.clientId === id && !a.end),
      'End active monthly services first',
      409,
    );
  if (id && (data.email !== old.email || data.phone !== old.phone || data.status === 'Inactive')) {
    const pref = await db.get('consent', id, false);
    if (pref?.active) {
      await db.edit('consent', id, { active: false, contact: null, reference: null });
      await db.audit('consent.reset', id);
    }
    for (const t of await db.all('tasks'))
      if (t.clientId === id && t.phase === 'Requested') {
        const link = await db.get('links', t.id, false);
        if (link?.state === 'open') await db.edit('links', t.id, { state: 'closed', digest: null });
      }
  }
  return id ? db.edit('clients', id, data) : db.create('clients', data);
}
module.exports = ({ route }) => {
  route('get', 'clients', null, async (db, r) =>
    search((await visible(db)).clients, r.query, []).sort((a, b) => a.name.localeCompare(b.name)),
  );
  route('get', 'clients/:id', null, async (db, r) => find((await visible(db)).clients, r.params.id));
  route('post', 'clients', 'clients.manage', save);
  route('put', 'clients/:id', 'clients.manage', save);
  route('delete', 'clients/:id', 'admin', async (db, { params: { id } }) => {
    const linked = await db.q("SELECT 1 FROM duesk.records WHERE firm=$1 AND data->>'clientId'=$2 LIMIT 1", [
      db.firm,
      id,
    ]);
    check(!linked.length, 'This client has related records. Mark inactive instead.', 409);
    return db.remove('clients', id);
  });
};
module.exports.save = save;
