const { connect } = require('../db/store');
const { check, slug } = require('../lib/input');
const { scan } = require('../lib/upload');
async function verify() {
  check(process.env.NODE_ENV === 'production', 'Run with production settings');
  const origin = new URL(process.env.PUBLIC_ORIGIN);
  check(origin.protocol === 'https:' && origin.origin === process.env.PUBLIC_ORIGIN, 'Check HTTPS origin');
  check(
    !process.env.DUESK_ADMIN_URL && !process.env.DUESK_INITIAL_PASSWORD && !process.env.DUESK_BACKUP_KEY,
    'Remove operator credentials from web runtime',
  );
  check(/^[0-9a-f]{64}$/i.test(process.env.DUESK_MFA_KEY || ''), 'Check authenticator key');
  const firms = (process.env.DUESK_WORKSPACES || '').split(',').map((f) => f.trim());
  check(firms.every(slug), 'Check workspace list');
  await scan(Buffer.from('Duesk readiness check'));
  const store = await connect();
  try {
    check(await store.ready(), 'Schema mismatch');
    for (const firm of firms)
      await store.scope(firm, false, async (db) => {
        await db.get('settings', 'firm');
        const admins = (await db.all('users')).filter((u) => u.role === 'admin' && u.active);
        check(admins.length, 'No active administrator');
        for (const user of admins)
          check(
            (await db.get('factors', user.id, false))?.enabled,
            'Enable two-step sign-in for all administrators',
          );
        const worker = await db.get('scheduled', 'daily', false);
        check(worker && Date.now() - Date.parse(worker.at) < 36 * 3600000, 'Worker needs attention');
      });
    console.log(
      'Schema, runtime connection, scanner, workspace list, administrator enrollment and daily jobs checked.',
    );
  } finally {
    await store.close();
  }
}
verify().catch((e) => {
  console.error('Preflight failed.', e.expose ? e.message : e.code || e.name);
  process.exitCode = 1;
});
