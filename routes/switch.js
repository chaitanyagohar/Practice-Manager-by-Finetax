const { parse } = require('csv-parse/sync');
const multer = require('multer');
const { check, str, number, date } = require('../lib/input');
const { hash } = require('../middleware/auth');
const { today } = require('../lib/practice-days');
const { totals } = require('./invoices');
const header =
  'kind,reference,clientCode,date,invoiceNumber,description,amount,taxRate,interstate,owner,dueDate';
const upper = (v) =>
  String(v || '')
    .trim()
    .toUpperCase();
function grid(text) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= 1000000, 'Use a CSV under 1 MB');
  let list;
  try {
    list = parse(text, { bom: true, skip_empty_lines: true, trim: true, max_record_size: 4000 });
  } catch {
    check(false, 'Check the number of columns and quotes');
  }
  check(
    list.shift()?.join(',') === header && list.length > 0 && list.length <= 500,
    'Use the template with 1–500 rows',
  );
  return list.map((line) => Object.fromEntries(header.split(',').map((k, i) => [k, line[i]])));
}
async function plan(db, text) {
  const clients = new Map((await db.all('clients')).map((c) => [upper(c.externalId || c.id), c]));
  const users = new Map((await db.all('users')).filter((u) => u.active).map((u) => [upper(u.username), u]));
  const prior = new Map((await db.all('migration')).map((m) => [m.id, m]));
  const invoices = new Map((await db.all('invoices')).map((i) => [upper(i.invoiceNumber), { ...i }]));
  const seen = new Set(),
    changes = [],
    rows = [];
  const settings = await db.get('settings', 'firm'),
    counter = await db.get('counters', 'invoice');
  const year = +today().slice(0, 4);
  let seq = counter.year === year ? counter.seq : 0;
  const summary = { invoices: 0, payments: 0, tasks: 0, unchanged: 0, errors: 0, billed: 0, received: 0 };
  for (const [i, r] of grid(text).entries()) {
    const row = { line: i + 2, reference: r.reference, kind: r.kind };
    rows.push(row);
    try {
      check(['invoice', 'payment', 'task'].includes(r.kind), 'Unknown kind');
      check(/^[a-zA-Z0-9][a-zA-Z0-9./_-]{0,79}$/.test(r.reference), 'Enter a stable reference');
      const key = r.kind + '-' + upper(r.reference),
        fingerprint = hash(JSON.stringify(r));
      check(!seen.has(key), 'Duplicate reference in file');
      seen.add(key);
      const old = prior.get(key);
      if (old) {
        check(fingerprint === old.fingerprint, 'Reference already used for different data');
        check(
          await db.get(old.kind, old.target, false),
          'Previously imported record was removed. Reconcile first.',
        );
        summary.unchanged++;
        row.result = 'Already imported';
        continue;
      }
      const c = clients.get(upper(r.clientCode));
      check(c, 'Import the client code first');
      const issued = date(r.date, true),
        no = upper(r.invoiceNumber);
      if (r.kind !== 'task')
        check(issued <= today() && /^[A-Z0-9][A-Z0-9./_-]{0,79}$/.test(no), 'Check invoice number and date');
      let kind, data;
      if (r.kind === 'invoice') {
        check(!invoices.has(no), 'Invoice number already exists');
        check(['yes', 'no'].includes(r.interstate), 'Set interstate to yes or no');
        const dueDate = date(r.dueDate);
        check(!dueDate || dueDate >= issued, 'Due date precedes invoice');
        const money = totals({
          items: [
            { description: str(r.description, 250, true), qty: 1, rate: number(r.amount, 0.01, 10000000) },
          ],
          gstRate: number(r.taxRate, 0, 100),
          isInterState: r.interstate === 'yes',
        });
        kind = 'invoices';
        data = {
          clientId: c.id,
          clientName: c.name,
          date: issued,
          dueDate,
          invoiceNumber: no,
          amountPaid: 0,
          status: 'Sent',
          sentLog: [],
          organisation: '',
          notes: 'Imported balance. Refer to the original invoice.',
          source: 'history',
          ...money,
        };
        const prefix = upper(settings.invoicePrefix) + '/' + year + '/';
        if (no.startsWith(prefix) && /^\d+$/.test(no.slice(prefix.length))) {
          const n = Number(no.slice(prefix.length));
          check(Number.isSafeInteger(n) && n < 1000000000, 'Review invoice numbering');
          seq = Math.max(seq, n);
        }
        invoices.set(no, { ...data });
        summary.invoices++;
        summary.billed += Math.round(data.total * 100);
      } else if (r.kind === 'payment') {
        const inv = invoices.get(no);
        check(
          inv?.clientId === c.id && inv.source === 'history',
          'Put the matching historical invoice above the payment',
        );
        check(issued >= inv.date, 'Payment predates the invoice');
        const amount = number(r.amount, 0.01, 1000000000);
        const paid = Math.round(inv.amountPaid * 100) + Math.round(amount * 100);
        check(paid <= Math.round(inv.total * 100), 'Payments exceed invoice total');
        inv.amountPaid = paid / 100;
        kind = 'receipts';
        data = { externalId: key, invoiceNumber: no, amount, date: issued, after: inv.amountPaid };
        summary.payments++;
        summary.received += Math.round(amount * 100);
      } else {
        const user = users.get(upper(r.owner));
        check(user, 'Choose a current staff username');
        check(!r.amount && !r.invoiceNumber, 'Tasks cannot include billing data');
        kind = 'tasks';
        data = {
          source: 'history',
          clientId: c.id,
          title: str(r.description, 180, true),
          dueDate: date(r.dueDate || issued, true),
          ownerId: user.id,
          assignedTo: user.name,
          priority: 'Medium',
          category: 'Other',
          recurrence: 'None',
          status: 'Pending',
          notes: 'Imported ' + r.reference,
        };
        summary.tasks++;
      }
      row.result = 'Ready';
      changes.push({ key, kind, data, fingerprint });
    } catch (e) {
      if (!e.expose) throw e;
      row.result = e.message;
      row.error = true;
      summary.errors++;
    }
  }
  summary.billed /= 100;
  summary.received /= 100;
  const token = hash(
    JSON.stringify([
      db.firm,
      db.actor,
      text,
      settings.invoicePrefix,
      counter.year,
      counter.seq,
      seq,
      changes,
      rows,
    ]),
  );
  return { preview: { token, rows, summary }, changes, year, seq };
}
module.exports = ({ route }) => {
  route('post', 'history/preview', 'admin', async (db, r) => (await plan(db, r.body.csv)).preview);
  route('post', 'history/commit', 'admin', async (db, r) => {
    const { csv, token } = r.body;
    check(typeof token === 'string' && token.length === 64 && typeof csv === 'string');
    const receipt = await db.get('batches', token, false);
    if (receipt) {
      check(receipt.fingerprint === hash(db.actor + csv), 'Preview again', 409);
      return receipt.summary;
    }
    const { preview, changes, seq, year } = await plan(db, csv);
    check(token === preview.token, 'The records changed. Preview again.', 409);
    check(!preview.summary.errors, 'Resolve every flagged row');
    const billMap = new Map((await db.all('invoices')).map((i) => [upper(i.invoiceNumber), i]));
    for (const { kind, data, key, fingerprint } of changes) {
      let entry;
      if (kind === 'receipts') {
        const { after, invoiceNumber, ...payment } = data;
        const bill = billMap.get(invoiceNumber);
        entry = await db.create(kind, { ...payment, invoiceId: bill.id, by: db.actor });
        await db.edit('invoices', bill.id, {
          amountPaid: after,
          status: after === bill.total ? 'Paid' : 'Partially Paid',
        });
      } else {
        entry = await db.create(kind, data);
        if (kind === 'invoices') billMap.set(data.invoiceNumber, entry);
      }
      await db.create('migration', { id: key, fingerprint, kind, target: entry.id });
    }
    if (preview.summary.invoices) await db.edit('counters', 'invoice', { seq, year });
    await db.create('batches', { id: token, fingerprint: hash(db.actor + csv), summary: preview.summary });
    return preview.summary;
  });
  route(
    'post',
    'history/file',
    'admin',
    async (db, { body, file }) => {
      const code = upper(str(body.clientCode, 80, true));
      const c = (await db.all('clients')).find((c) => upper(c.externalId || c.id) === code);
      check(c && file?.size, 'Check client code and file');
      const id = hash(c.id + ':' + hash(file.buffer));
      const prior = await db.get('documents', id, false);
      if (prior) return { unchanged: true };
      await db.q('INSERT INTO duesk.files VALUES($1,$2,$3)', [db.firm, id, file.buffer]);
      await db.create('documents', {
        id,
        clientId: c.id,
        fileName: file.originalname,
        uploadedAt: new Date().toISOString(),
        sizeBytes: file.size,
        authorId: db.actor,
        uploadedBy: db.user.name,
        folder: 'Imported',
        category: 'Archive',
        description: 'Historical document',
      });
      return { unchanged: false };
    },
    multer({ limits: { files: 1, fields: 1, parts: 3, fieldSize: 150, fileSize: 10485760 } }).single('file'),
  );
};
module.exports.plan = plan;
