const { connect } = require('../db/store');
const { provision, password } = require('../middleware/auth');
const { createApp } = require('../server');
const { agreement, generate, act } = require('../routes/work');
const { today } = require('../lib/practice-days');
async function demo() {
  const store = await connect({ local: true });
  const pw = 'sample-only-2026';
  const partner = await provision(store, 'sample', 'Mitra & Co.', 'riya', pw);
  await store.scope('sample', true, async (db) => {
    const hash = await password(pw);
    const m = await db.create('users', {
      name: 'Mira',
      role: 'staff',
      active: true,
      username: 'mira',
      passwordHash: hash,
    });
    const o = await db.create('users', {
      name: 'Aarav',
      role: 'staff',
      active: true,
      username: 'aarav',
      passwordHash: hash,
    });
    await db.edit('users', partner.id, { name: 'Riya' });
    const period = today().slice(0, 7);
    await db.create('rates', { id: period, cost: 520 });
    const rows = [
      ['Nila Studio', 'Monthly books', 3600, 18, 0],
      ['Mango Press', 'GSTR-3B review', 2500, 19, 1],
      ['Kesar Paper', 'Payroll review', 4800, 20, 2],
      ['Banyan Foods', 'GST reconciliation', 4200, 21, 3],
      ['Dune Coffee', 'Monthly books', 0, 22, 3],
      ['Clay & Co.', 'Payroll review', 3200, 23, 4],
    ];
    for (const [name, title, fee, day, n] of rows) {
      const owner = day % 2 ? m : o;
      const client = await db.create('clients', {
        name,
        email: 'desk' + day + '@example.invalid',
        phone: '+9100000000' + day,
        type: 'LLP',
        status: 'Active',
        ownerId: owner.id,
        assignedTo: owner.name,
      });
      if (day === 18 || day === 20) {
        const bill = await require('../routes/invoices').create(
          db,
          {
            clientId: client.id,
            items: [{ description: 'Quarterly accounts', qty: 1, rate: day === 18 ? 8500 : 5200 }],
            gstRate: 18,
            date: today(),
          },
          'sample-' + day,
        );
        const paid = day === 18 ? bill.total : 2250;
        await db.edit('invoices', bill.id, {
          status: paid === bill.total ? 'Paid' : 'Partially Paid',
          amountPaid: paid,
        });
        await db.create('receipts', { invoiceId: bill.id, amount: paid, date: today(), by: partner.id });
        await db.create('time', {
          staffId: owner.id,
          staff: owner.name,
          clientId: client.id,
          minutes: day === 18 ? 275 : 180,
          date: today(),
          notes: 'Accounts review',
        });
      }
      const a = await agreement(db, {
        clientId: client.id,
        ownerId: owner.id,
        reviewerId: partner.id,
        start: period,
        request: n < 2 ? 'Sales register' : '',
        included: !fee,
        day,
        title,
        fee,
      });
      if (!n) continue;
      await generate(db, a, period);
      if (n < 2) continue;
      db.actor = owner.id;
      db.can = () => false;
      await act(db, a, period, 'submit');
      db.actor = partner.id;
      db.can = () => true;
      if (n >= 3) {
        await act(db, a, period, 'approve');
        await act(db, a, period, 'deliver', 'Sample acknowledgement');
      }
      if (n === 4) await act(db, a, period, 'draft');
      db.actor = 'system';
    }
  });
  return store;
}
if (require.main === module)
  demo()
    .then((store) => {
      const port = Number(process.env.PORT || 3000);
      createApp(store, { demo: true, secure: false }).listen(port, '127.0.0.1', () => {
        console.log('Open http://127.0.0.1:' + port + ' • Fictional demo, changes expire on exit');
        if (process.env.OPEN_DUESK_DEMO === '1' && process.platform === 'win32') {
          require('node:child_process')
            .spawn('explorer.exe', ['http://127.0.0.1:' + port], { detached: true, stdio: 'ignore' })
            .on('error', () => console.log('Use the address above.'))
            .unref();
        }
      });
    })
    .catch((e) => {
      console.error(e.message, e.stack?.slice(0, 500));
      process.exitCode = 1;
    });
module.exports = demo;
