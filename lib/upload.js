const net = require('node:net');
const { check } = require('./input');
const { imageSize } = require('image-size');
const yauzl = require('yauzl');
const { isUtf8 } = require('node:buffer');

const supported = 'Use a PDF, PNG, JPEG, CSV or XLSX file up to 10 MB';
function workbook(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (err, zip) => {
      const fail = () => {
        zip?.close();
        reject(new Error('Unsupported workbook'));
      };
      if (err || !zip || zip.entryCount > 1500) return fail();
      let total = 0,
        sheet = false,
        types = false;
      zip.on('error', fail);
      zip.on('entry', (e) => {
        total += e.uncompressedSize;
        if (
          total > 60 * 1024 * 1024 ||
          e.generalPurposeBitFlag & 1 ||
          /vbaProject|externalLinks|embeddings|activeX|\.exe$|\.bin$/i.test(e.fileName)
        )
          return fail();
        if (e.fileName === 'xl/workbook.xml') sheet = true;
        if (e.fileName === '[Content_Types].xml') types = true;
        zip.readEntry();
      });
      zip.on('end', () => {
        zip.close();
        resolve(sheet && types);
      });
      zip.readEntry();
    });
  });
}
async function scan(bytes) {
  const host = process.env.CLAMD_HOST;
  if (!host && process.env.NODE_ENV !== 'production') return;
  check(host, 'Document screening is offline. Please try later.', 503);
  const sock = net.createConnection({ host, port: Number(process.env.CLAMD_PORT || 3310) });
  const timer = setTimeout(() => sock.destroy(new Error('timeout')), 15000);
  try {
    const response = new Promise((resolve, reject) => {
      let reply = '';
      sock
        .on('error', reject)
        .on('data', (d) => {
          reply += d.toString();
          if (reply.includes('\0')) resolve(reply.split('\0')[0]);
          if (reply.length > 4096) reject(new Error('scanner'));
        })
        .on('close', () => reject(new Error('closed')));
    });
    sock.write('zINSTREAM\0');
    for (let i = 0; i < bytes.length; i += 65536) {
      const part = bytes.subarray(i, i + 65536),
        len = Buffer.alloc(4);
      len.writeUInt32BE(part.length);
      sock.write(len);
      sock.write(part);
    }
    sock.write(Buffer.alloc(4));
    const reply = await response;
    if (reply.endsWith(' FOUND')) check(false, 'This file failed screening. Use a clean copy.', 422);
    check(reply === 'stream: OK', 'Document screening is offline. Please try later.', 503);
  } catch (e) {
    if (e.expose) throw e;
    check(false, 'Document screening is offline. Please try later.', 503);
  } finally {
    clearTimeout(timer);
    sock.destroy();
  }
}
async function validate(file, logo = false) {
  check(file?.buffer?.length && file.buffer.length <= 10485760, supported);
  const b = file.buffer,
    n = file.originalname;
  check(
    n && n.length <= 180 && !/[\x00-\x1f\x7f\/\\:\u202a-\u202e\u2066-\u2069]/.test(n) && !n.startsWith('.'),
    'Choose a simple file name',
  );
  const ext = n.slice(n.lastIndexOf('.') + 1).toLowerCase();
  let ok = false;
  try {
    if (['png', 'jpg', 'jpeg'].includes(ext)) {
      const dim = imageSize(b);
      ok =
        dim.type === (ext === 'png' ? 'png' : 'jpg') &&
        dim.width > 0 &&
        dim.height > 0 &&
        dim.width * dim.height <= (logo ? 4000000 : 36000000);
    } else if (!logo && ext === 'pdf') {
      ok = b.subarray(0, 5).toString() === '%PDF-' && b.subarray(-2048).includes('%%EOF');
    } else if (!logo && ext === 'csv') {
      ok = isUtf8(b) && !b.includes(0);
    } else if (!logo && ext === 'xlsx') {
      ok = await workbook(b);
    }
  } catch {
    ok = false;
  }
  check(ok, logo ? 'Use a valid JPEG or PNG logo, up to 4 megapixels' : supported);
  await scan(b);
  return file;
}
module.exports = { validate, scan };
