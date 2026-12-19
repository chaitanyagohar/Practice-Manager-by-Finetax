const { parse } = require('csv-parse/sync');
const { check, str, number, date, uid } = require('../lib/input');
const { hash } = require('../middleware/auth');
const { taskFor, board } = require('./work');
const keys = [
  'externalId',
  'name',
  'type',
  'email',
  'phone',
  'pan',
  'gstin',
  'owner',
  'service',
  'reviewer',
  'start',
  'day',
  'fee',
  'billing',
  'offset',
  'request',
  'end',
];
const lower = (x) => x.trim().toLowerCase();
function csv(rows, columns) {
  const field = (x) => {
    const s = String(x ?? '');
    return '"' + (/^[\s]*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
  };
  return (
    '\uFEFF' +
    [columns, ...rows.map((r) => columns.map((k) => r[k]))]
      .map((row) => row.map(field).join(','))
      .join('\r\n') +
    '\r\n'
  );
}
function download(name, rows, columns = keys) {
  const text = csv(rows, columns);
  return (res) => res.attachment(name).type('text/csv').send(text);
}
function readGrid(text) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= 1000000, 'Use a UTF-8 CSV up to 1 MB');
  let grid;
  try {
    grid = parse(text, { bom: true, trim: true, skip_empty_lines: true, max_record_size: 12000 });
  } catch (e) {
    check(false, 'Invalid CSV. Check quotes and column counts near line ' + (e.lines || 1));
  }
  const fields = grid.shift() || [];
  check(fields.length <= 60, 'Use at most 60 columns');
  return { grid, fields };
}
function columns(text) {
  const { fields } = readGrid(text);
  const aliases = {
    clientid: 'externalId',
    clientcode: 'externalId',
    customercode: 'externalId',
    customerid: 'externalId',
    client: 'name',
    customername: 'name',
    clientname: 'name',
    clienttype: 'type',
    emailid: 'email',
    emailaddress: 'email',
    mobileno: 'phone',
    mobile: 'phone',
    phonenumber: 'phone',
    gstnumber: 'gstin',
    gstno: 'gstin',
    panno: 'pan',
    staffusername: 'owner',
    assignedto: 'owner',
    servicename: 'service',
    startmonth: 'start',
    targetday: 'day',
    monthlyfee: 'fee',
    endmonth: 'end',
  };
  const suggested = fields.map((x) => {
    const k = lower(x).replace(/[^a-z0-9]/g, '');
    return keys.find((v) => lower(v) === k) || (Object.hasOwn(aliases, k) ? aliases[k] : '');
  });
  return { fields, keys, suggested };
}
function parseFile(text, mapping) {
  const { fields, grid } = readGrid(text);
  const headers = mapping ?? fields;
  check(
    Array.isArray(headers) &&
      headers.length === fields.length &&
      headers.every((k) => k === '' || keys.includes(k)),
    'Map each column or skip it',
  );
  const used = headers.filter(Boolean);
  check(
    headers.includes('externalId') && headers.includes('name') && new Set(used).size === used.length,
    'Include externalId and name. Use the template headers once each.',
  );
  check(grid.length && grid.length <= 500, 'Import 1 to 500 rows at a time');
  return grid.map((row) => Object.fromEntries(keys.map((k) => [k, (row[headers.indexOf(k)] || '').trim()])));
}
async function plan(db, text, mapping) {
  const entries = parseFile(text, mapping);
  const clients = await db.all('clients'),
    users = await db.all('users'),
    roles = await db.all('roles'),
    agreements = await db.all('agreements');
  const people = new Map(users.filter((u) => u.active).map((u) => [lower(u.username), u]));
  const seen = new Map(),
    ids = new Map(),
    rows = [],
    changes = [];
  for (const [i, r] of entries.entries()) {
    const row = { line: i + 2, name: r.name, externalId: r.externalId, service: r.service };
    try {
      check(/^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,79}$/.test(r.externalId), 'Enter a stable client ID');
      str(r.name, 180, true);
      for (const k of keys) str(r[k]);
      const key = lower(r.externalId),
        pan = r.pan.toUpperCase(),
        gstin = r.gstin.toUpperCase();
      check(!r.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email), 'Check email');
      check(!pan || /^[A-Z]{5}\d{4}[A-Z]$/.test(pan), 'Check PAN format');
      check(!gstin || /^[0-9A-Z]{15}$/.test(gstin), 'Check GSTIN format');
      check(!pan || !gstin || pan === gstin.slice(2, 12), 'PAN and GSTIN do not match');
      const prior = clients.find((c) => lower(c.externalId || c.id) === key);
      const match = (c) =>
        lower(c.name) === lower(r.name) || (gstin && gstin === c.gstin) || (pan && pan === c.pan && !gstin);
      const owner = people.get(lower(r.owner)),
        review = people.get(lower(r.reviewer));
      check(!r.owner || owner, 'Unknown owner username');
      const client = {
        externalId: r.externalId,
        name: r.name,
        type: r.type || 'Individual',
        email: r.email,
        phone: r.phone,
        pan,
        gstin,
        ownerId: owner?.id || '',
        assignedTo: owner?.name || '',
        status: 'Active',
      };
      if (prior) {
        check(
          prior.status === 'Active' &&
            lower(prior.name) === lower(r.name) &&
            ['pan', 'gstin', 'email', 'phone', 'type'].every(
              (k) => !r[k] || lower(prior[k] || '') === lower(r[k]),
            ),
          'Existing ID has different details. Resolve before importing.',
        );
      } else {
        check(
          !clients.some(match) && ![...ids.entries()].some(([k, c]) => k !== key && match(c)),
          'Possible duplicate by name or tax ID',
        );
        check(
          !ids.has(key) ||
            ['name', 'email', 'phone', 'type', 'pan', 'gstin'].every((k) => ids.get(key)[k] === client[k]),
          'Conflicting rows for this ID',
        );
      }
      const serviceKey = key + '|' + lower(r.service);
      check(!seen.has(serviceKey), 'Repeated client and service in this file');
      seen.set(serviceKey, true);
      const add = !prior && !ids.has(key);
      const change = { key, client, priorId: prior?.id || null, add };
      if (r.service) {
        str(r.service, 150, true);
        check(
          owner && review && owner.id !== review.id,
          'Choose different active owner and reviewer usernames',
        );
        check(
          review.role === 'admin' ||
            roles.some((v) => v.id === review.customRoleId && v.permissions.includes('work.review')),
          'Reviewer needs review permission',
        );
        date(r.start + '-01', true);
        check(['fee', 'retainer'].includes(r.billing), 'Use fee or retainer');
        check(
          r.billing !== 'retainer' || (!Number(r.fee) && (!r.fee || Number(r.fee) === 0)),
          'Leave retainer fee blank or zero',
        );
        if (r.end) {
          date(r.end + '-01', true);
          check(r.start <= r.end, 'End must follow start');
        }
        const service = {
          end: r.end,
          title: r.service,
          ownerId: owner.id,
          reviewerId: review.id,
          start: r.start,
          day: number(r.day, 1, 31, 0),
          offset: number(r.offset || 0, 0, 1, 0),
          fee: r.billing === 'fee' ? number(r.fee, 0.01, 10000000) : 0,
          included: r.billing === 'retainer',
          request: r.request,
        };
        const old =
          prior && agreements.find((a) => a.clientId === prior.id && lower(a.title) === lower(r.service));
        if (old)
          check(
            Object.keys(service).every((k) => old[k] === service[k]),
            'Existing service differs. Review it before importing.',
          );
        else change.service = service;
      } else
        check(
          ![r.start, r.day, r.fee, r.reviewer, r.billing, r.request, r.offset, r.end].some(Boolean),
          'Provide the service name or clear the service fields',
        );
      ids.set(key, client);
      row.result = add
        ? change.service
          ? 'New client + service'
          : 'New client'
        : change.service
          ? 'New service'
          : 'Already present';
      changes.push(change);
    } catch (e) {
      if (!e.expose) throw e;
      row.error = e.message;
    }
    rows.push(row);
  }
  const summary = {
    newClients: changes.filter((x) => x.add).length,
    newServices: changes.filter((x) => x.service).length,
    unchanged: changes.filter((x) => !x.service && !x.add).length,
    errors: rows.filter((r) => r.error).length,
  };
  return {
    changes,
    preview: {
      rows,
      summary,
      token: hash(JSON.stringify([db.firm, db.actor, text, mapping, changes, rows])),
    },
  };
}
module.exports = ({ route }) => {
  route('get', 'work/register', 'admin', async (db, { query }) => {
    const jobs = await board(db, query.period, true);
    const headers = [
      'Period',
      'Client code',
      'Client',
      'Service',
      'Agreement ID',
      'Owner login',
      'Reviewer login',
      'Target date',
      'Task ID',
      'Work stage',
      'Billing basis',
      'Fee before tax INR',
      'Delivered unbilled INR',
      'Invoice',
      'Invoice status',
      'Invoice total INR',
      'Received INR',
      'Outstanding INR',
    ];
    const rows = jobs.map((j) => ({
      Period: j.period,
      'Client code': j.clientCode,
      Client: j.client,
      Service: j.title,
      'Agreement ID': j.id,
      'Owner login': j.ownerLogin,
      'Reviewer login': j.reviewerLogin,
      'Target date': j.dueDate,
      'Task ID': j.taskId,
      'Work stage': j.phase === 'Draft ready' ? 'Invoice linked' : j.phase,
      'Billing basis': j.included ? 'Retainer' : j.phase === 'Waived' ? 'Waived' : 'Fee',
      'Fee before tax INR': j.fee,
      'Delivered unbilled INR': j.phase === 'Unbilled' ? j.fee : 0,
      Invoice: j.invoice,
      'Invoice status': j.invoiceStatus,
      'Invoice total INR': j.total,
      'Received INR': j.paid,
      'Outstanding INR': j.due,
    }));
    return download('duesk-register-' + query.period + '.csv', rows, headers);
  });
  route('get', 'imports/template', 'admin', () => download('duesk-template.csv', []));
  route('post', 'imports/columns', 'admin', (db, r) => columns(r.body.csv));
  route(
    'post',
    'imports/preview',
    'admin',
    async (db, r) => (await plan(db, r.body.csv, r.body.mapping)).preview,
  );
  route('post', 'imports/commit', 'admin', async (db, { body: b }) => {
    const token = str(b.token, 64, true),
      fingerprint = hash(JSON.stringify([db.actor, b.csv, b.mapping]));
    const done = await db.get('imports', token, false);
    if (done) {
      check(done.fingerprint === fingerprint, 'Check this batch', 409);
      return done.summary;
    }
    const { changes, preview } = await plan(db, b.csv, b.mapping);
    check(preview.token === token, 'Records changed. Preview this file again.', 409);
    check(!preview.summary.errors, 'Resolve flagged rows before applying');
    // plan() ran again under the workspace write lock. Use its validated rows in one batch.
    const clients = new Map(),
      batch = [],
      createdAt = new Date().toISOString();
    const owners = new Map((await db.all('users')).map((u) => [u.id, u]));
    const queue = (kind, props) => {
      const data = { id: uid(), createdAt, ...props };
      batch.push({ kind, data });
      return data;
    };
    for (const x of changes) {
      if (x.add) clients.set(x.key, queue('clients', x.client).id);
      if (x.service) {
        const a = queue('agreements', {
          ...x.service,
          clientId: x.priorId || clients.get(x.key),
          sourceId: '',
        });
        queue('tasks', taskFor(a, owners.get(a.ownerId), a.start, db.actor));
      }
    }
    await db.insertBatch(batch);
    await db.create('imports', { id: token, fingerprint, summary: preview.summary });
    return preview.summary;
  });
  route('get', 'imports/export', 'admin', async (db) => {
    const who = new Map((await db.all('users')).map((u) => [u.id, u.username]));
    const agreements = await db.all('agreements'),
      rows = [];
    for (const c of await db.all('clients')) {
      const services = agreements.filter((a) => a.clientId === c.id);
      const client = { ...c, externalId: c.externalId || c.id, owner: who.get(c.ownerId) };
      if (!services.length) rows.push(client);
      for (const a of services)
        rows.push({
          ...client,
          service: a.title,
          owner: who.get(a.ownerId),
          reviewer: who.get(a.reviewerId),
          start: a.start,
          end: a.end,
          day: a.day,
          fee: a.fee,
          billing: a.included ? 'retainer' : 'fee',
          offset: a.offset,
          request: a.request,
        });
    }
    return download('duesk-clients.csv', rows);
  });
};
module.exports.plan = plan;
