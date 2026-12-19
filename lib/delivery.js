const { destination, issue, pending } = require('../routes/requests');
const { hash } = require('../middleware/auth');
const { check, uid } = require('./input');
const at = (ms = 0) => new Date(Date.now() + ms).toISOString();
async function send({ firm, channel, to, path }) {
  const origin = process.env.PUBLIC_ORIGIN;
  if (!origin || !origin.startsWith('https://') || new URL(origin).origin !== origin) return 'blocked';
  const link = origin + path;
  if (channel === 'email') {
    const { smtp, config } = require('../routes/email');
    const db = { firm };
    let transport, from;
    try {
      transport = smtp(db);
      from = config(db, 'smtp').auth.user;
    } catch {
      return 'blocked';
    }
    try {
      const response = await transport.sendMail({
        from,
        to,
        subject: 'A document request from your practice',
        text:
          'Your practice has requested a document. Use this private link within seven days. Please do not forward it.\n\n' +
          link +
          '\n\nIf this request was unexpected, contact your practice directly. To stop reminders, reply to your practice.',
      });
      return response.accepted?.length ? 'sent' : 'failed';
    } catch (e) {
      return e.responseCode >= 400 && e.responseCode < 500
        ? 'retry'
        : e.responseCode >= 500
          ? 'failed'
          : 'unknown';
    } finally {
      transport.close();
    }
  }
  const conf = JSON.parse(process.env.DUESK_WHATSAPP || '{}');
  const cfg = Object.hasOwn(conf, firm) && conf[firm];
  if (
    !cfg?.token ||
    !/^\d{5,30}$/.test(cfg.phoneId) ||
    !/^v\d+\.\d+$/.test(cfg.version) ||
    !/^[a-z0-9_]+$/.test(cfg.template || '')
  )
    return 'blocked';
  const url = 'https://graph.facebook.com/' + cfg.version + '/' + cfg.phoneId + '/messages';
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: to.slice(1),
      type: 'template',
      template: {
        name: cfg.template,
        language: { code: cfg.language || 'en' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: link }] }],
      },
    }),
  });
  if (response.status === 429) return 'retry';
  if (response.ok && (await response.json()).messages?.length) return 'sent';
  return response.status >= 500 ? 'unknown' : 'failed';
}
// One supervised worker per deployment. Never auto-replay an uncertain external send.
async function dispatch(store, firm, transport = send) {
  if (transport === send && (store.local || process.env.DUESK_SEND !== 'enabled')) return 'disabled';
  const claim = await store.scope(firm, true, async (db) => {
    const [row] = await db.q(
      "SELECT data FROM duesk.records WHERE firm=$1 AND kind='outbox' AND data->>'state' IN ('queued','sending') AND data->>'due'<=$2 ORDER BY data->>'due' LIMIT 1",
      [firm, at()],
    );
    if (!row) return null;
    const j = row.data;
    const stop = async (state) => {
      await db.edit('outbox', j.id, { state });
      return { stop: state };
    };
    if (j.state === 'sending') return stop('unknown');
    const c = await db.get('clients', j.clientId, false),
      pref = await db.get('consent', j.clientId, false),
      t = await db.get('tasks', j.taskId, false);
    if (
      !pref?.active ||
      pref.revision !== j.revision ||
      c?.status !== 'Active' ||
      t?.clientId !== c.id ||
      !(await pending(db, t))
    )
      return stop('cancelled');
    const link = await db.get('links', t.id, false);
    if (link?.state === 'revoked') return stop('cancelled');
    let to;
    try {
      to = destination(c, j.channel);
    } catch {
      return stop('cancelled');
    }
    if (pref.contact !== hash(to)) return stop('cancelled');
    const { path } = await issue(db, t),
      claimId = uid();
    await db.edit('outbox', j.id, { state: 'sending', attempts: j.attempts + 1, due: at(120000), claimId });
    return { id: j.id, claimId, payload: { to, firm, channel: j.channel, path } };
  });
  if (!claim) return 'idle';
  if (claim.stop) return claim.stop;
  let result;
  try {
    result = await transport(claim.payload);
  } catch {
    result = 'unknown';
  }
  return store.scope(firm, true, async (db) => {
    const j = await db.get('outbox', claim.id);
    if (j.state !== 'sending' || j.claimId !== claim.claimId) return 'unknown';
    const retry = result === 'retry' && j.attempts < 4;
    const state = retry ? 'queued' : result === 'sent' ? 'sent' : result === 'unknown' ? 'unknown' : 'failed';
    await db.edit('outbox', j.id, {
      state,
      due: retry ? at(60000 * 2 ** (j.attempts - 1)) : at(),
      claimId: null,
    });
    await db.audit('reminder.' + state, j.id);
    if (state === 'sent' && j.type === 'request') {
      const id = j.id + '-followup';
      if (!(await db.get('outbox', id, false)))
        await db.create('outbox', {
          id,
          type: 'follow-up',
          clientId: j.clientId,
          taskId: j.taskId,
          revision: j.revision,
          channel: j.channel,
          attempts: 0,
          due: at(3 * 86400000),
          state: 'queued',
        });
    }
    return state;
  });
}
module.exports = { dispatch, send };
