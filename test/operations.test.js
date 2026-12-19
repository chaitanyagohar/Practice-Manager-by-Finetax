const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const net = require('node:net');
const { once } = require('node:events');
const { send } = require('../lib/delivery');
const { createApp } = require('../server');
const { scan } = require('../lib/upload');
const dummy = {
  firm: 'isolated',
  channel: 'email',
  to: 'user@example.invalid',
  path: '/portal.html#placeholder',
};
const origin = 'https://workspace.example.invalid';
test('production startup rejects missing origin, key and scanner configuration', () => {
  const prev = { ...process.env };
  try {
    process.env.NODE_ENV = 'production';
    for (const k of ['PUBLIC_ORIGIN', 'DUESK_MFA_KEY', 'CLAMD_HOST']) delete process.env[k];
    assert.throws(() => createApp({}, { secure: true }), /PUBLIC_ORIGIN/);
    process.env.PUBLIC_ORIGIN = origin;
    assert.throws(() => createApp({}, { secure: true }), /MFA_KEY/);
    process.env.DUESK_MFA_KEY = crypto.randomBytes(32).toString('hex');
    assert.throws(() => createApp({}, { secure: true }), /scanner/);
  } finally {
    process.env = prev;
  }
});
test('scanner interface accepts clean status, rejects flagged and unavailable results', async () => {
  const prev = { ...process.env };
  let reply = 'stream: OK\0';
  const srv = net
    .createServer((socket) => {
      socket.on('error', () => {});
      socket.once('data', () => socket.end(reply));
    })
    .listen(0, '127.0.0.1');
  await once(srv, 'listening');
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.CLAMD_HOST;
    const bytes = Buffer.from('synthetic receipt');
    await assert.rejects(scan(bytes), (e) => e.status === 503);
    process.env.CLAMD_HOST = '127.0.0.1';
    process.env.CLAMD_PORT = '' + srv.address().port;
    await scan(bytes);
    reply = 'stream: synthetic flag FOUND\0';
    await assert.rejects(scan(bytes), (e) => e.status === 422);
    reply = 'unavailable\0';
    await assert.rejects(scan(bytes), (e) => e.status === 503);
  } finally {
    process.env = prev;
    srv.close();
  }
});
test('SMTP adapter uses the configured sender and a private link with a simulated transport', async (t) => {
  const mail = require('../routes/email');
  process.env.PUBLIC_ORIGIN = origin;
  let capture;
  t.mock.method(mail, 'smtp', () => ({
    sendMail: async (m) => {
      capture = m;
      return { accepted: [m.to] };
    },
    close() {},
  }));
  t.mock.method(mail, 'config', () => ({ auth: { user: 'sender@example.invalid' } }));
  assert.equal(await send(dummy), 'sent');
  assert.equal(capture.to, dummy.to);
  assert.equal(capture.from, 'sender@example.invalid');
  assert(capture.text.includes(origin + dummy.path));
  assert(!capture.attachments);
});
test('WhatsApp adapter uses a fixed provider URL and handles a temporary rejection without a real message', async (t) => {
  process.env.PUBLIC_ORIGIN = origin;
  process.env.DUESK_WHATSAPP = JSON.stringify({
    isolated: { phoneId: '123450', template: 'document_request', version: 'v20.0', token: 'simulated' },
  });
  let url, body;
  t.mock.method(globalThis, 'fetch', async (x, b) => {
    url = x;
    body = JSON.parse(b.body);
    return { status: 429 };
  });
  assert.equal(await send({ ...dummy, channel: 'whatsapp', to: '+910000000000' }), 'retry');
  assert.equal(url, 'https://graph.facebook.com/v20.0/123450/messages');
  assert.equal(body.template.components[0].parameters[0].text, origin + dummy.path);
});
