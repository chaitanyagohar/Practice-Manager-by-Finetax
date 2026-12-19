const { today } = require('../lib/practice-days');
const { str, date, choice, check, number } = require('../lib/input');
const { search } = require('../lib/visibility');
const { hash } = require('../middleware/auth');
const { pdf } = require('../lib/pdf');
function totals(b) {
  check(Array.isArray(b.items) && b.items.length > 0 && b.items.length <= 100, 'Add 1 to 100 line items');
  const items = b.items.map((i) => ({
    description: str(i.description, 250, true),
    qty: number(i.qty, 1, 10000, 0),
    rate: number(i.rate, 0, 10000000),
  }));
  const subtotal = items.reduce((s, i) => s + i.qty * Math.round(i.rate * 100), 0);
  check(subtotal > 0 && subtotal <= 1e12, 'Check the subtotal');
  const gstRate = number(b.gstRate ?? 0, 0, 100);
  const isInterState = b.isInterState === true;
  const tax = Math.round((subtotal * gstRate) / 100);
  const cgst = isInterState ? 0 : Math.round(tax / 2);
  return {
    items,
    gstRate,
    isInterState,
    subtotal: subtotal / 100,
    cgst: cgst / 100,
    sgst: isInterState ? 0 : (tax - cgst) / 100,
    igst: isInterState ? tax / 100 : 0,
    total: (subtotal + tax) / 100,
  };
}
async function create(db, b, key, workId = null) {
  const requestKey = str(key, 120, true);
  const fingerprint = hash(JSON.stringify(b));
  const [already] = await db.q(
    "SELECT data FROM duesk.records WHERE firm=$1 AND kind='invoices' AND data->>'requestKey'=$2",
    [db.firm, requestKey],
  );
  if (already) {
    check(already.data.fingerprint === fingerprint, 'Request already used for another invoice', 409);
    return already.data;
  }
  const client = await db.get('clients', b.clientId);
  const settings = await db.get('settings', 'firm');
  const counter = await db.get('counters', 'invoice');
  const year = Number(today().slice(0, 4));
  check(
    Number.isSafeInteger(counter.seq) &&
      counter.seq < Number.MAX_SAFE_INTEGER &&
      counter.seq >= 0 &&
      Number.isInteger(counter.year) &&
      counter.year <= year &&
      settings.invoicePrefix,
    'Check invoice settings and counter',
    409,
  );
  const seq = counter.year === year ? counter.seq + 1 : 1;
  const invoiceNumber = `${settings.invoicePrefix}/${year}/${String(seq).padStart(3, '0')}`;
  const data = {
    clientId: client.id,
    clientName: client.name,
    organisation: str(b.organisation),
    date: date(b.date) || today(),
    dueDate: date(b.dueDate),
    ...totals(b),
    amountPaid: 0,
    status: 'Draft',
    notes: str(b.notes, 4000),
    sentLog: [],
    workId,
    invoiceNumber,
    requestKey,
    fingerprint,
  };
  await db.edit('counters', 'invoice', { seq, year });
  return db.create('invoices', data);
}
module.exports = ({ route }) => {
  const perm = 'billing.manage';
  route('get', 'invoices', perm, async (db, r) =>
    search(await db.all('invoices'), r.query, ['clientId', 'status']).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
  );
  route('get', 'invoices/:id', perm, (db, r) => db.get('invoices', r.params.id));
  route('get', 'invoices/:id/pdf', perm, async (db, r) => {
    const invoice = await db.get('invoices', r.params.id);
    check(invoice.source !== 'history', 'Use the original invoice from Documents', 409);
    const buf = await pdf(db, invoice);
    return (res) => res.type('application/pdf').send(buf);
  });
  route('post', 'invoices', perm, (db, r) => {
    check(
      !r.body.amountPaid && (!r.body.status || r.body.status === 'Draft'),
      'Save a draft first, then record issuance or payment',
    );
    return create(db, r.body, 'manual:' + str(r.headers['idempotency-key'], 100, true));
  });
  route('put', 'invoices/:id', perm, async (db, { params: { id }, body }) => {
    const old = await db.get('invoices', id);
    const b = { ...old, ...body },
      money = totals(b);
    check(b.clientId === old.clientId, 'Invoice client cannot change');
    if (old.workId) check(money.subtotal === old.subtotal, 'Service fee must match the agreed amount');
    if (old.status !== 'Draft')
      check(
        money.total === old.total &&
          JSON.stringify(money.items) === JSON.stringify(totals(old).items) &&
          money.gstRate === old.gstRate &&
          money.isInterState === old.isInterState &&
          old.date === b.date,
        'Issued invoice details are locked',
      );
    const paid = number(b.amountPaid, old.amountPaid, money.total);
    const status =
      paid === money.total ? 'Paid' : paid > 0 ? 'Partially Paid' : choice(b.status, ['Draft', 'Sent']);
    check(old.status === 'Draft' || status !== 'Draft', 'Issued invoices cannot return to draft');
    if (paid > old.amountPaid)
      await db.create('receipts', {
        invoiceId: id,
        by: db.actor,
        amount: +(paid - old.amountPaid).toFixed(2),
      });
    return db.edit('invoices', id, {
      ...money,
      date: date(b.date, true),
      dueDate: date(b.dueDate),
      amountPaid: paid,
      status,
      organisation: str(b.organisation),
      notes: str(b.notes, 4000),
    });
  });
  route('delete', 'invoices/:id', perm, async (db, r) => {
    const x = await db.get('invoices', r.params.id);
    check(x.status === 'Draft' && !x.workId, 'Only independent drafts can be deleted', 409);
    return db.remove('invoices', x.id);
  });
};
module.exports.create = create;
module.exports.totals = totals;
