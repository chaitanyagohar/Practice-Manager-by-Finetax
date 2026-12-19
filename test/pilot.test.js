const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { connect } = require('../db/store');
const { createApp } = require('../server');
const { provision } = require('../middleware/auth');
const { uid } = require('../lib/input');
const { today, nextDate, valid } = require('../lib/practice-days');
const { due } = require('../routes/work');
const native = process.env.NATIVE_TEST === '1';
let s,
  adminStore,
  server,
  base,
  admin,
  other,
  first,
  second,
  member,
  client,
  clientB,
  staff,
  same,
  role,
  job,
  jobB,
  invoice;
const batch = uid().slice(0, 8),
  a = 'a-' + batch,
  b = 'b-' + batch,
  pw = uid(),
  period = '2027-01';
async function call(cookie, method, path, body, status = 200, headers = {}) {
  const file = body instanceof FormData;
  const res = await fetch(base + '/api/' + path, {
    method,
    headers: {
      'X-Duesk': '1',
      ...(cookie ? { cookie } : {}),
      ...(!file && body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: file ? body : JSON.stringify(body),
  });
  const data = (res.headers.get('content-type') || '').includes('application/json')
    ? await res.json()
    : Buffer.from(await res.arrayBuffer());
  assert.equal(res.status, status, method + ' ' + path + ' ' + (data.error || ''));
  if (path === 'auth/login' && status === 200) return res.headers.get('set-cookie').split(';')[0];
  return data;
}
const sign = (workspace, username = 'lead') =>
  call(null, 'POST', 'auth/login', { workspace, username, password: pw });
const get = (who, url, status) => call(who, 'GET', url, undefined, status);
const post = (who, url, data, status, key) =>
  call(who, 'POST', url, data, status, key ? { 'Idempotency-Key': key } : {});
const put = (who, url, data, status) => call(who, 'PUT', url, data, status);
const action = (who, action, note = '', status = 200, id = job.id) =>
  post(who, 'work/' + id + '/action', { action, period, note }, status);
before(async () => {
  s = await connect({ local: !native });
  adminStore = native ? await connect({ admin: true }) : s;
  first = await provision(adminStore, a, 'Firm A', 'lead', pw);
  second = await provision(adminStore, b, 'Firm B', 'lead', pw);
  server = createApp(s, { secure: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
  admin = await sign(a);
  other = await sign(b);
  member = await post(admin, 'users', { name: 'Mira', username: 'mira', password: pw });
  const twin = await post(admin, 'users', { name: 'Mira', username: 'second', password: pw });
  staff = await sign(a, 'mira');
  same = await sign(a, 'second');
  client = await post(admin, 'clients', { ownerId: member.id, name: 'Nila Studio' });
  clientB = await post(other, 'clients', { ownerId: second.id, name: 'Nila Studio' });
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await s?.close();
  if (native) await adminStore?.close();
});
test('IST midnight is independent of process time', () => {
  assert.equal(today(new Date('2026-12-31T18:29:59Z')), '2026-12-31');
  assert.equal(today(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
});
test('weekly, quarterly, yearly and month clipping recover the anchor', () => {
  assert.equal(nextDate('2026-12-29', 'Weekly'), '2027-01-05');
  assert.equal(nextDate('2027-01-31', 'Quarterly'), '2027-04-30');
  assert.equal(nextDate('2028-02-29', 'Yearly'), '2029-02-28');
  assert.equal(nextDate('2027-02-28', 'Monthly', ['2027-01-31']), '2027-03-31');
  assert.equal(nextDate('2027-02-28', 'Monthly', ['2027-01-30']), '2027-03-30');
  assert.equal(due({ day: 31, offset: 1 }, period), '2027-02-28');
  assert(!valid('2027-02-29'));
});
test('anonymous and foreign origin requests fail', async () => {
  await get(null, 'auth/me', 401);
  await call(admin, 'POST', 'clients', { name: 'X' }, 403, { 'Sec-Fetch-Site': 'cross-site' });
  await get(admin.replace(a + '.', b + '.'), 'auth/me', 401);
});
test('database policies filter even when the SQL omits the workspace predicate', async () => {
  await s.scope(a, false, async (d) => {
    const firms = await d.q('SELECT DISTINCT firm FROM duesk.records');
    assert.deepEqual(
      firms.map((r) => r.firm),
      [a],
    );
    assert.equal((await d.q('SELECT current_user AS u'))[0].u, 'duesk_app');
  });
  await assert.rejects(
    s.scope(a, true, (d) => d.q("INSERT INTO duesk.files VALUES ($1,'x',$2)", [b, Buffer.from('X')])),
    (e) => e.code === '42501',
  );
});
test('separate firms and staff with identical names see only assigned clients', async () => {
  assert.deepEqual(
    (await get(staff, 'clients')).map((x) => x.id),
    [client.id],
  );
  assert.equal((await get(same, 'clients')).length, 0);
  await get(other, 'clients/' + client.id, 404);
  await put(other, 'clients/' + client.id, { name: 'change' }, 404);
  await call(other, 'DELETE', 'clients/' + client.id, undefined, 404);
  await post(admin, 'clients', { name: 'C', ownerId: second.id }, 404);
  assert.equal((await get(admin, 'dashboard/summary')).activeClients, 1);
});
test('role metadata, validation, live grant and live revocation', async () => {
  await get(staff, 'roles', 403);
  await get(staff, 'time/summary', 403);
  assert((await get(admin, 'roles/meta/permissions')).some((p) => p.key === 'time.viewAll'));
  await post(admin, 'roles', { name: 'Bad', permissions: ['admin'] }, 400);
  role = await post(admin, 'roles', { name: 'Review', permissions: ['work.review', 'time.viewAll'] });
  await put(admin, 'users/' + member.id, { customRoleId: role.id });
  await get(staff, 'time/summary');
  await put(admin, 'roles/' + role.id, { name: 'Review', permissions: ['work.review'] });
  await get(staff, 'time/summary', 403);
  await put(other, 'users/' + second.id, { customRoleId: role.id }, 404);
  await put(admin, 'users/' + first.id, { active: false }, 400);
});
test('documents and logo bytes stay scoped to a firm', async () => {
  const form = new FormData();
  form.append('file', new Blob(['test-data']), 'sales.csv');
  form.append('clientId', client.id);
  const f = await post(staff, 'documents', form);
  const url = 'documents/' + f.id + '/download';
  assert.equal((await get(admin, url)).toString(), 'test-data');
  await get(same, url, 404);
  await get(other, url, 404);
  await call(other, 'DELETE', 'documents/' + f.id, undefined, 404);
  assert.equal((await get(other, 'documents')).length, 0);
  await post(staff, 'dashboard/settings/logo', form, 403);
  await s.scope(b, false, async (d) => assert.equal((await d.q('SELECT * FROM duesk.files')).length, 0));
});
test('discussion, time, lead and quote access follow identity and scope', async () => {
  const d = await post(staff, 'discussions', { summary: 'Meet', clientId: client.id, date: '2027-01-03' });
  await get(same, 'discussions/' + d.id, 404);
  await get(other, 'discussions/' + d.id, 404);
  await post(staff, 'time', { clientId: clientB.id, minutes: 20, date: today() }, 404);
  const t = await post(staff, 'time', { clientId: client.id, staff: 'Fake', minutes: 20, date: today() });
  assert.equal(t.staffId, member.id);
  await put(same, 'time/' + t.id, { minutes: 500 }, 404);
  await post(staff, 'leads', { name: 'New', phone: '1234', ownerId: first.id });
  assert.equal((await get(same, 'leads')).length, 0);
  await get(staff, 'quotations', 403);
  await get(staff, 'dashboard/settings', 403);
});
test('recurring tasks retain date, stage and response under repeated completion', async () => {
  const t = await post(admin, 'tasks', {
    title: 'Books',
    clientId: client.id,
    ownerId: member.id,
    dueDate: '2027-01-31',
    recurrence: 'Monthly',
  });
  await get(same, 'tasks/' + t.id, 404);
  await put(staff, 'tasks/' + t.id, { ownerId: first.id }, 403);
  const [x, y] = await Promise.all([1, 2].map(() => put(staff, 'tasks/' + t.id, { status: 'Completed' })));
  const next = x.nextOccurrence || y.nextOccurrence;
  assert.equal(next.title, 'Books');
  assert.equal(next.dueDate, '2027-02-28');
  const march = await put(admin, 'tasks/' + next.id, { status: 'Completed' });
  assert.equal(march.nextOccurrence.dueDate, '2027-03-31');
  assert.equal((await get(admin, 'tasks?seriesId=' + t.seriesId)).length, 3);
});
test('a late task keeps its preparation status and dashboard count', async () => {
  const t = await post(admin, 'tasks', {
    title: 'Late',
    ownerId: member.id,
    dueDate: '2020-01-01',
    status: 'In Progress',
  });
  const current = await get(staff, 'tasks/' + t.id);
  assert.equal(current.status, 'Overdue');
  assert.equal(current.stage, 'In Progress');
  assert((await get(staff, 'dashboard/summary')).overdueTasks > 0);
  await post(admin, 'tasks', { title: 'Invalid', dueDate: '2027-02-29' }, 400);
});
test('preview is read-only and rejects ambiguous records as a batch', async () => {
  const csv = 'externalId,name\nX,Cafe\nX,Different';
  const p = await post(admin, 'imports/preview', { csv });
  assert.equal(p.summary.errors, 1);
  await post(admin, 'imports/commit', { csv, token: p.token }, 400);
  await post(staff, 'imports/preview', { csv }, 403);
  assert.equal((await get(admin, 'clients')).length, 1);
});
test('100 services survive simultaneous retries and period generation with earlier work open', async () => {
  const csv = [
    'externalId,name,owner,service,reviewer,start,day,fee,billing,request',
    ...Array.from(
      { length: 100 },
      (_, i) => `C${i},Studio ${i},mira,Books,lead,2027-01,31,2500,fee,Register`,
    ),
  ].join('\n');
  const { token, summary } = await post(admin, 'imports/preview', { csv });
  assert.equal(summary.newServices, 100);
  await post(other, 'imports/commit', { csv, token }, 409);
  await Promise.all([1, 2].map(() => post(admin, 'imports/commit', { csv, token })));
  assert.equal((await get(admin, 'clients')).length, 101);
  assert.equal((await post(admin, 'imports/preview', { csv })).summary.unchanged, 100);
  await Promise.all([1, 2].map(() => post(admin, 'work/schedule', { period: '2027-02' })));
  const jobs = await get(admin, 'work?period=2027-02');
  assert.equal(jobs.length, 100);
  assert.equal(new Set(jobs.map((r) => r.taskId)).size, 100);
  assert(jobs.every((j) => j.dueDate === '2027-02-28'));
  assert.equal((await get(other, 'work?period=2027-02')).length, 0);
  assert(!(await get(other, 'imports/export')).toString().includes('Studio 8'));
  job = (await get(admin, 'work?period=' + period))[0];
});
test('foreign workspace references and shortcut completions are rejected', async () => {
  await action(other, 'create', '', 404);
  await put(admin, 'tasks/' + job.taskId, { status: 'Completed' }, 409);
  await action(admin, 'draft', '', 403);
  await action(staff, 'receive', '', 400);
  await action(staff, 'receive', 'Register v1');
  await action(admin, 'submit', '', 403);
  await action(staff, 'submit');
  await action(staff, 'approve', '', 403);
  await action(admin, 'return', '', 400);
  await action(admin, 'return', 'Recheck April total');
  await action(staff, 'submit');
  await action(admin, 'approve');
  await action(admin, 'deliver', '', 400);
  await action(admin, 'deliver', 'Ref 2038');
});
test('duplicate draft requests produce one bill, a PDF and zero collected', async () => {
  const [x, y] = await Promise.all([action(admin, 'draft'), action(admin, 'draft')]);
  assert.equal(x.invoiceId, y.invoiceId);
  invoice = await get(admin, 'invoices/' + x.invoiceId);
  assert.equal(invoice.amountPaid, 0);
  assert.equal(invoice.status, 'Draft');
  assert.equal((await get(admin, 'dashboard/summary')).outstanding, 0);
  assert.equal((await get(admin, 'invoices/' + invoice.id + '/pdf')).subarray(0, 4).toString(), '%PDF');
  await get(other, 'invoices/' + invoice.id + '/pdf', 404);
  await get(staff, 'invoices', 403);
  await call(admin, 'DELETE', 'invoices/' + invoice.id, undefined, 409);
  assert.equal((await get(admin, 'invoices')).length, 1);
});
const register = async (who, p) =>
  require('csv-parse/sync').parse(await get(who, 'work/register?period=' + p), { bom: true, columns: true });
test('month register includes missing work and keeps drafts outside receivables', async () => {
  const exportRows = await register(admin, period);
  assert.equal(exportRows.length, 100);
  const link = exportRows.find((r) => r['Agreement ID'] === job.id);
  assert.equal(link['Invoice status'], 'Draft');
  assert.equal(link['Invoice'], invoice.invoiceNumber);
  assert.equal(link['Outstanding INR'], '0');
  assert.equal(link['Owner login'], 'mira');
  assert.match(link['Client code'], /^C[0-9]+$/);
  const future = await register(admin, '2027-03');
  assert.equal(future.length, 100);
  assert(future.every((r) => r['Work stage'] === 'Missing task' && !r['Task ID']));
  await get(staff, 'work/register?period=' + period, 403);
  await get(admin, 'work/register?period=2027-13', 400);
  assert.equal((await register(other, period)).length, 0);
});
test('partial receipts update balances and cannot exceed the invoice', async () => {
  const url = 'invoices/' + invoice.id;
  const partial = await put(admin, url, { amountPaid: 300 });
  assert.equal(partial.status, 'Partially Paid');
  const line = (await register(admin, period)).find((r) => r['Agreement ID'] === job.id);
  assert.equal(line['Received INR'], '300');
  assert.equal(+line['Outstanding INR'], invoice.total - 300);
  assert.equal((await get(admin, 'dashboard/summary')).outstanding, invoice.total - 300);
  await put(admin, url, { amountPaid: invoice.total + 1 }, 400);
  const paid = await put(admin, url, { amountPaid: invoice.total });
  assert.equal(paid.status, 'Paid');
  assert.equal((await get(admin, 'dashboard/summary')).outstanding, 0);
});
test('retainer never creates an additional invoice', async () => {
  const data = {
    title: 'Payroll',
    day: 31,
    start: period,
    included: true,
    ownerId: member.id,
    reviewerId: first.id,
    clientId: client.id,
  };
  await post(admin, 'work', { ...data, ownerId: first.id }, 400);
  jobB = await post(admin, 'work', data);
  for (const [who, op] of [
    [staff, 'submit'],
    [admin, 'approve'],
    [admin, 'deliver'],
  ])
    await action(who, op, 'Proof', 200, jobB.id);
  await action(admin, 'draft', '', 403, jobB.id);
  assert.equal((await get(admin, 'invoices')).length, 1);
});
test('invoice transaction rolls back on a forced insert failure', async () => {
  const { create } = require('../routes/invoices');
  const read = () => s.scope(a, false, (d) => d.get('counters', 'invoice'));
  const expected = await read();
  await assert.rejects(
    s.scope(a, true, async (d) => {
      d.create = async () => {
        throw Error('Simulated lost write');
      };
      await create(d, { clientId: client.id, items: [{ description: 'Books', qty: 1, rate: 320 }] }, 'fail');
    }),
    /Simulated lost write/,
  );
  assert.deepEqual(await read(), expected);
});
test('eight concurrent invoices, duplicate keys and independent counters', async () => {
  const data = { clientId: client.id, items: [{ description: 'Books', qty: 1, rate: 4500 }] };
  const postBill = (k) => post(admin, 'invoices', data, 200, k);
  const invoices = await Promise.all(Array.from({ length: 8 }, (_, i) => postBill('request-' + i)));
  assert.equal(new Set(invoices.map((i) => i.invoiceNumber)).size, 8);
  const result = await postBill('request-0');
  assert.equal(result.id, invoices[0].id);
  await post(admin, 'invoices', { ...data, notes: 'altered' }, 409, 'request-0');
  const firstOther = await post(other, 'invoices', { ...data, clientId: clientB.id }, 200, 'request-0');
  assert(firstOther.invoiceNumber.endsWith('/001'));
  assert(invoice.invoiceNumber.endsWith('/001'));
});
test('acceptance links one quote to one recurring agreement on retry', async () => {
  const q = await post(admin, 'quotations', {
    clientName: 'Nila Studio',
    items: [{ desc: 'Audit', qty: 1, price: 2200 }],
    status: 'Accepted',
  });
  const data = {
    title: 'Audit',
    start: period,
    day: 12,
    clientId: client.id,
    ownerId: member.id,
    reviewerId: first.id,
    quoteId: q.id,
  };
  const x = await post(admin, 'work', data);
  assert.equal((await post(admin, 'work', data)).id, x.id);
  assert.equal(x.fee, 2200);
});
test('backup and restore work with a fresh identity and no carried sessions', async () => {
  const { backup, restore } = require('../scripts/archive');
  const snapshot = JSON.parse(JSON.stringify(await backup(s, a)));
  const copy = 'copy-' + batch;
  assert(!Object.hasOwn(snapshot, 'sessions'));
  assert.equal(snapshot.files.length, 1);
  await restore(adminStore, copy, snapshot);
  const restored = await sign(copy);
  await get(admin.replace(a + '.', copy + '.'), 'auth/me', 401);
  assert.equal((await get(restored, 'clients')).length, (await get(admin, 'clients')).length);
  const records = await get(restored, 'documents');
  assert.equal((await get(restored, 'documents/' + records[0].id + '/download')).toString(), 'test-data');
  assert.equal((await get(restored, 'invoices/' + invoice.id)).status, 'Paid');
  await assert.rejects(restore(adminStore, copy, snapshot), (e) => e.code === '23505');
  const missing = { ...snapshot, files: [] };
  await assert.rejects(restore(adminStore, 'missing-' + batch, missing), /File unavailable/);
  assert.equal((await s.scope('missing-' + batch, false, (d) => d.all('clients'))).length, 0);
});
test('a new owner can continue open work and end the service without losing history', async () => {
  const t = await post(admin, 'work', {
    title: 'Monthly advisory',
    start: period,
    day: 30,
    clientId: client.id,
    ownerId: member.id,
    reviewerId: first.id,
    fee: 1250,
  });
  const newOwner = (await get(admin, 'members')).find((m) => m.username === 'second');
  await post(admin, 'work/' + t.id + '/team', { ownerId: newOwner.id, reviewerId: first.id });
  await action(staff, 'submit', '', 404, t.id);
  await action(same, 'submit', '', 200, t.id);
  await post(admin, 'work/' + t.id + '/end', { period });
  assert(!(await get(admin, 'work?period=2027-02')).some((r) => r.id === t.id));
  assert((await get(admin, 'work?period=' + period)).some((r) => r.id === t.id));
});
test('malformed rows are rejected, preview goes stale on a conflicting insert', async () => {
  const csv = 'externalId,name\nUNQ,Leaf & Sons';
  const p = await post(admin, 'imports/preview', { csv });
  await post(admin, 'clients', { name: 'Leaf & Sons' });
  await post(admin, 'imports/commit', { csv, token: p.token }, 409);
  await post(admin, 'imports/preview', { csv: 'externalId,name\nT1,too,many' }, 400);
});
test('regular tasks appear in advance while their prior period remains open', async () => {
  const t = await post(admin, 'tasks', {
    clientId: client.id,
    title: 'Monthly checklist',
    ownerId: member.id,
    dueDate: '2027-01-31',
    recurrence: 'Monthly',
  });
  await post(admin, 'work/schedule', { period: '2027-03' });
  await post(admin, 'work/schedule', { period: '2027-03' });
  const tasks = await get(admin, 'tasks?seriesId=' + t.seriesId);
  assert.deepEqual(
    tasks.map((t) => t.dueDate),
    ['2027-01-31', '2027-02-28', '2027-03-31'],
  );
  assert(tasks.every((t) => t.stage === 'Pending'));
});
test('an unavailable data store returns an error instead of zero clients', async () => {
  const local = createApp(
    {
      scope: async () => {
        throw Error('Simulated outage');
      },
    },
    { secure: false },
  ).listen(0, '127.0.0.1');
  await once(local, 'listening');
  try {
    const res = await fetch('http://127.0.0.1:' + local.address().port + '/api/clients', {
      headers: { cookie: admin },
    });
    assert.equal(res.status, 503);
    assert((await res.json()).error);
  } finally {
    local.close();
  }
});

test('staff deactivation and logout revoke existing sessions', async () => {
  await put(admin, 'users/' + member.id, { active: false });
  await get(staff, 'auth/me', 401);
  await post(other, 'auth/logout', {});
  await get(other, 'auth/me', 401);
});

test('spreadsheet aliases and explicitly skipped columns map to one client', async () => {
  const csv =
    'Client Code,Client Name,Mobile,Private note,Old note\nCN44,Maple Books,1234567890,irrelevant,ignore';
  const { suggested: mapping } = await post(admin, 'imports/columns', { csv });
  assert.deepEqual(mapping, ['externalId', 'name', 'phone', '', '']);
  const { token } = await post(admin, 'imports/preview', { csv, mapping });
  await post(admin, 'imports/commit', { csv, token, mapping });
  const [client] = await get(admin, 'clients?search=Maple');
  assert.equal(client.phone, '1234567890');
  assert(!JSON.stringify(client).includes('irrelevant'));
});

test('the new calendar year resets its own counter once and a missing counter fails closed', async () => {
  const payload = { clientId: clientB.id, items: [{ description: 'Accounts', qty: 1, rate: 950 }] };
  const who = await sign(b);
  await s.scope(b, true, (d) => d.edit('counters', 'invoice', { year: +today().slice(0, 4) - 1, seq: 99 }));
  await put(who, 'dashboard/settings', { invoicePrefix: 'FYTEST' });
  const bill = await post(who, 'invoices', payload, 200, 'next-year');
  assert(bill.invoiceNumber.endsWith('/001'));
  assert((await post(who, 'invoices', payload, 200, 'second-in-year')).invoiceNumber.endsWith('/002'));
  await s.scope(b, true, (d) => d.remove('counters', 'invoice'));
  await post(who, 'invoices', payload, 404, 'missing');
});
test('logging in with a changed password revokes older sessions', async () => {
  const otherSession = await sign(a);
  const newPassword = uid();
  await post(admin, 'auth/change-password', { currentPassword: pw, newPassword });
  await get(otherSession, 'auth/me', 401);
  await get(admin, 'auth/me');
  await post(null, 'auth/login', { workspace: a, username: 'lead', password: newPassword });
});
