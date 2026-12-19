const { str, check, choice, number, date } = require('../lib/input');
const { today } = require('../lib/practice-days');
const { member } = require('./users');
const { create } = require('./invoices');
const { schedule } = require('./tasks');
function month(m) {
  check(typeof m === 'string' && m.length === 7, 'Use YYYY-MM');
  date(m + '-01', true);
  return m;
}
function shift(m, n) {
  const d = new Date(month(m) + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
function due(a, p) {
  const m = shift(p, a.offset);
  const last = new Date(shift(m, 1) + '-01T00:00:00Z').getTime() - 86400000;
  return m + '-' + String(Math.min(a.day, new Date(last).getUTCDate())).padStart(2, '0');
}
function active(a, p) {
  return a.start <= p && (!a.end || p <= a.end);
}
async function reviewer(db, id) {
  const u = await member(db, id);
  const role = u.customRoleId && (await db.get('roles', u.customRoleId, false));
  check(u.role === 'admin' || role?.permissions.includes('work.review'), 'Reviewer needs review permission');
  return u;
}
async function agreement(db, b) {
  const client = await db.get('clients', b.clientId);
  check(client.status === 'Active', 'Choose an active client');
  const owner = await member(db, b.ownerId),
    review = await reviewer(db, b.reviewerId);
  check(owner.id !== review.id, 'Choose a different reviewer');
  const title = str(b.title, 150, true),
    start = month(b.start);
  const end = b.end ? month(b.end) : '';
  check(!end || end >= start, 'End must follow start');
  const prior = (
    await db.q(
      "SELECT data FROM duesk.records WHERE firm=$1 AND kind='agreements' AND data->>'clientId'=$2",
      [db.firm, client.id],
    )
  ).map((r) => r.data);
  const conflict = prior.find(
    (a) =>
      a.clientId === client.id &&
      a.title.toLowerCase() === title.toLowerCase() &&
      (!end || end >= a.start) &&
      (!a.end || a.end >= start),
  );
  check(!conflict, 'An active agreement already covers that service', 409);
  const included = b.included === true;
  const a = await db.create('agreements', {
    title,
    clientId: client.id,
    ownerId: owner.id,
    reviewerId: review.id,
    start,
    end,
    day: number(b.day, 1, 31, 0),
    offset: number(b.offset ?? 0, 0, 1, 0),
    fee: included ? 0 : number(b.fee, 0.01, 10000000),
    included,
    request: str(b.request),
    sourceId: str(b.sourceId),
  });
  return a;
}
async function generate(db, a, p) {
  check(active(a, p), 'Period outside agreement');
  const [row] = await db.q(
    "SELECT data FROM duesk.records WHERE firm=$1 AND kind='tasks' AND data->>'seriesId'=$2 AND data->>'period'=$3",
    [db.firm, a.id, p],
  );
  if (row) return row.data;
  const owner = await db.get('users', a.ownerId);
  return db.create('tasks', taskFor(a, owner, p, db.actor));
}
function taskFor(a, owner, p, actor) {
  return {
    title: a.title,
    clientId: a.clientId,
    seriesId: a.id,
    agreementId: a.id,
    period: p,
    dueDate: due(a, p),
    status: 'Pending',
    priority: 'Medium',
    category: 'Other',
    recurrence: 'Monthly',
    ownerId: owner.id,
    reviewerId: a.reviewerId,
    assignedTo: owner.name,
    phase: a.request ? 'Requested' : 'Preparing',
    request: a.request,
    history: [{ at: new Date().toISOString(), actor, action: 'Created' }],
  };
}
async function reconcile(db, through) {
  month(through);
  let expected = 0,
    created = 0;
  const existing = new Set(
    (await db.all('tasks')).filter((t) => t.agreementId).map((t) => t.agreementId + ':' + t.period),
  );
  for (const a of await db.all('agreements')) {
    for (let p = a.start; p <= through && active(a, p); p = shift(p, 1)) {
      expected++;
      if (existing.has(a.id + ':' + p)) continue;
      check(++created <= 5000, 'Generate a smaller range of months first');
      await generate(db, a, p);
    }
  }
  return {
    through,
    expected,
    created,
    regularAdded: await schedule(db, due({ day: 31, offset: 0 }, through)),
  };
}
async function board(db, p, register = false) {
  if (register) db.require('admin');
  month(p);
  const admin = db.can('admin'),
    billing = db.can('billing.manage');
  const day = today();
  const people = new Map(
    (
      await db.q(
        "SELECT id,data->>'name' AS name,data->>'username' AS username FROM duesk.records WHERE firm=$1 AND kind='users'",
        [db.firm],
      )
    ).map((u) => [u.id, u]),
  );
  const clients = new Map(
    (
      await db.q(
        "SELECT id,data->>'name' AS name,data->>'externalId' AS \"externalId\" FROM duesk.records WHERE firm=$1 AND kind='clients'",
        [db.firm],
      )
    ).map((u) => [u.id, u]),
  );
  const invoices = new Map(
    billing
      ? (
          await db.q(
            "SELECT i.data FROM duesk.records AS i JOIN duesk.records AS t ON t.firm=i.firm AND i.id=t.data->>'invoiceId' WHERE t.firm=$1 AND t.kind='tasks' AND t.data->>'period'=$2 AND i.kind='invoices'",
            [db.firm, p],
          )
        ).map(({ data: i }) => [i.id, i])
      : [],
  );
  const work = new Map((await db.periodTasks(p)).map((t) => [t.agreementId, t]));
  const rows = [];
  for (const a of await db.all('agreements')) {
    if (!active(a, p)) continue;
    const task = work.get(a.id),
      phase = task?.phase || 'Missing task';
    const ownerId = task?.ownerId || a.ownerId,
      reviewerId = task?.reviewerId || a.reviewerId;
    const prep = ownerId === db.actor,
      review = reviewerId === db.actor && db.can('work.review');
    if (!prep && !review && !admin && !billing) continue;
    const actions = [];
    if (!task && admin) actions.push('create');
    if (phase === 'Requested' && (prep || admin)) actions.push('receive');
    if (phase === 'Preparing' && prep) actions.push('submit');
    if (phase === 'In review' && review) actions.push('approve', 'return');
    if (phase === 'Proof needed' && (prep || review || admin)) actions.push('deliver');
    if (phase === 'Unbilled' && billing) actions.push('draft');
    if (phase === 'Unbilled' && admin) actions.push('waive');
    const invoice = billing && task?.invoiceId ? invoices.get(task.invoiceId) : null;
    const dueDate = due(a, p);
    rows.push({
      id: a.id,
      period: p,
      taskId: task?.id,
      submissionId: prep || admin || review ? task?.submissionId : undefined,
      client: clients.get(a.clientId).name,
      ...(register
        ? {
            clientCode: clients.get(a.clientId).externalId || a.clientId,
            ownerLogin: people.get(ownerId)?.username,
            reviewerLogin: people.get(reviewerId)?.username,
            total: invoice?.total,
            paid: invoice?.amountPaid,
            due: invoice && invoice.status !== 'Draft' ? +(invoice.total - invoice.amountPaid).toFixed(2) : 0,
          }
        : {}),
      title: a.title,
      owner: people.get(ownerId)?.name,
      reviewer: people.get(reviewerId)?.name,
      ownerId,
      reviewerId,
      end: a.end,
      request: a.request,
      phase,
      actions,
      dueDate,
      late: dueDate < day && task?.status !== 'Completed',
      fee: billing ? a.fee : null,
      included: a.included,
      invoiceId: invoice?.id,
      invoice: invoice?.invoiceNumber,
      invoiceStatus: invoice?.status,
      history: (task?.history || []).map((h) => ({
        ...h,
        actor: people.get(h.actor)?.name || (h.actor === 'portal' ? 'Client portal' : 'Scheduler'),
      })),
    });
  }
  return rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.client.localeCompare(b.client));
}
async function act(db, a, p, action, note) {
  const task = (await db.periodTasks(p)).find((t) => t.agreementId === a.id);
  if (task?.invoiceId && action === 'draft' && db.can('billing.manage')) return task;
  const row = (await board(db, p)).find((r) => r.id === a.id);
  check(row, 'Service unavailable', 404);
  if (action === 'create' && db.can('admin')) return generate(db, a, p);
  check(row.actions.includes(action), 'This step is unavailable. Refresh and check your role.', 403);
  const patch = {};
  const reason = str(note, 500, ['receive', 'return', 'deliver', 'waive'].includes(action));
  if (action === 'receive') {
    const link = await db.get('links', task.id, false);
    if (link?.state === 'open') await db.edit('links', task.id, { state: 'closed', digest: null });
    patch.phase = 'Preparing';
    patch.receipt = reason;
  }
  if (action === 'submit') {
    await reviewer(db, task.reviewerId);
    patch.phase = 'In review';
    patch.status = 'In Progress';
    patch.preparer = db.actor;
  }
  if (action === 'return') patch.phase = 'Preparing';
  if (action === 'approve') {
    check(task.preparer && task.preparer !== db.actor, 'A different reviewer is required', 403);
    patch.phase = 'Proof needed';
    patch.approvedBy = db.actor;
  }
  if (action === 'deliver') {
    check(task.approvedBy, 'Review required', 409);
    patch.phase = a.included ? 'Retainer' : 'Unbilled';
    patch.status = 'Completed';
    patch.proof = reason;
  }
  if (action === 'waive') patch.phase = 'Waived';
  if (action === 'draft') {
    check(task.proof && task.approvedBy && !a.included, 'Check billing eligibility', 409);
    const settings = await db.get('settings', 'firm');
    const invoice = await create(
      db,
      {
        clientId: a.clientId,
        items: [{ description: a.title + ' / ' + p, qty: 1, rate: a.fee }],
        gstRate: settings.defaultGSTRate,
      },
      'work:' + task.id,
      task.id,
    );
    patch.invoiceId = invoice.id;
    patch.phase = 'Draft ready';
  }
  patch.history = [...task.history, { actor: db.actor, at: new Date().toISOString(), action, note: reason }];
  await db.audit('work.' + action, task.id);
  return db.edit('tasks', task.id, patch);
}
module.exports = ({ route }) => {
  route('get', 'work', null, (db, r) => board(db, r.query.period || today().slice(0, 7)));
  route('post', 'work', 'admin', async (db, { body: b }) => {
    let input = b;
    if (b.quoteId) {
      const quote = await db.get('quotations', b.quoteId);
      check(quote.status === 'Accepted', 'Accept the quotation first');
      if (quote.agreementId) return db.get('agreements', quote.agreementId);
      input = { ...b, sourceId: quote.id, fee: quote.subtotal };
    }
    const a = await agreement(db, input);
    await generate(db, a, a.start);
    if (b.quoteId) await db.edit('quotations', b.quoteId, { agreementId: a.id });
    return a;
  });
  route('post', 'work/:id/team', 'admin', async (db, { body: b, params: { id } }) => {
    const a = await db.get('agreements', id);
    const owner = await member(db, b.ownerId),
      review = await reviewer(db, b.reviewerId);
    check(owner.id !== review.id, 'The reviewer must be a different person');
    const pending = (await db.all('tasks')).filter(
      (t) => t.agreementId === id && t.status !== 'Completed' && t.phase !== 'Proof needed',
    );
    for (const t of pending) {
      const reset = t.phase === 'In review' && t.ownerId !== owner.id;
      const row = {
        ownerId: owner.id,
        assignedTo: owner.name,
        reviewerId: review.id,
        history: [
          ...t.history,
          {
            actor: db.actor,
            at: new Date().toISOString(),
            action: 'Reassigned',
            note: owner.name + ' / ' + review.name,
          },
        ],
      };
      if (reset) {
        row.phase = 'Preparing';
        row.preparer = null;
      }
      await db.edit('tasks', t.id, row);
    }
    return db.edit('agreements', id, { ownerId: owner.id, reviewerId: review.id });
  });
  route('post', 'work/:id/end', 'admin', async (db, { params: { id }, body }) => {
    const a = await db.get('agreements', id),
      end = month(body.period);
    check(active(a, end), 'Period unavailable');
    const future = (await db.all('tasks')).some((t) => t.agreementId === id && t.period > end);
    check(!future, 'A later task already exists. End the agreement in the latest generated month.', 409);
    return db.edit('agreements', id, { end });
  });
  route('post', 'work/schedule', 'admin', (db, r) =>
    reconcile(db, r.body.period || shift(today().slice(0, 7), 1)),
  );
  route('post', 'work/:id/action', null, async (db, { body, params: { id } }) =>
    act(db, await db.get('agreements', id), month(body.period), body.action, body.note),
  );
};
Object.assign(module.exports, { agreement, generate, taskFor, reconcile, month, shift, due, board, act });
