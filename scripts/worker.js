if (require.main === module) process.env.NODE_ENV = 'production';
const { connect } = require('../db/store');
const { reconcile, shift } = require('../routes/work');
const { today } = require('../lib/practice-days');
const { automation } = require('../routes/requests');
const { dispatch } = require('../lib/delivery');
const { slug, check } = require('../lib/input');
async function run(store, firm) {
  const counts = await store.scope(firm, true, async (db) => {
    await db.get('settings', 'firm');
    const last = await db.get('scheduled', 'daily', false);
    if (last?.date === today()) return { created: 0, queued: 0 };
    const result = await reconcile(db, shift(today().slice(0, 7), 1));
    const queued = await automation(db);
    await db.q('DELETE FROM duesk.sessions WHERE firm=$1 AND expires<=now()', [firm]);
    await db.q(
      "DELETE FROM duesk.records WHERE firm=$1 AND kind='links' AND data->>'state'='open' AND data->>'expires'<$2",
      [firm, new Date().toISOString()],
    );
    await db.q(
      "DELETE FROM duesk.records WHERE firm=$1 AND kind='outbox' AND data->>'state' IN ('sent','cancelled') AND data->>'due'<$2",
      [firm, new Date(Date.now() - 90 * 86400000).toISOString()],
    );
    const data = { date: today(), at: new Date().toISOString() };
    if (last) await db.edit('scheduled', 'daily', data);
    else await db.create('scheduled', { id: 'daily', ...data });
    return { created: result.created, queued };
  });
  for (let i = 0; i < 20; i++) {
    const state = await dispatch(store, firm);
    if (['idle', 'disabled'].includes(state)) break;
    counts[state] = (counts[state] || 0) + 1;
    if (['failed', 'unknown', 'queued'].includes(state)) break;
  }
  return counts;
}
async function main() {
  const firms = [...new Set((process.env.DUESK_WORKSPACES || '').split(',').map((f) => f.trim()))];
  check(firms.every(slug), 'Set DUESK_WORKSPACES');
  const store = await connect();
  let stopping = false;
  const once = process.argv.includes('--once');
  let timer, wake;
  const stop = () => {
    stopping = true;
    clearTimeout(timer);
    wake?.();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    do {
      for (const [index, firm] of firms.entries()) {
        if (stopping) break;
        try {
          const stats = await run(store, firm);
          if (once || Object.values(stats).some(Boolean))
            console.log(JSON.stringify({ workspaceIndex: index, ...stats }));
        } catch (e) {
          console.error(JSON.stringify({ workspaceIndex: index, worker: 'failed', code: e.code || e.name }));
          if (once) process.exitCode = 1;
        }
      }
      if (!once && !stopping)
        await new Promise((r) => {
          wake = r;
          timer = setTimeout(r, 60000);
        });
    } while (!once && !stopping);
  } finally {
    await store.close();
  }
}
if (require.main === module)
  main().catch(() => {
    console.error('Worker startup failed. Check workspace and database configuration.');
    process.exitCode = 1;
  });
module.exports = { run };
