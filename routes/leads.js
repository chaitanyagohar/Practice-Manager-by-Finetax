const { date, choice, str } = require('../lib/input');
const { member } = require('./users');
const { search, find } = require('../lib/visibility');
const services = ['GST Registration', 'ITR Filing', 'Company Incorporation', 'Audit', 'Accounting', 'Other'];
const statuses = ['New', 'Follow-up', 'Converted', 'Lost'];
async function list(db) {
  return (await db.all('leads')).filter((l) => db.can('leads.manage') || l.ownerId === db.actor);
}
async function save(db, { body, params: { id } }) {
  const old = id ? find(await list(db), id) : {};
  const b = { ...old, ...body };
  const owner = db.can('leads.manage') ? b.ownerId && (await member(db, b.ownerId)) : db.user;
  const data = {
    name: str(b.name, 150, true),
    phone: str(b.phone, 40, true),
    ownerId: owner?.id || '',
    assignedTo: owner?.name || '',
    email: str(b.email),
    notes: str(b.notes, 4000),
    serviceRequested: choice(b.serviceRequested || 'Other', services),
    status: choice(b.status || 'New', statuses),
    followUpDate: date(b.followUpDate),
  };
  return id ? db.edit('leads', id, data) : db.create('leads', { ...data, createdBy: db.actor });
}
module.exports = ({ route }) => {
  route('get', 'leads/meta/services', null, () => services);
  route('get', 'leads/meta/statuses', null, () => statuses);
  route('get', 'leads', null, async (db, r) =>
    search(await list(db), r.query, ['status', 'serviceRequested', 'assignedTo']).sort((a, b) =>
      (a.followUpDate || '9999').localeCompare(b.followUpDate || '9999'),
    ),
  );
  route('post', 'leads', null, save);
  route('put', 'leads/:id', null, save);
  route('delete', 'leads/:id', 'leads.manage', (db, r) => db.remove('leads', r.params.id));
};
