const { visible, find, search } = require('../lib/visibility');
const { number, date, check, str } = require('../lib/input');
async function own(db, id) {
  const row = await db.get('time', id);
  check(db.can('admin') || row.staffId === db.actor, 'Record unavailable', 404);
  return row;
}
async function save(db, { body, params: { id } }) {
  const old = id ? await own(db, id) : {};
  const b = { ...old, ...body };
  const v = await visible(db);
  const t = b.taskId && find(v.tasks, b.taskId);
  const clientId = b.clientId || t?.clientId || '';
  if (clientId) check(v.clientIds.has(clientId), 'Client unavailable', 404);
  if (t?.clientId) check(clientId === t.clientId, 'Task belongs to another client');
  const data = {
    clientId,
    taskId: t?.id || '',
    staff: old.staff || db.user.name,
    staffId: old.staffId || db.actor,
    date: date(b.date, true),
    minutes: number(b.minutes, 1, 1440, 0),
    notes: str(b.notes, 4000),
  };
  return id ? db.edit('time', id, data) : db.create('time', data);
}
module.exports = ({ route }) => {
  route('get', 'time', null, async (db, { query: q }) =>
    search(
      (await db.all('time')).filter(
        (e) =>
          (db.can('time.viewAll') || e.staffId === db.actor) &&
          (!q.from || e.date >= q.from) &&
          (!q.to || e.date <= q.to),
      ),
      q,
      ['staff', 'clientId', 'taskId'],
    ).sort((a, b) => b.date.localeCompare(a.date)),
  );
  route('get', 'time/summary', 'time.viewAll', async (db) => {
    const rows = await db.all('time');
    function total(k) {
      const out = Object.create(null);
      for (const r of rows) {
        const key = r[k] || '(unassigned)';
        out[key] = (out[key] || 0) + r.minutes;
      }
      return out;
    }
    return { byClient: total('clientId'), byTask: total('taskId'), byStaff: total('staffId') };
  });
  route('post', 'time', null, save);
  route('put', 'time/:id', null, save);
  route('delete', 'time/:id', null, async (db, { params: { id } }) => {
    await own(db, id);
    return db.remove('time', id);
  });
};
