const { date, choice, str, check, number } = require('../lib/input');
const { today } = require('../lib/practice-days');
async function save(db, { body, params: { id } }) {
  const prev = id ? await db.get('quotations', id) : {};
  check(!prev.agreementId, 'This accepted quote is linked to a service', 409);
  const b = { ...prev, ...body };
  check(Array.isArray(b.items) && b.items.length && b.items.length <= 100, 'Add 1 to 100 services');
  const items = b.items.map((i) => ({
    desc: str(i.desc, 200, true),
    qty: number(i.qty, 1, 10000, 0),
    price: number(i.price, 0, 10000000),
  }));
  const subtotal = items.reduce((s, i) => s + i.qty * Math.round(i.price * 100), 0) / 100;
  const tax = number(b.tax || 0, 0, subtotal);
  const data = {
    clientName: str(b.clientName, 180, true),
    phone: str(b.phone),
    email: str(b.email),
    date: date(b.date) || today(),
    validUntil: date(b.validUntil),
    status: choice(b.status || 'Draft', ['Draft', 'Sent', 'Accepted', 'Rejected']),
    items,
    subtotal,
    tax,
    total: +(subtotal + tax).toFixed(2),
  };
  return id ? db.edit('quotations', id, data) : db.create('quotations', { ...data, createdBy: db.actor });
}
module.exports = ({ route }) => {
  route('get', 'quotations', 'billing.manage', async (db) =>
    (await db.all('quotations')).sort((a, b) => b.date.localeCompare(a.date)),
  );
  route('post', 'quotations', 'billing.manage', save);
  route('put', 'quotations/:id', 'billing.manage', save);
  route('delete', 'quotations/:id', 'billing.manage', async (db, r) => {
    const q = await db.get('quotations', r.params.id);
    check(!q.agreementId, 'This quote is linked to a service', 409);
    return db.remove('quotations', q.id);
  });
};
