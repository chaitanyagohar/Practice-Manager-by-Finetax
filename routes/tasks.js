const { today, nextDate } = require('../lib/practice-days');
const { str, date, check, choice, uid } = require('../lib/input');
const { visible, find, search } = require('../lib/visibility');
const { member } = require('./users');
const categories = [
  'GST Return',
  'TDS Return',
  'Income Tax Return',
  'Tax Audit',
  'Statutory Audit',
  'ROC/MCA Filing',
  'Advance Tax',
  'Bookkeeping',
  'Assessment/Notice',
  'Other',
];
const cadences = ['None', 'Weekly', 'Monthly', 'Quarterly', 'Yearly'];
async function change(db, { body, params: { id } }) {
  const current = id ? find((await visible(db)).tasks, id) : {};
  check(!current.agreementId, 'Open Month close to update this service', 409);
  const b = { ...current, ...body };
  const patch = {
    notes: str(b.notes, 4000),
    status: choice(body.status || current.stage || 'Pending', ['Pending', 'In Progress', 'Completed']),
  };
  if (db.can('tasks.manage')) {
    if (b.clientId) await db.get('clients', b.clientId);
    const owner = b.ownerId && (await member(db, b.ownerId));
    Object.assign(patch, {
      clientId: b.clientId || null,
      title: str(b.title, 180, true),
      category: choice(b.category || 'Other', categories),
      priority: choice(b.priority || 'Medium', ['Low', 'Medium', 'High']),
      ownerId: owner?.id || '',
      assignedTo: owner?.name || '',
      dueDate: date(b.dueDate, true),
      recurrence: choice(b.recurrence || 'None', cadences),
    });
    if (patch.recurrence !== 'None') {
      patch.seriesId = current.seriesId || uid();
      patch.period = patch.dueDate;
      patch.anchor =
        patch.dueDate === current.dueDate && patch.recurrence === current.recurrence
          ? current.anchor
          : patch.dueDate;
    } else {
      patch.seriesId = null;
      patch.period = null;
      patch.anchor = null;
    }
  } else {
    check(id && current.ownerId === db.actor, 'Only the owner can update progress', 403);
    check(
      Object.keys(body).every((k) => ['notes', 'status'].includes(k)),
      'Only notes and status can be changed',
      403,
    );
  }
  const task = id ? await db.edit('tasks', id, patch) : await db.create('tasks', patch);
  const nextOccurrence =
    task.status === 'Completed' && current.stage !== 'Completed' && task.seriesId
      ? await extend(db, task, await db.all('tasks'))
      : null;
  return { ...task, nextOccurrence };
}
async function extend(db, t, rows) {
  if (
    !t.seriesId ||
    t.agreementId ||
    t.recurrence === 'None' ||
    rows.some((o) => o.seriesId === t.seriesId && o.dueDate > t.dueDate)
  )
    return null;
  const due = nextDate(
    t.dueDate,
    t.recurrence,
    rows.filter((o) => o.seriesId === t.seriesId).map((o) => o.dueDate),
  );
  const { id, createdAt, status, notes, ...base } = t;
  return db.create('tasks', { ...base, dueDate: due, period: due, status: 'Pending', notes: '' });
}
async function schedule(db, through) {
  const all = await db.all('tasks'),
    active = new Map();
  for (const t of all)
    if (
      t.seriesId &&
      !t.agreementId &&
      (!active.has(t.seriesId) || active.get(t.seriesId).dueDate < t.dueDate)
    )
      active.set(t.seriesId, t);
  let count = 0;
  for (let task of active.values()) {
    while (task.dueDate < through) {
      const next = nextDate(
        task.dueDate,
        task.recurrence,
        all.filter((t) => t.seriesId === task.seriesId).map((o) => o.dueDate),
      );
      if (!next || next > through) break;
      task = await extend(db, task, all);
      if (!task) break;
      all.push(task);
      count++;
      check(count <= 2000, 'Run a smaller scheduling batch');
    }
  }
  return count;
}
module.exports = ({ route }) => {
  route('get', 'tasks/meta/categories', null, () => categories);
  route('get', 'tasks/meta/recurrence-options', null, () => cadences);
  route('get', 'tasks', null, async (db, { query: q }) =>
    search((await visible(db)).tasks, q, ['clientId', 'assignedTo', 'status', 'category', 'seriesId'])
      .filter((t) => (!q.from || t.dueDate >= q.from) && (!q.to || t.dueDate <= q.to))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
  );
  route('get', 'tasks/:id', null, async (db, r) => find((await visible(db)).tasks, r.params.id));
  route('post', 'tasks', 'tasks.manage', change);
  route('put', 'tasks/:id', null, change);
  route('delete', 'tasks/:id', 'tasks.manage', async (db, { params: { id } }) => {
    const task = await db.get('tasks', id);
    check(
      !task.agreementId && !(await db.all('time')).some((e) => e.taskId === id),
      'Linked tasks must be retained',
      409,
    );
    return db.remove('tasks', id);
  });
};
module.exports.schedule = schedule;
