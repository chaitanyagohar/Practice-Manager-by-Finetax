if (require.main === module) process.env.NODE_ENV = 'production';
const express = require('express');
const { sessionCookie, authenticate } = require('./middleware/auth');
const { check } = require('./lib/input');
const { connect } = require('./db/store');
function createApp(store, { secure = process.env.NODE_ENV === 'production', demo = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_ONE_PROXY === '1') app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    });
    if (req.path.startsWith('/api/')) {
      res.set('Cache-Control', 'no-store');
      if (!['GET', 'HEAD'].includes(req.method)) {
        check(
          req.get('X-Duesk') === '1' &&
            (!req.get('Sec-Fetch-Site') || req.get('Sec-Fetch-Site') === 'same-origin'),
          'Use the Duesk workspace',
          403,
        );
      }
    }
    next();
  });
  require('./middleware/runtime').runtime(app, store, { secure, demo });
  app.use(express.json({ limit: '2mb' }));
  // Defer all responses until after COMMIT. Upload parsers run after an initial membership check.
  function route(method, path, permission, handler, parser) {
    const run = (req, callback) => {
      const { firm, digest } = sessionCookie(req);
      return store.scope(firm, callback && method !== 'get', async (db) => {
        await authenticate(db, digest);
        if (permission) db.require(permission);
        if (callback)
          return handler(db, {
            params: req.params,
            body: req.body || {},
            query: req.query,
            file: req.file,
            digest,
            headers: req.headers,
          });
      });
    };
    const pre = parser
      ? [
          async (req, res, next) => {
            await run(req, false);
            next();
          },
          parser,
          async (req, res, next) => {
            if (req.file)
              await require('./lib/upload').validate(req.file, path === 'dashboard/settings/logo');
            next();
          },
        ]
      : [];
    app[method]('/api/' + path, ...pre, async (req, res) => {
      const result = await run(req, true);
      if (typeof result === 'function') return result(res);
      res.json(result);
    });
  }
  app.get('/api/mode', (req, res) => res.json({ demo }));
  for (const name of [
    'auth',
    'roles',
    'users',
    'clients',
    'tasks',
    'leads',
    'time',
    'discussions',
    'invoices',
    'quotations',
    'documents',
    'dashboard',
    'email',
    'imports',
    'work',
  ]) {
    require('./routes/' + name)({ app, route, secure, store });
  }
  require('./lib/factor').register({ route });
  require('./routes/switch')({ route });
  require('./routes/insights')({ route });
  require('./routes/requests')({ route, app, store, demo });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown operation' }));
  app.get('/', (req, res) => res.redirect('/login.html'));
  app.use(express.static(__dirname + '/public'));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status =
      err.code === '23505'
        ? 409
        : err.code === 'LIMIT_FILE_SIZE'
          ? 413
          : err.name === 'MulterError' || err instanceof SyntaxError
            ? 400
            : err.status || 503;
    if (status >= 500) console.error('Duesk operation failed', err.code || err.name);
    const error =
      status === 409 && !err.expose
        ? 'This record already exists. Refresh to check it.'
        : status === 413
          ? 'File or request too large'
          : err.expose && !err.type
            ? err.message
            : 'Could not confirm the operation. Refresh before retrying.';
    res.status(status).json({ error });
  });
  return app;
}
if (require.main === module)
  connect()
    .then((store) => {
      const app = createApp(store, { secure: true });
      const server = app.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1');
      server.requestTimeout = 60000;
      server.headersTimeout = 15000;
      server.keepAliveTimeout = 5000;
      setInterval(
        () => console.log(JSON.stringify({ event: 'http.totals', ...require('./middleware/runtime').stats })),
        60000,
      ).unref();
      const stop = () => {
        app.locals.stopping = true;
        server.close(async () => {
          await store.close();
          process.exit(0);
        });
        setTimeout(() => process.exit(1), 35000).unref();
      };
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
    })
    .catch((e) => {
      console.error('Server startup failed. Verify deployment configuration.', e.code || e.name);
      process.exit(1);
    });
module.exports = { createApp };
