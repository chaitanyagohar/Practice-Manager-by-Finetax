// Only creates throwaway workspaces on a local test server.
const { connect } = require('../db/store');
const { createApp } = require('../server');
const { provision, password } = require('../middleware/auth');
const { uid, check } = require('../lib/input');
const { once } = require('node:events');
const { performance } = require('node:perf_hooks');
async function run() {
  for (const key of ['DATABASE_URL', 'DUESK_ADMIN_URL']) {
    const url = new URL(process.env[key]);
    check(
      process.env.NATIVE_TEST === '1' && ['127.0.0.1', 'localhost'].includes(url.hostname),
      'Use an isolated local PostgreSQL test database',
    );
  }
  const admin = await connect({ admin: true }),
    db = await connect();
  const workspace = 'bench-' + uid().slice(0, 8),
    pw = uid();
  const server = createApp(db, { secure: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await provision(admin, workspace, 'Benchmark', 'partner', pw);
    const passwordHash = await password(pw);
    await db.scope(workspace, true, (d) =>
      d.create('users', { username: 'sample', name: 'Sample', passwordHash, role: 'staff', active: true }),
    );
    const root = 'http://127.0.0.1:' + server.address().port + '/api/';
    let cookie = '';
    async function request(path, body) {
      const res = await fetch(root + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'X-Duesk': '1', Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      if (!res.ok) throw Error('Benchmark request failed ' + path + ' ' + res.status);
      return res.json();
    }
    await request('auth/login', { workspace, username: 'partner', password: pw });
    const csv = [
      'externalId,name,owner,service,reviewer,start,day,fee,billing',
      ...Array.from(
        { length: 250 },
        (_, i) => 'A' + i + ',Firm ' + i + ',sample,Book review,partner,2026-12,20,2000,fee',
      ),
    ].join('\n');
    const start = performance.now();
    const { token } = await request('imports/preview', { csv });
    const imported = await request('imports/commit', { csv, token });
    check(imported.newClients === 250 && imported.newServices === 250);
    const ms = Math.round(performance.now() - start);
    const paths = ['work?period=2026-12', 'dashboard/summary', 'clients', 'insights?period=2026-12'];
    for (const p of paths) await request(p);
    const times = [],
      now = performance.now();
    await Promise.all(
      Array.from({ length: 6 }, async (_, i) => {
        for (let k = 0; k < 20; k++) {
          const a = performance.now();
          await request(paths[(i + k) % 4]);
          times.push(performance.now() - a);
        }
      }),
    );
    const elapsed = (performance.now() - now) / 1000;
    times.sort((a, b) => a - b);
    const perc = (n) => Math.round(times[Math.ceil(n * times.length) - 1]);
    console.log(
      JSON.stringify({
        rows: 250,
        previewAndImportMs: ms,
        concurrency: 6,
        successfulReads: times.length,
        requestsPerSecond: +(times.length / elapsed).toFixed(1),
        p50Ms: perc(0.5),
        p95Ms: perc(0.95),
        p99Ms: perc(0.99),
        peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
      }),
    );
  } finally {
    server.close();
    await admin.close();
    await db.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
