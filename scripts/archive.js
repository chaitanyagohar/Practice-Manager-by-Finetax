// Trusted, private, operator-only backup. Contains PII, credential hashes and document bytes.
const fs = require('node:fs/promises');
const { check } = require('../lib/input');
const { connect } = require('../db/store');
async function backup(store, firm) {
  return store.scope(firm, false, async (db) => {
    await db.get('settings', 'firm');
    const records = await db.q(
      "SELECT kind,id,data FROM duesk.records WHERE firm=$1 AND kind NOT IN ('links','outbox','consent','dispatch','scheduled') ORDER BY kind,id",
      [firm],
    );
    const files = await db.q(
      "SELECT id,encode(bytes,'base64') AS content FROM duesk.files WHERE firm=$1 ORDER BY id",
      [firm],
    );
    const events = await db.q(
      'SELECT id,actor,event,target,happened FROM duesk.audit WHERE firm=$1 ORDER BY happened,id',
      [firm],
    );
    return { format: 'duesk-1', firm, records, files, events };
  });
}
async function restore(store, firm, archive) {
  check(
    archive.format === 'duesk-1' &&
      Array.isArray(archive.records) &&
      Array.isArray(archive.files) &&
      Array.isArray(archive.events),
    'Unknown backup format',
  );
  check(
    archive.records.some((r) => r.kind === 'users' && r.data.active && r.data.role === 'admin'),
    'No active administrator',
  );
  return store.scope(
    firm,
    true,
    async (db) => {
      for (const { kind, id, data } of archive.records.filter(
        (r) => !['links', 'outbox', 'consent', 'dispatch', 'scheduled'].includes(r.kind),
      ))
        await db.q('INSERT INTO duesk.records VALUES($1,$2,$3,$4::jsonb)', [
          firm,
          kind,
          id,
          JSON.stringify(data),
        ]);
      for (const f of archive.files)
        await db.q("INSERT INTO duesk.files VALUES($1,$2,decode($3,'base64'))", [firm, f.id, f.content]);
      for (const e of archive.events)
        await db.q('INSERT INTO duesk.audit VALUES($1,$2,$3,$4,$5,$6)', [
          firm,
          e.id,
          e.actor,
          e.event,
          e.target,
          e.happened,
        ]);
      const settings = await db.get('settings', 'firm');
      await db.get('counters', 'invoice');
      if (settings.firmLogoFile) await db.file('logo');
      for (const d of await db.all('documents')) await db.file(d.id);
      await db.audit('workspace.restored', archive.firm);
      return archive.records.length;
    },
    true,
  );
}
const crypto = require('node:crypto');
function key(secret) {
  check(
    typeof secret === 'string' && /^[0-9a-f]{64}$/i.test(secret),
    'Set DUESK_BACKUP_KEY to a private 32-byte hex key',
  );
  return Buffer.from(secret, 'hex');
}
function seal(data, secret) {
  const nonce = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key(secret), nonce);
  const ciphertext = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  return Buffer.concat([Buffer.from('DSK1'), nonce, c.getAuthTag(), ciphertext]);
}
function open(bytes, secret) {
  check(bytes.subarray(0, 4).toString() === 'DSK1', 'Expected an encrypted Duesk archive');
  const d = crypto.createDecipheriv('aes-256-gcm', key(secret), bytes.subarray(4, 16));
  d.setAuthTag(bytes.subarray(16, 32));
  return JSON.parse(Buffer.concat([d.update(bytes.subarray(32)), d.final()]).toString('utf8'));
}
async function main() {
  const [action, firm, path] = process.argv.slice(2);
  check(['backup', 'restore'].includes(action) && path, 'Provide action, workspace and file path');
  const store = await connect({ admin: action === 'restore' });
  try {
    if (action === 'backup') {
      const data = await backup(store, firm);
      await fs.writeFile(path, seal(data, process.env.DUESK_BACKUP_KEY), { flag: 'wx', mode: 0o600 });
      console.log('Private backup saved.', data.records.length, 'records,', data.files.length, 'files.');
    } else {
      const records = await restore(store, firm, open(await fs.readFile(path), process.env.DUESK_BACKUP_KEY));
      console.log('Restored to a new workspace.', records, 'records.');
    }
  } finally {
    await store.close();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { backup, restore, seal, open };
