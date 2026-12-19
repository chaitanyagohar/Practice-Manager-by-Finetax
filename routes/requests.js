const crypto = require('node:crypto');
const multer = require('multer');
const { hash } = require('../middleware/auth');
const { check, uid, str, slug } = require('../lib/input');
const { validate } = require('../lib/upload');
const { today } = require('../lib/practice-days');
const missing = 'This request has closed or expired. Please ask the firm for a new link.';
const iso = () => new Date().toISOString();
const day = 86400000;
function destination(c, channel) {
  const v =
    channel === 'email'
      ? String(c.email || '')
          .trim()
          .toLowerCase()
      : String(c.phone || '').replace(/[\s()-]/g, '');
  check(
    channel === 'email'
      ? /^[^<>,;\s@]+@[^<>,;\s@]+\.[^<>,;\s@]+$/.test(v)
      : channel === 'whatsapp' && /^\+[1-9]\d{7,14}$/.test(v),
    'Set one valid email or an international phone number with + first.',
  );
  return v;
}
async function pending(db, t) {
  const link = await db.get('links', t.id, false);
  return t.phase === 'Requested' && t.agreementId && !link?.received;
}
async function issue(db, t) {
  check((await db.get('clients', t.clientId)).status === 'Active', 'Client is inactive', 409);
  check(await pending(db, t), 'This request is already closed or has a file.', 409);
  const token = [db.firm, t.id, crypto.randomBytes(32).toString('hex')].join('.');
  const value = { state: 'open', expires: new Date(Date.now() + 7 * day).toISOString(), digest: hash(token) };
  if (await db.get('links', t.id, false)) await db.edit('links', t.id, value);
  else await db.create('links', { id: t.id, ...value });
  await db.audit('request.opened', t.id);
  return { path: '/portal.html#' + token, expires: value.expires };
}
async function inspect(db, token) {
  const [, id] = token.split('.');
  const link = await db.get('links', id, false);
  check(link?.state === 'open' && link.expires > iso() && link.digest === hash(token), missing, 410);
  const t = await db.get('tasks', id, false);
  check(t?.phase === 'Requested' && t.agreementId, missing, 410);
  return t;
}
async function automation(db, now = today()) {
  const prefs = new Map((await db.all('consent')).map((c) => [c.id, c]));
  if (!prefs.size) return 0;
  const clients = new Map((await db.all('clients')).map((c) => [c.id, c]));
  const links = new Map((await db.all('links')).map((l) => [l.id, l]));
  const started = new Set((await db.all('outbox')).map((o) => o.id));
  let n = 0;
  for (const t of await db.all('tasks')) {
    const c = clients.get(t.clientId),
      p = prefs.get(t.clientId),
      l = links.get(t.id);
    if (
      !c ||
      c.status !== 'Active' ||
      !p?.active ||
      !t.agreementId ||
      t.phase !== 'Requested' ||
      t.period > now.slice(0, 7) ||
      l?.received ||
      l?.state === 'revoked'
    )
      continue;
    let contact;
    try {
      contact = destination(c, p.channel);
    } catch {
      continue;
    }
    if (hash(contact) !== p.contact) continue;
    const key = 'request-' + t.id + '-' + p.revision;
    if (started.has(key)) continue;
    await db.create('outbox', {
      id: key,
      type: 'request',
      taskId: t.id,
      clientId: c.id,
      channel: p.channel,
      revision: p.revision,
      state: 'queued',
      due: iso(),
      attempts: 0,
    });
    n++;
  }
  return n;
}
module.exports = ({ route, app, store, demo }) => {
  const upload = multer({ limits: { fileSize: 10485760, fields: 0, files: 1, parts: 2 } }).single('file');
  const guard = async (req, res, next) => {
    await store.limit(hash('portal:' + req.ip), 80, 900);
    const token = str(req.get('X-Duesk-Request'), 180, true);
    const [firm, task, secret, ...rest] = token.split('.');
    check(
      slug(firm) && /^[a-f0-9-]{36}$/.test(task) && /^[a-f0-9]{64}$/.test(secret) && !rest.length,
      missing,
      410,
    );
    req.ticket = token;
    req.workspace = firm;
    req.summary = await store.scope(firm, false, async (db) => {
      const t = await inspect(db, token);
      return {
        firm: (await db.get('settings', 'firm')).firmName,
        request: t.request,
        period: t.period,
        target: t.dueDate,
      };
    });
    next();
  };
  app.post('/api/portal/view', guard, (req, res) => res.json(req.summary));
  app.post('/api/portal/file', guard, upload, async (req, res) => {
    const file = await validate(req.file);
    await store.scope(req.workspace, true, async (db) => {
      const t = await inspect(db, req.ticket);
      db.actor = 'portal';
      const id = uid();
      await db.q('INSERT INTO duesk.files VALUES($1,$2,$3)', [db.firm, id, file.buffer]);
      await db.create('documents', {
        id,
        clientId: t.clientId,
        taskId: t.id,
        fileName: file.originalname,
        uploadedAt: iso(),
        sizeBytes: file.size,
        authorId: 'portal',
        uploadedBy: 'Client portal',
        folder: t.period,
        category: 'Client submission',
        description: t.request,
      });
      await db.edit('links', t.id, { state: 'received', digest: null, received: id });
      await db.edit('tasks', t.id, {
        submissionId: id,
        history: [...t.history, { action: 'File received via portal', actor: 'portal', at: iso() }],
      });
      await db.audit('portal.received', t.id);
    });
    res.json({ received: true });
  });
  route('post', 'requests/:id/link', 'admin', async (db, r) => issue(db, await db.get('tasks', r.params.id)));
  route('post', 'requests/:id/revoke', 'admin', async (db, r) => {
    const t = await db.get('tasks', r.params.id);
    check(t.agreementId && t.phase === 'Requested', 'Request closed', 409);
    const l = await db.get('links', t.id, false);
    if (l) await db.edit('links', t.id, { state: 'revoked', digest: null });
    else await db.create('links', { id: t.id, state: 'revoked' });
    await db.audit('request.revoked', t.id);
    return { ok: true };
  });
  route('post', 'requests/:id/replace', 'admin', async (db, r) => {
    const t = await db.get('tasks', r.params.id);
    check(t.submissionId && t.phase === 'Requested', 'Choose a received file', 409);
    const reason = str(r.body.reason, 240, true);
    await db.edit('tasks', t.id, {
      submissionId: null,
      history: [...t.history, { action: 'Replacement requested', actor: db.actor, note: reason, at: iso() }],
    });
    await db.edit('links', t.id, { received: null, state: 'revoked', digest: null });
    return issue(db, t);
  });
  route('put', 'reminders/:client', 'admin', async (db, r) => {
    const c = await db.get('clients', r.params.client);
    const prev = await db.get('consent', c.id, false);
    const enabled = r.body.enabled === true;
    const pref = { id: c.id, active: enabled, revision: uid(), updated: iso(), by: db.actor };
    if (enabled) {
      check(r.body.confirm === true, 'Confirm the client agreed to reminders');
      pref.contact = hash(destination(c, r.body.channel));
      pref.channel = r.body.channel;
      if (prev?.active && prev.contact === pref.contact && prev.channel === pref.channel)
        pref.revision = prev.revision;
      pref.reference = str(r.body.reference, 180, true);
    } else {
      pref.contact = null;
      pref.channel = null;
      pref.reference = null;
    }
    if (prev) await db.edit('consent', c.id, pref);
    else await db.create('consent', pref);
    if (!enabled || (prev?.active && prev.revision !== pref.revision)) {
      for (const t of await db.all('tasks'))
        if (t.clientId === c.id && t.phase === 'Requested') {
          const l = await db.get('links', t.id, false);
          if (l?.state === 'open') await db.edit('links', t.id, { state: 'closed', digest: null });
        }
    }
    await db.audit(enabled ? 'consent.recorded' : 'consent.withdrawn', c.id);
    return { enabled };
  });
  route('post', 'reminders/run', 'admin', async (db) => ({ queued: await automation(db) }));
  route('get', 'requests', 'admin', async (db) => {
    const clients = await db.all('clients'),
      cm = new Map(clients.map((c) => [c.id, c.name]));
    const prefs = new Map((await db.all('consent')).map((p) => [p.id, p]));
    const links = new Map((await db.all('links')).map((l) => [l.id, l]));
    const pending = (await db.all('tasks'))
      .filter((t) => t.phase === 'Requested' && t.agreementId)
      .map((t) => {
        const l = links.get(t.id);
        return {
          id: t.id,
          name: cm.get(t.clientId),
          clientId: t.clientId,
          service: t.title,
          period: t.period,
          target: t.dueDate,
          agreement: t.agreementId,
          request: t.request,
          document: t.submissionId,
          state: t.submissionId
            ? 'Received'
            : l?.state === 'open' && l.expires < iso()
              ? 'Expired'
              : l?.state || 'Waiting',
        };
      })
      .sort((a, b) => a.target.localeCompare(b.target));
    const jobs = (await db.all('outbox'))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100)
      .map((o) => ({
        id: o.id,
        client: cm.get(o.clientId),
        channel: o.channel,
        state: o.state,
        due: o.due,
        attempts: o.attempts,
        type: o.type,
      }));
    return {
      demo,
      clients: clients.map((c) => {
        const p = prefs.get(c.id);
        let consent = 'Off';
        if (p?.active) {
          try {
            consent = hash(destination(c, p.channel)) === p.contact ? p.channel : 'Reconfirm';
          } catch {
            consent = 'Reconfirm';
          }
        }
        return { id: c.id, name: c.name, consent };
      }),
      pending,
      jobs,
    };
  });
};
Object.assign(module.exports, { automation, issue, destination, pending });
