const { str, check } = require('../lib/input');
const { pdf } = require('../lib/pdf');
function config(db, key) {
  const vars = JSON.parse(process.env.DUESK_MAIL || '{}');
  const cfg = Object.hasOwn(vars, db.firm) && vars[db.firm][key];
  check(
    cfg?.host && cfg?.user && cfg?.pass,
    'Mail is disabled for this workspace. Ask your administrator to configure it.',
    409,
  );
  return {
    host: cfg.host,
    port: cfg.port || (key === 'smtp' ? 465 : 993),
    secure: cfg.port !== 587,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false,
  };
}
function smtp(db) {
  return require('nodemailer').createTransport({
    ...config(db, 'smtp'),
    requireTLS: true,
    connectionTimeout: 7000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}
module.exports = ({ route, store }) => {
  route('post', 'email/test-smtp', 'admin', async (db) => {
    check(!store.local, 'Email is disabled in local mode', 409);
    await smtp(db).verify();
    return { ok: true };
  });
  route('post', 'email/send-invoice/:invoiceId', 'billing.manage', async (db, { params, body }) => {
    const inv = await db.get('invoices', params.invoiceId);
    check(inv.source !== 'history', 'Use the original invoice from Documents', 409);
    check(!store.local, 'Email is disabled in local mode', 409);
    const c = await db.get('clients', inv.clientId);
    const to = str(body.to || c.email, 200, true);
    check(/^[^<>,;\s@]+@[^<>,;\s@]+\.[^<>,;\s@]+$/.test(to), 'Enter one recipient email address');
    check(to.toLowerCase() === c.email?.toLowerCase(), 'Use the verified client address in Directory');
    check(!inv.sentLog?.length, 'A delivery has already been recorded.', 409);
    const file = await pdf(db, { ...inv, status: 'Sent' });
    await smtp(db).sendMail({
      from: config(db, 'smtp').auth.user,
      to,
      subject: 'Invoice ' + inv.invoiceNumber,
      text: str(body.message, 2000) || 'Please find your invoice attached.',
      attachments: [{ filename: inv.invoiceNumber.replaceAll('/', '-') + '.pdf', content: file }],
    });
    return db.edit('invoices', inv.id, {
      status: inv.status === 'Draft' ? 'Sent' : inv.status,
      sentLog: [...inv.sentLog, { to, at: new Date().toISOString(), by: db.actor }],
    });
  });
  route('get', 'email/inbox/:clientId', 'admin', async (db, r) => {
    const c = await db.get('clients', r.params.clientId);
    check(!store.local && c.email, 'Inbox requires a configured workspace and client email', 409);
    const { ImapFlow } = require('imapflow');
    const mail = new ImapFlow({ ...config(db, 'imap'), secure: true, connectionTimeout: 7000 });
    await mail.connect();
    try {
      await mail.mailboxOpen('INBOX', { readOnly: true });
      const ids = await mail.search({ from: c.email }, { uid: true }),
        emails = [];
      if (ids?.length)
        for await (const item of mail.fetch(ids.slice(-25), { envelope: true }, { uid: true })) {
          const env = item.envelope;
          if (env.from?.some((f) => f.address?.toLowerCase() === c.email.toLowerCase()))
            emails.unshift({ subject: env.subject, from: c.email, date: env.date, snippet: '' });
        }
      return { clientId: c.id, clientEmail: c.email, emails };
    } finally {
      await mail.logout();
    }
  });
};
Object.assign(module.exports, { smtp, config });
