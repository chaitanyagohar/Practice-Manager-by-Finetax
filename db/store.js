const fs = require('node:fs');
const { check, slug, uid } = require('../lib/input');
const schema = fs.readFileSync(__dirname + '/schema.sql', 'utf8');

// All work, including authentication, stays on a single transaction's connection.
async function connect({ local, admin = false } = {}) {
  let transaction, close, migrate;
  if (local) {
    if (process.env.NODE_ENV === 'production') throw Error('Embedded database is for local evaluation only');
    const { PGlite } = require('@electric-sql/pglite');
    const engine = new PGlite(local === true ? 'memory://' : local);
    transaction = (fn) => engine.transaction(fn);
    close = () => engine.close();
    migrate = () => engine.exec(schema);
    await migrate();
  } else {
    const url = admin ? process.env.DUESK_ADMIN_URL : process.env.DATABASE_URL;
    if (!url) throw Error('Set the database URL or use npm run demo for a private local trial');
    const { Pool } = require('pg');
    const remote = !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
    if (
      process.env.NODE_ENV === 'production' &&
      remote &&
      new URL(url).searchParams.get('sslmode') !== 'verify-full'
    )
      throw Error('Use a PostgreSQL connection with sslmode=verify-full.');
    const pool = new Pool({
      connectionString: url,
      max: 8,
      connectionTimeoutMillis: 7000,
      statement_timeout: 30000,
      idle_in_transaction_session_timeout: 45000,
      lock_timeout: 10000,
    });
    close = () => pool.end();
    pool.on('error', () => console.error('Database connection interrupted'));
    transaction = async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    };
    migrate = async () => {
      if (!admin) throw Error('Migration connection required');
      await pool.query(schema);
    };
    if (!admin) {
      const {
        rows: [role],
      } = await pool.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user');
      if (!role || role.rolsuper || role.rolbypassrls) {
        await close();
        throw Error('Runtime login must be NOSUPERUSER NOBYPASSRLS');
      }
    }
  }
  function scope(firm, write, fn, provision = false) {
    check(slug(firm), 'Invalid workspace');
    check(!provision || local || admin, 'Provisioning disabled', 403);
    return transaction(async (tx) => {
      const q = async (sql, args = []) => (await tx.query(sql, args)).rows;
      if (!write) await q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await q("SELECT set_config('duesk.firm',$1,true)", [firm]);
      if (provision) await q('INSERT INTO duesk.firms(firm) VALUES ($1)', [firm]);
      await q('SET LOCAL ROLE duesk_app');
      // Serialise writes only within a firm. Reads see one consistent snapshot.
      if (write)
        await q("SELECT id FROM duesk.records WHERE firm=$1 AND kind='settings' AND id='firm' FOR UPDATE", [
          firm,
        ]);
      const db = {
        q,
        firm,
        actor: 'system',
        local: !!local,
        async periodTasks(p) {
          return (
            await q(
              "SELECT data FROM duesk.records WHERE firm=$1 AND kind='tasks' AND data->>'period'=$2 AND data ? 'agreementId'",
              [firm, p],
            )
          ).map((r) => r.data);
        },
        async insertBatch(items) {
          if (!items.length) return;
          const batch = items.map(({ kind, data }) => ({ kind, data, eventId: uid() }));
          await q(
            `INSERT INTO duesk.records(firm,kind,id,data)
         SELECT $1,item->>'kind',item->'data'->>'id',item->'data' FROM jsonb_array_elements($2::jsonb) AS item`,
            [firm, JSON.stringify(batch)],
          );
          await q(
            `INSERT INTO duesk.audit(firm,id,actor,event,target)
        SELECT $1,(item->>'eventId')::uuid,$3,(item->>'kind')||'.created',item->'data'->>'id' FROM jsonb_array_elements($2::jsonb) AS item`,
            [firm, JSON.stringify(batch), db.actor],
          );
        },
        async all(kind) {
          return (await q('SELECT data FROM duesk.records WHERE firm=$1 AND kind=$2', [firm, kind])).map(
            (r) => r.data,
          );
        },
        async get(kind, id, required = true) {
          const [row] = await q('SELECT data FROM duesk.records WHERE firm=$1 AND kind=$2 AND id=$3', [
            firm,
            kind,
            id ?? null,
          ]);
          if (required) check(row, 'Record unavailable', 404);
          return row?.data;
        },
        async audit(event, id) {
          await q('INSERT INTO duesk.audit(firm,id,actor,event,target) VALUES ($1,$2,$3,$4,$5)', [
            firm,
            uid(),
            db.actor,
            event,
            id,
          ]);
        },
        async create(kind, row) {
          const data = { id: uid(), createdAt: new Date().toISOString(), ...row };
          await q('INSERT INTO duesk.records(firm,kind,id,data) VALUES ($1,$2,$3,$4::jsonb)', [
            firm,
            kind,
            data.id,
            JSON.stringify(data),
          ]);
          await db.audit(kind + '.created', data.id);
          return data;
        },
        async edit(kind, id, patch) {
          const [row] = await q(
            'UPDATE duesk.records SET data=data || $4::jsonb WHERE firm=$1 AND kind=$2 AND id=$3 RETURNING data',
            [firm, kind, id, JSON.stringify(patch)],
          );
          check(row, 'Record unavailable', 404);
          await db.audit(kind + '.updated', id);
          return row.data;
        },
        async remove(kind, id) {
          const [row] = await q(
            'DELETE FROM duesk.records WHERE firm=$1 AND kind=$2 AND id=$3 RETURNING id',
            [firm, kind, id],
          );
          check(row, 'Record unavailable', 404);
          await db.audit(kind + '.removed', id);
          return { ok: true };
        },
        async file(id) {
          const [row] = await q('SELECT bytes FROM duesk.files WHERE firm=$1 AND id=$2', [firm, id]);
          check(row, 'File unavailable', 404);
          return Buffer.from(row.bytes);
        },
      };
      return fn(db);
    });
  }
  async function ready() {
    return transaction(async (tx) => {
      const r = await tx.query('SELECT max(version) AS active FROM duesk.schema_version');
      return r.rows[0]?.active === 3;
    });
  }
  async function limit(bucket, cap, seconds) {
    const hits = await transaction(async (tx) => {
      const r = await tx.query(
        `INSERT INTO duesk.limits VALUES ($1,1,now()+$2*interval '1 second')
 ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN limits.expires<=now() THEN 1 ELSE least(limits.hits+1,100000) END,
 expires=CASE WHEN limits.expires<=now() THEN EXCLUDED.expires ELSE limits.expires END RETURNING hits`,
        [bucket, seconds],
      );
      if (Math.random() < 0.02)
        await tx.query(
          'DELETE FROM duesk.limits WHERE bucket IN (SELECT bucket FROM duesk.limits WHERE expires<=now() LIMIT 256) AND expires<=now()',
        );
      return r.rows[0].hits;
    });
    check(hits <= cap, 'Too many requests. Try later.', 429);
  }
  return { scope, close, migrate, ready, limit, local: !!local };
}
module.exports = { connect };
