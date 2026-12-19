const multer = require('multer');
const { access, visible, search } = require('../lib/visibility');
const { check, pick, uid } = require('../lib/input');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, fieldSize: 8192, parts: 12, fields: 10, files: 1 },
});
async function list(db, q) {
  const v = await visible(db);
  return search(
    (await db.all('documents')).filter((d) => v.docs.has(d.clientId) || v.admin),
    q,
    ['clientId', 'category', 'folder'],
  ).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}
async function edit(db, id) {
  const d = await db.get('documents', id);
  await access(db, d.clientId);
  check(db.can('clients.manage') || db.actor === d.authorId, 'Ask the document owner', 403);
  return d;
}
module.exports = ({ route }) => {
  route('get', 'documents', null, (db, r) => list(db, r.query));
  route('get', 'documents/folders', null, async (db, r) => [
    ...new Set((await list(db, r.query)).map((d) => d.folder || '')),
  ]);
  route(
    'post',
    'documents',
    null,
    async (db, { body, file }) => {
      check(file?.size, 'Choose a file');
      const clientId = body.clientId || null;
      await access(db, clientId);
      const id = uid();
      await db.q('INSERT INTO duesk.files VALUES($1,$2,$3)', [db.firm, id, file.buffer]);
      return db.create('documents', {
        id,
        clientId,
        fileName: file.originalname,
        uploadedAt: new Date().toISOString(),
        sizeBytes: file.size,
        authorId: db.actor,
        uploadedBy: db.user.name,
        ...pick(body, 'category description folder'),
      });
    },
    upload.single('file'),
  );
  route('get', 'documents/:id/download', null, async (db, r) => {
    const d = await db.get('documents', r.params.id);
    await access(db, d.clientId);
    const buf = await db.file(d.id);
    return (res) => res.attachment(d.fileName).type('application/octet-stream').send(buf);
  });
  route('put', 'documents/:id', null, async (db, { params: { id }, body }) => {
    await edit(db, id);
    return db.edit('documents', id, pick(body, 'category description folder'));
  });
  route('delete', 'documents/:id', null, async (db, { params: { id } }) => {
    const doc = await edit(db, id);
    if (doc.taskId) {
      const t = await db.get('tasks', doc.taskId, false);
      check(
        t?.submissionId !== id,
        'Keep the linked document with its service. Ask for a replacement if needed.',
        409,
      );
    }
    await db.q('DELETE FROM duesk.files WHERE firm=$1 AND id=$2', [db.firm, id]);
    return db.remove('documents', id);
  });
};
