const { check } = require('./input');
const { today } = require('./practice-days');
async function visible(db) {
  if (db.view) return db.view;
  const admin = db.can('admin'),
    edit = db.can('clients.manage'),
    allTasks = db.can('tasks.manage'),
    billing = db.can('billing.manage');
  const tasks = (await db.all('tasks')).filter(
    (t) => allTasks || t.ownerId === db.actor || (t.reviewerId === db.actor && db.can('work.review')),
  );
  const linked = new Set(tasks.map((t) => t.clientId));
  const docs = new Set();
  const clients = (await db.all('clients')).filter((c) => {
    if (edit || c.ownerId === db.actor || linked.has(c.id)) docs.add(c.id);
    return docs.has(c.id) || billing || allTasks;
  });
  const clientIds = new Set(clients.map((c) => c.id));
  const day = today();
  for (const t of tasks) {
    t.stage = t.status;
    t.late = t.status !== 'Completed' && t.dueDate < day;
    if (t.late) t.status = 'Overdue';
  }
  db.view = { clients, clientIds, docs, tasks, admin, billing, edit, allTasks };
  return db.view;
}
async function access(db, clientId) {
  const v = await visible(db);
  check(clientId ? v.docs.has(clientId) : v.admin, 'Record unavailable', 404);
}
function search(rows, q, keys) {
  return rows.filter(
    (row) =>
      keys.every((k) => !q[k] || row[k] === q[k]) &&
      (!q.search ||
        Object.values(row).some(
          (v) => typeof v === 'string' && v.toLowerCase().includes(String(q.search).toLowerCase()),
        )),
  );
}
function find(list, id) {
  const item = list.find((t) => t.id === id);
  check(item, 'Record unavailable', 404);
  return item;
}
module.exports = { visible, access, search, find };
