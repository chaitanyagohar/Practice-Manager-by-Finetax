const { visible } = require('../lib/visibility');
const { check, str, pick, number } = require('../lib/input');
const days = require('../lib/practice-days');
const multer = require('multer');
async function getScopedData(db) {
  const { clients, tasks, admin } = await visible(db);
  const invoices = admin ? (await db.all('invoices')).filter((i) => i.status !== 'Draft') : [];
  return { clients, tasks, invoices, scoped: !admin };
}
module.exports = ({ route }) => {
  route('get', 'dashboard/settings', 'admin', (db) => db.get('settings', 'firm'));
  route('put', 'dashboard/settings', 'admin', async (db, { body: b }) => {
    const patch = pick(b, 'firmName firmAddress firmGSTIN firmPAN firmEmail firmPhone invoicePrefix');
    if ('invoicePrefix' in b)
      check(/^[a-zA-Z0-9-]{1,16}$/.test(patch.invoicePrefix), 'Use a short invoice prefix');
    if ('defaultGSTRate' in b) patch.defaultGSTRate = number(b.defaultGSTRate, 0, 100);
    return db.edit('settings', 'firm', patch);
  });
  route('get', 'dashboard/settings/logo', 'admin', async (db) => {
    const b = await db.file('logo');
    return (res) => res.type(b[0] === 137 ? 'image/png' : 'image/jpeg').send(b);
  });
  route(
    'post',
    'dashboard/settings/logo',
    'admin',
    async (db, { file }) => {
      const b = file?.buffer;
      check(
        b &&
          (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ||
            b.subarray(0, 3).toString('hex') === 'ffd8ff'),
        'Upload a PNG or JPG',
      );
      await db.q(
        "INSERT INTO duesk.files VALUES($1,'logo',$2) ON CONFLICT(firm,id) DO UPDATE SET bytes=EXCLUDED.bytes",
        [db.firm, b],
      );
      return db.edit('settings', 'firm', { firmLogoFile: 'logo' });
    },
    multer({ limits: { fileSize: 2097152, files: 1, fields: 0, parts: 2 } }).single('logo'),
  );
  route('get', 'dashboard/summary', null, async (db, req) => {
    // Use scoped data instead of raw db calls
    const { clients, tasks, invoices, scoped } = await getScopedData(db);

    const today = days.today();
    const in7 = days.nextDate(today, 'Weekly');

    const activeClients = clients.filter((c) => c.status !== 'Inactive').length;
    const pendingTasks = tasks.filter((t) => t.status !== 'Completed').length;
    const overdueTasks = tasks.filter((t) => t.status !== 'Completed' && t.dueDate < today).length;
    const upcomingTasks = tasks
      .filter((t) => t.status !== 'Completed' && t.dueDate >= today && t.dueDate <= in7)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const thisMonth = today.slice(0, 7);
    const invoicedThisMonth = invoices
      .filter((i) => (i.date || '').slice(0, 7) === thisMonth)
      .reduce((sum, i) => sum + (Number(i.total) || 0), 0);

    const outstanding = invoices
      .filter((i) => i.status !== 'Paid')
      .reduce((sum, i) => sum + Math.max(0, (Number(i.total) || 0) - (Number(i.amountPaid) || 0)), 0);

    return {
      scoped,
      activeClients,
      pendingTasks,
      overdueTasks,
      invoicedThisMonth: +invoicedThisMonth.toFixed(2),
      outstanding: +outstanding.toFixed(2),
      upcomingTasks: upcomingTasks.slice(0, 10),
    };
  });

  function computedTaskStatus(t, today) {
    if (t.status === 'Completed') return 'Completed';
    if (t.dueDate && t.dueDate < today) return 'Overdue';
    return t.status || 'Pending';
  }

  function monthKey(d) {
    return d.toISOString().slice(0, 7);
  }

  route('get', 'dashboard/analytics', null, async (db, req) => {
    // Use scoped data instead of raw db calls
    const { clients, tasks, scoped } = await getScopedData(db);

    const today = days.today();
    const now = new Date(today + 'T00:00:00Z');

    const activeClients = clients.filter((c) => c.status !== 'Inactive');
    const growthMonths = [];
    for (let i = 5; i >= 0; i--) {
      growthMonths.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
    }
    const clientGrowth = growthMonths.map((m) => ({
      month: m,
      count: activeClients.filter((c) => (c.createdAt || '').slice(0, 7) <= m).length,
    }));

    const taskByStatus = { Pending: 0, 'In Progress': 0, Overdue: 0, Completed: 0 };
    tasks.forEach((t) => {
      const s = computedTaskStatus(t, today);
      taskByStatus[s] = (taskByStatus[s] || 0) + 1;
    });

    const progressMonths = [];
    for (let i = -2; i <= 3; i++) {
      progressMonths.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1))));
    }
    const taskProgress = progressMonths.map((m) => {
      const inMonth = tasks.filter((t) => (t.dueDate || '').slice(0, 7) === m);
      const completed = inMonth.filter((t) => t.status === 'Completed').length;
      return { month: m, completed, open: inMonth.length - completed, total: inMonth.length };
    });

    const month = /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : today.slice(0, 7);
    const clientMap = {};
    clients.forEach((c) => {
      clientMap[c.id] = c.name;
    });
    const engagements = tasks
      .filter((t) => t.clientId && (t.dueDate || '').slice(0, 7) === month)
      .map((t) => ({
        id: t.id,
        date: t.dueDate,
        title: t.title,
        category: t.category,
        clientId: t.clientId,
        clientName: clientMap[t.clientId] || 'Unknown',
        status: computedTaskStatus(t, today),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      scoped,
      activeClientCount: activeClients.length,
      clientGrowth,
      taskByStatus,
      taskProgress,
      engagementMonth: month,
      engagements,
    };
  });
};
