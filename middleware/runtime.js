const { randomUUID } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { check } = require('../lib/input');
const stats = { requests: 0, errors: 0, inFlight: 0, slow: 0, bins: [0, 0, 0, 0, 0] };
function runtime(app, store, { secure, demo }) {
  const configured = process.env.PUBLIC_ORIGIN;
  if (secure && process.env.NODE_ENV === 'production') {
    if (!configured || new URL(configured).origin !== configured || !configured.startsWith('https://'))
      throw Error('Set PUBLIC_ORIGIN to the exact HTTPS origin');
    if (!/^[0-9a-f]{64}$/i.test(process.env.DUESK_MFA_KEY || '')) throw Error('Configure DUESK_MFA_KEY');
    if (!process.env.CLAMD_HOST) throw Error('Configure the private file scanner');
  }
  let uploads = 0;
  app.get('/health/live', (req, res) => res.set('Cache-Control', 'no-store').json({ live: true }));
  app.get('/health/ready', async (req, res) => {
    const ok = !app.locals.stopping && (await store.ready().catch(() => false));
    res
      .set('Cache-Control', 'no-store')
      .status(ok ? 200 : 503)
      .json({ ready: ok });
  });
  app.use(
    ['/api/security', '/api/auth/change-password'],
    rateLimit({
      limit: 20,
      windowMs: 900000,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Please wait before trying again.' },
    }),
  );
  app.use(
    '/api',
    rateLimit({
      limit: 600,
      windowMs: 60000,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Please wait before trying again.' },
    }),
  );
  app.use((req, res, next) => {
    const rid = randomUUID(),
      start = Date.now();
    res.set({
      'X-Request-ID': rid,
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    if (secure) res.set('Strict-Transport-Security', 'max-age=31536000');
    if (!req.path.startsWith('/api/')) return next();
    check(!app.locals.stopping, 'Restart in progress', 503);
    check(stats.inFlight < 96, 'Busy, try again soon', 503);
    const multi = req.is('multipart/form-data');
    if (multi) {
      check(uploads < 5, 'Uploads busy, try again soon', 429);
      uploads++;
    }
    stats.inFlight++;
    res.once('close', () => {
      if (multi) uploads--;
      const ms = Date.now() - start;
      stats.inFlight--;
      stats.requests++;
      if (res.statusCode >= 500) stats.errors++;
      if (ms >= 1000) stats.slow++;
      stats.bins[ms < 50 ? 0 : ms < 200 ? 1 : ms < 500 ? 2 : ms < 1000 ? 3 : 4]++;
      if (process.env.NODE_ENV === 'production' && (ms >= 1000 || res.statusCode >= 400))
        console.info(
          JSON.stringify({
            rid,
            ms,
            code: res.statusCode,
            method: req.method,
            route: req.route?.path || 'api',
          }),
        );
    });
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.get('Origin');
      const expected = secure && configured ? configured : req.protocol + '://' + req.get('Host');
      if (origin) check(origin === expected, 'Use your own workspace origin', 403);
    }
    next();
  });
}
module.exports = { runtime, stats };
