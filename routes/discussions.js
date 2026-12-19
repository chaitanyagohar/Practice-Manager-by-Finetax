const { visible, access, find, search } = require('../lib/visibility');
const { date, check, str } = require('../lib/input');
async function list(db) {
  const v = await visible(db);
  return (await db.all('discussions')).filter((d) => v.docs.has(d.clientId));
}
async function save(db, { body, params: { id } }) {
  const old = id ? find(await list(db), id) : {};
  if (id)
    check(
      db.can('clients.manage') || old.staffId === db.actor,
      'Only the author can edit this discussion',
      403,
    );
  const b = { ...old, ...body },
    clientId = old.clientId || b.clientId;
  await access(db, clientId);
  const data = {
    clientId,
    date: date(b.date, true),
    summary: str(b.summary, 1000, true),
    notes: str(b.notes, 4000),
    staffId: old.staffId || db.actor,
    staff: old.staff || db.user.name,
    followUpDate: date(b.followUpDate),
    followUpDone: !!b.followUpDone,
  };
  return id ? db.edit('discussions', id, data) : db.create('discussions', data);
}
module.exports = ({ route }) => {
  route('get', 'discussions', null, async (db, r) =>
    search(await list(db), r.query, ['staff', 'clientId']).sort((a, b) => b.date.localeCompare(a.date)),
  );
  route('get', 'discussions/:id', null, async (db, r) => find(await list(db), r.params.id));
  route('post', 'discussions', null, save);
  route('put', 'discussions/:id', null, save);
  route('delete', 'discussions/:id', null, async (db, { params: { id } }) => {
    const d = find(await list(db), id);
    check(
      db.can('clients.manage') || d.staffId === db.actor,
      'Only the author can remove this discussion',
      403,
    );
    return db.remove('discussions', id);
  });
};
