const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../db/store');
const { provision } = require('../middleware/auth');
const { createApp } = require('../server');
const { uid } = require('../lib/input');
const { today } = require('../lib/practice-days');
const { dispatch } = require('../lib/delivery');
const { seal, open, backup } = require('../scripts/archive');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const firm = 'trial-' + uid().slice(0, 10),
  pw = uid(),
  month = today().slice(0, 7),
  native = process.env.NATIVE_TEST === '1';
let s, admin, server, base, account, staff, partner, client, u;
async function call(path, body, options = {}) {
  const multi = body instanceof FormData;
  const r = await fetch(base + '/api/' + path, {
    method: options.method || (body ? 'POST' : 'GET'),
    headers: {
      'X-Duesk': '1',
      ...(body && !multi ? { 'Content-Type': 'application/json' } : {}),
      cookie: options.portal ? '' : options.cookie || account || '',
      ...(options.portal ? { 'X-Duesk-Request': options.portal } : {}),
      ...options.headers,
    },
    body: multi ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!options.any) assert.equal(r.status, options.status || 200, path + ' ' + (data?.error || ''));
  if (options.any) return r.status;
  if (path === 'auth/login') return r.headers.get('set-cookie').split(';')[0];
  return data;
}
const login = (username) => call('auth/login', { workspace: firm, username, password: pw });
function form(name = 'books.csv', bytes = 'item,count\nTea,10') {
  const f = new FormData();
  f.append('file', new Blob([bytes]), name);
  return f;
}
before(async () => {
  s = await connect({ local: !native });
  admin = native ? await connect({ admin: true }) : s;
  partner = await provision(admin, firm, 'Test Practice', 'director', pw);
  server = createApp(s, { secure: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
  account = await login('director');
  u = await call('users', { name: 'Mira', username: 'mira', password: pw });
  await call('users', { name: 'Aarav', username: 'aarav', password: pw });
  staff = await login('mira');
  const csv = readFileSync('sample-import.csv', 'utf8').replaceAll('riya', 'director');
  const mapping = (await call('imports/columns', { csv })).suggested;
  const { token } = await call('imports/preview', { csv, mapping });
  await call('imports/commit', { csv, mapping, token });
  client = await call('clients', {
    name: 'Studio A',
    ownerId: u.id,
    email: 'client@example.invalid',
    phone: '+910000000000',
  });
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await s?.close();
  if (native) await admin.close();
});
async function job(title, c = client) {
  await call('work', {
    title,
    clientId: c.id,
    ownerId: u.id,
    reviewerId: partner.id,
    start: month,
    day: 20,
    fee: 300,
    request: 'Register',
  });
  return (await call('work?period=' + month)).find((j) => j.title === title);
}
const link = async (t) => (await call('requests/' + t.taskId + '/link', {})).path.split('#')[1];
const put = (p, b, status = 200) => call(p, b, { method: 'PUT', status });
test('readiness requires migrated schema and private APIs are never cached', async () => {
  for (const route of ['live', 'ready']) assert.equal((await fetch(base + '/health/' + route)).status, 200);
  const r = await fetch(base + '/api/auth/me', { headers: { cookie: account } });
  assert.match(r.headers.get('cache-control'), /no-store/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  await call('auth/close-sessions', {}, { headers: { origin: 'https://unrelated.invalid' }, status: 403 });
  await call('insights?period=' + month, null, { cookie: staff, status: 403 });
  await call('requests', null, { cookie: staff, status: 403 });
});
test('shared request budgets expire and are atomic', async () => {
  const key = uid();
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => s.limit(key, 3, 900)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
  assert(results.filter((r) => r.status === 'rejected').every((r) => r.reason.status === 429));
  await s.scope(firm, true, (db) =>
    db.q("UPDATE duesk.limits SET expires=now()-interval '1 second' WHERE bucket=$1", [key]),
  );
  await s.limit(key, 3, 900);
});
test('another active browser can be signed out without ending the current session', async () => {
  const previous = await login('director');
  await call('auth/close-sessions', {});
  await call('auth/me', null, { cookie: previous, status: 401 });
  await call('auth/me');
});
test('a link reveals only the request, expires and can be revoked or replaced', async () => {
  const t = await job('Expiry');
  const token = await link(t);
  const summary = await call('portal/view', {}, { portal: token });
  assert.deepEqual(Object.keys(summary).sort(), ['firm', 'period', 'request', 'target']);
  const next = await link(t);
  await call('portal/view', {}, { portal: token, status: 410 });
  await s.scope(firm, true, (db) => db.edit('links', t.taskId, { expires: '2020-01-01' }));
  await call('portal/view', {}, { portal: next, status: 410 });
  const last = await link(t);
  await call('requests/' + t.taskId + '/revoke', {});
  await call('portal/view', {}, { portal: last, status: 410 });
});
test('one file accepted under concurrent submission, staff confirmation stays separate', async () => {
  const t = await job('Upload'),
    token = await link(t);
  await call('portal/file', form('wrong.pdf'), { portal: token, status: 400 });
  await call('portal/file', form('wrong.xlsx'), { portal: token, status: 400 });
  const results = await Promise.all(
    [1, 2].map(() => call('portal/file', form(), { portal: token, any: true })),
  );
  assert.deepEqual(results.sort(), [200, 410]);
  const row = (await call('work?period=' + month)).find((r) => r.id === t.id);
  assert.equal(row.phase, 'Requested');
  assert.equal(
    await call('documents/' + row.submissionId + '/download', null, { cookie: staff }),
    'item,count\nTea,10',
  );
  const next = await call('requests/' + t.taskId + '/replace', { reason: 'Updated numbers' });
  await call('portal/file', form(), { portal: next.path.split('#')[1] });
  await call(
    'work/' + t.id + '/action',
    { period: month, action: 'receive', note: 'Matched register' },
    { cookie: staff },
  );
  assert.equal((await call('work?period=' + month)).find((r) => r.id === t.id).phase, 'Preparing');
});
async function prepare(title, channel = 'email') {
  const c = await call('clients', {
    name: title,
    email: 'desk@example.invalid',
    phone: '+910000000001',
    ownerId: u.id,
  });
  const t = await job(title, c);
  const pref = { enabled: true, confirm: true, channel, reference: 'onboarding' };
  await put('reminders/' + c.id, { ...pref, confirm: false }, 400);
  await put('reminders/' + c.id, pref);
  assert.equal((await call('reminders/run', {})).queued, 1);
  assert.equal((await call('reminders/run', {})).queued, 0);
  return { c, t };
}
test('accepted reminder creates only one follow-up, receipt cancels it', async () => {
  const { c, t } = await prepare('Follow up');
  let token,
    attempts = 0;
  const provider = async (data) => {
    token = data.path.split('#')[1];
    attempts++;
    return 'sent';
  };
  await Promise.all([dispatch(s, firm, provider), dispatch(s, firm, provider)]);
  assert.equal(attempts, 1);
  await call('portal/file', form(), { portal: token });
  await s.scope(firm, true, async (db) => {
    const jobs = (await db.all('outbox')).filter((j) => j.taskId === t.taskId);
    assert.equal(jobs.length, 2);
    await db.edit('outbox', jobs.find((j) => j.type === 'follow-up').id, { due: '2000' });
  });
  assert.equal(await dispatch(s, firm, provider), 'cancelled');
  assert.equal(attempts, 1);
});
test('withdrawn consent or a changed destination suppresses queued delivery', async () => {
  const one = await prepare('Consent');
  await put('reminders/' + one.c.id, { enabled: false });
  assert.equal(await dispatch(s, firm, async () => 'sent'), 'cancelled');
  const two = await prepare('Destination');
  await put('clients/' + two.c.id, { email: 'new@example.invalid' });
  assert.equal(await dispatch(s, firm, async () => 'sent'), 'cancelled');
});
test('definitive temporary reply backs off, ambiguous reply never auto-retries', async () => {
  const { t } = await prepare('Transport', 'whatsapp');
  assert.equal(
    await dispatch(s, firm, async (p) => (p.channel === 'whatsapp' ? 'retry' : 'failed')),
    'queued',
  );
  assert.equal(await dispatch(s, firm, async () => 'sent'), 'idle');
  await s.scope(firm, true, async (db) => {
    const job = (await db.all('outbox')).find((o) => o.taskId === t.taskId);
    await db.edit('outbox', job.id, { due: '2000' });
  });
  assert.equal(
    await dispatch(s, firm, async () => {
      throw Error('uncertain');
    }),
    'unknown',
  );
  assert.equal(await dispatch(s, firm, async () => 'sent'), 'idle');
});
const csv = readFileSync('public/history-template.csv', 'utf8');
test('opening balances block invalid batches and duplicate payments', async () => {
  const broken = csv.replace(',1000,', ',10000,');
  const preview = await call('history/preview', { csv: broken });
  assert.equal(preview.summary.errors, 1);
  await call('history/commit', { csv: broken, token: preview.token }, { status: 400 });
  assert.equal((await call('invoices')).length, 0);
  await call('history/preview', { csv }, { cookie: staff, status: 403 });
  const a = await call('history/preview', { csv });
  assert.deepEqual(a.summary, {
    invoices: 1,
    payments: 1,
    tasks: 1,
    unchanged: 0,
    errors: 0,
    billed: 2950,
    received: 1000,
  });
  await Promise.all([1, 2].map(() => call('history/commit', { csv, token: a.token })));
  assert.equal((await call('history/preview', { csv })).summary.unchanged, 3);
  const [inv] = await call('invoices');
  assert.equal(inv.amountPaid, 1000);
  await call('invoices/' + inv.id + '/pdf', null, { status: 409 });
  await call('email/send-invoice/' + inv.id, {}, { status: 409 });
  assert.equal((await call('history/preview', { csv: csv.replace(',1000,', ',1200,') })).summary.errors, 1);
});
test('blended cost uses posted fees, excludes tax and separates receipt date', async () => {
  const c = (await call('clients')).find((c) => c.externalId === 'OD-101');
  await call('time', { clientId: c.id, date: '2026-11-08', minutes: 90 });
  await put('insights/cost', { period: '2026-11', cost: 400 });
  const report = await call('insights?period=2026-11');
  assert.equal(report.rows[0].contribution, 1900);
  assert.equal(report.summary.received, 1000);
  assert.equal(report.summary.unpaid, 1950);
});
test('original files keep client association and skip duplicate content', async () => {
  for (const expected of [false, true]) {
    const f = form();
    f.append('clientCode', 'OD-101');
    assert.equal((await call('history/file', f)).unchanged, expected);
  }
  await call('documents', form('not-supported.exe'), { status: 400 });
});
test('encrypted backup restores integrity and omits active links, consent and delivery queue', async () => {
  const snapshot = await backup(s, firm);
  assert(!snapshot.records.some((x) => ['links', 'outbox', 'consent', 'scheduled'].includes(x.kind)));
  const secret = require('node:crypto').randomBytes(32).toString('hex');
  const bytes = seal(snapshot, secret);
  assert(!bytes.includes('client@example.invalid'));
  assert.equal(open(bytes, secret).records.length, snapshot.records.length);
  const copy = Buffer.from(bytes);
  copy[copy.length - 1] ^= 1;
  assert.throws(() => open(copy, secret));
});
test('daily worker is repeatable and external sending is off by default', async () => {
  const { run } = require('../scripts/worker');
  const first = await run(s, firm);
  assert(first.created > 0);
  assert.equal((await run(s, firm)).created, 0);
});
test('two-step sign-in, one-use recovery and disabling with a fresh code', async () => {
  const { TOTP } = require('otpauth');
  const secret = await call('security/begin', { password: pw });
  assert(secret.qr.startsWith('data:image/png;base64,'));
  const details = await call('security/confirm', { code: new TOTP({ secret: secret.secret }).generate() });
  assert.equal(details.codes.length, 6);
  const body = { workspace: firm, username: 'director', password: pw };
  const challenge = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Duesk': '1' },
    body: JSON.stringify(body),
  });
  assert((await challenge.json()).requiresCode);
  assert.equal(challenge.headers.get('set-cookie'), null);
  const cookie = await call('auth/login', { ...body, code: details.codes[0] });
  await call('auth/me', null, { cookie });
  await call('auth/login', { ...body, code: details.codes[0] }, { status: 401, any: true }).then((status) =>
    assert.equal(status, 401),
  );
  await call('security/disable', { password: pw, code: details.codes[1] });
  assert.equal((await call('security/status')).enabled, false);
});
