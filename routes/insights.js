const { month, board } = require('./work');
const { number, check, str } = require('../lib/input');
const { today } = require('../lib/practice-days');
const money = (n) => Math.round(n * 100) / 100;
module.exports = ({ route }) => {
  route('put', 'insights/cost', 'admin', async (db, r) => {
    month(r.body.period);
    const id = r.body.period,
      cost = number(r.body.cost, 0, 1000000);
    return (await db.get('rates', id, false))
      ? db.edit('rates', id, { cost })
      : db.create('rates', { id, cost });
  });
  route('get', 'insights', 'admin', async (db, r) => {
    const p = month(r.query.period),
      day = today();
    const rates = await db.get('rates', p, false);
    const cost = rates?.cost ?? null;
    const clients = new Map(
      (await db.all('clients')).map((c) => [
        c.id,
        { id: c.id, name: c.name, minutes: 0, billed: 0, unpaid: 0 },
      ]),
    );
    const people = new Map(
      (await db.all('users')).map((u) => [
        u.id,
        { id: u.id, name: u.name, username: u.username, minutes: 0, open: 0, late: 0, review: 0 },
      ]),
    );
    const tasks = (
      await db.q(
        "SELECT data FROM duesk.records WHERE firm=$1 AND kind='tasks' AND (data->>'period'=$2 OR (NOT (data ? 'agreementId') AND left(data->>'dueDate',7)=$2))",
        [db.firm, p],
      )
    ).map((t) => t.data);
    const jobs = await board(db, p);
    const summary = { billed: 0, unpaid: 0, received: 0, minutes: 0, unbilled: 0, missed: 0, drafts: 0 };
    for (const t of tasks) {
      if (t.status === 'Completed') continue;
      const owner = people.get(t.ownerId);
      if (owner) {
        owner.open++;
        if (t.dueDate < day) owner.late++;
      }
      if (t.phase === 'In review' && people.has(t.reviewerId)) people.get(t.reviewerId).review++;
    }
    for (const w of jobs) {
      if (w.phase === 'Missing task') summary.missed++;
      if (w.phase === 'Unbilled') summary.unbilled += w.fee;
    }
    const dated = async (kind) =>
      (
        await db.q(
          "SELECT data FROM duesk.records WHERE firm=$1 AND kind=$2 AND data->>'date'>=$3 AND data->>'date'<=$4",
          [db.firm, kind, p + '-01', p + '-31'],
        )
      ).map((x) => x.data);
    for (const r of await dated('time')) {
      if (r.date.slice(0, 7) !== p) continue;
      summary.minutes += r.minutes;
      if (people.has(r.staffId)) people.get(r.staffId).minutes += r.minutes;
      if (clients.has(r.clientId)) clients.get(r.clientId).minutes += r.minutes;
    }
    for (const r of await dated('invoices')) {
      if (r.date?.slice(0, 7) !== p) continue;
      if (r.status === 'Draft') {
        summary.drafts += r.subtotal;
        continue;
      }
      const c = clients.get(r.clientId);
      if (c) {
        c.billed += r.subtotal;
        c.unpaid += r.total - r.amountPaid;
      }
      summary.billed += r.subtotal;
      summary.unpaid += r.total - r.amountPaid;
    }
    for (const r of await db.all('receipts')) {
      if ((r.date || today(new Date(r.createdAt))).slice(0, 7) === p) summary.received += r.amount;
    }
    for (const k in summary) summary[k] = money(summary[k]);
    const rows = [...clients.values()]
      .filter((c) => c.billed || c.minutes || c.unpaid)
      .map((c) => ({
        ...c,
        billed: money(c.billed),
        unpaid: money(c.unpaid),
        contribution: cost === null || !c.minutes ? null : money(c.billed - (cost * c.minutes) / 60),
      }));
    const log = await db.q(
      'SELECT actor,event,happened FROM duesk.audit WHERE firm=$1 ORDER BY happened DESC LIMIT 25',
      [db.firm],
    );
    return {
      cost,
      summary,
      rows: rows.sort((a, b) => b.unpaid - a.unpaid || b.billed - a.billed),
      team: [...people.values()].sort((a, b) => b.open - a.open),
      activity: log.map((a) => ({
        ...a,
        actor: people.get(a.actor)?.username || (a.actor === 'portal' ? 'Client portal' : 'System'),
      })),
      worker: (await db.get('scheduled', 'daily', false))?.at,
    };
  });
};
